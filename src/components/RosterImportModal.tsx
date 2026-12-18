import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload, Users, XCircle } from 'lucide-react';
import { Badge, Modal } from './ui';
import { useSync, useToast, useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import { createCollabGateway } from '../cloud/collabGateway';
import { resolveGeneratedAdmissionNumbers } from '../cloud/admissionReservation';
import { addLearner } from '../data/actions';
import {
  parseRosterWorkbook,
  previewRosterImport,
  type RosterParseResult,
} from '../import/rosterImport';

export interface RosterImportModalProps {
  open: boolean;
  classId: string | null;
  className?: string;
  onClose: () => void;
  onImported?: (count: number) => void;
}

/**
 * Separate learner-roster workbook workflow. This is not SBA marks import.
 * It previews learners first and never silently creates duplicates.
 */
export function RosterImportModal({
  open,
  classId,
  className,
  onClose,
  onImported,
}: RosterImportModalProps) {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const { collabState } = useSync();
  const googleAuthStatus = useGoogleAuthStatus();
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<RosterParseResult | null>(null);
  const [autoGenerate, setAutoGenerate] = useState(true);
  const [skippedRows, setSkippedRows] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);

  const signedIn = googleAuthStatus === 'signed-in' && collabState.status !== 'local-only';
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

  useEffect(() => {
    if (!open) return;
    setFileName('');
    setParsed(null);
    setAutoGenerate(true);
    setSkippedRows(new Set());
    setError('');
    setBusy(false);
    setLoadingFile(false);
  }, [open, classId]);

  const preview = useMemo(() => {
    if (!parsed || !classId) return null;
    return previewRosterImport(workspace, classId, parsed, {
      autoGenerateAdmission: autoGenerate,
      schoolName: workspace.settings.schoolName,
      provisional: signedIn && !online,
    });
  }, [parsed, workspace, classId, autoGenerate, signedIn, online]);

  const includedRows = preview
    ? preview.rows.filter((row) => row.valid && !skippedRows.has(row.rowNumber))
    : [];

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setError('That workbook is larger than 20 MB. Reduce it before uploading.');
      return;
    }
    setLoadingFile(true);
    setError('');
    try {
      const result = parseRosterWorkbook(await file.arrayBuffer(), file.name);
      setParsed(result);
      setFileName(file.name);
      setSkippedRows(new Set());
    } catch {
      setError('Could not read that workbook. Use a valid .xlsx or .xls file.');
    } finally {
      setLoadingFile(false);
    }
  };

  const commit = async () => {
    if (!classId || !parsed || !preview) return;
    if (preview.error) {
      setError(preview.error);
      return;
    }
    if (includedRows.length === 0) {
      setError('Select at least one valid learner row to add.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const generatedRows = includedRows.filter((row) => row.admissionSource === 'generated');
      const actualNumbers = new Map<number, string>();
      if (generatedRows.length > 0) {
        const gateway = signedIn && online ? createCollabGateway() : null;
        if (gateway) {
          const resolved = await resolveGeneratedAdmissionNumbers(
            workspace,
            workspace.settings.schoolName,
            generatedRows.length,
            {
              signedIn: true,
              online: true,
              reserve: (prefix, dateKey, count) =>
                gateway.reserveAdmissionNumbers(prefix, dateKey, count),
            },
          );
          if (!resolved.ok) {
            setError(resolved.error);
            setBusy(false);
            return;
          }
          generatedRows.forEach((row, index) => {
            actualNumbers.set(row.rowNumber, resolved.admissionNumbers[index]!);
          });
        } else {
          // Keep the exact numbers the teacher reviewed in the preview.
          for (const row of generatedRows) {
            if (!row.admissionNumber) {
              setError('An admission number preview is missing. Reload the workbook.');
              setBusy(false);
              return;
            }
            actualNumbers.set(row.rowNumber, row.admissionNumber);
          }
          if (preview.provisional) {
            toast(
              'Saved with provisional admission numbers. They stay stable after reconnect.',
              'warning',
            );
          }
        }
      }
      const rowsToAdd = includedRows.map((row) => ({
        ...row,
        admissionNumber:
          row.admissionSource === 'generated'
            ? (actualNumbers.get(row.rowNumber) ?? row.admissionNumber)
            : row.admissionNumber,
      }));
      store.update((current) => {
        let next = current;
        for (const row of rowsToAdd) {
          if (!row.admissionNumber) throw new Error('An admission number is missing.');
          if (row.gender !== 'boy' && row.gender !== 'girl') {
            throw new Error(`Choose Boy or Girl for ${row.fullName}.`);
          }
          next = addLearner(next, classId, row.fullName, row.gender, {
            admissionNumber: row.admissionNumber,
          });
        }
        return next;
      });
      await store.flush();
      const status = store.getState().status;
      if (status === 'error' || status === 'conflict') {
        setError(
          store.getState().message ??
            'The learners were kept on this device but local saving did not finish. Check storage before closing.',
        );
        setBusy(false);
        return;
      }
      toast(`Added ${rowsToAdd.length} learner(s) to ${className ?? 'the class'}.`, 'success');
      onImported?.(rowsToAdd.length);
      setBusy(false);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add the roster learners.');
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Upload student roster"
      description={
        className
          ? `Prepare learners for ${className} from Excel. This is separate from SBA marks import.`
          : 'Prepare learners from Excel. This is separate from SBA marks import.'
      }
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} type="button">
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => void commit()}
            disabled={busy || !preview || Boolean(preview.error) || includedRows.length === 0}
            type="button"
          >
            <Users size={14} /> {busy ? 'Adding…' : `Add ${includedRows.length} learner(s)`}
          </button>
        </>
      }
    >
      <div className="attention-callout" role="note">
        <div>
          <strong>Optional Excel alternative</strong>
          <p className="small">
            Adding learners one at a time with <strong>Add students</strong> is the primary way. A
            roster workbook needs columns for Learner Name, Gender and (optionally) Admission
            Number. MaSBA previews every row before creating learners.
          </p>
        </div>
      </div>
      <label
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void loadFile(event.dataTransfer.files[0]);
        }}
      >
        <input
          type="file"
          accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          onChange={(event) => {
            void loadFile(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
        <span className="empty-icon">
          {loadingFile ? <FileSpreadsheet size={22} /> : <Upload size={22} />}
        </span>
        <strong>{loadingFile ? 'Reading roster…' : 'Drop the student roster workbook here'}</strong>
        <span className="small muted">or click to choose a file · .xlsx or .xls</span>
        {fileName ? <Badge tone="blue">{fileName}</Badge> : null}
      </label>
      {error ? (
        <p className="error-text" role="alert">
          <AlertTriangle size={13} /> {error}
        </p>
      ) : null}
      {preview ? (
        <>
          <div className="row">
            <Badge tone={preview.readyCount ? 'success' : 'warning'}>
              {preview.readyCount} valid row(s)
            </Badge>
            {preview.duplicateLearners ? (
              <Badge tone="danger">{preview.duplicateLearners} duplicate learner(s)</Badge>
            ) : null}
            {preview.duplicateAdmissions ? (
              <Badge tone="danger">
                {preview.duplicateAdmissions} duplicate admission number(s)
              </Badge>
            ) : null}
            {preview.autoGenerated ? (
              <Badge tone="blue">{preview.autoGenerated} generated admission number(s)</Badge>
            ) : null}
            {preview.excludedCount ? (
              <Badge>{preview.excludedCount} non-learner row(s) ignored</Badge>
            ) : null}
          </div>
          {preview.provisional && preview.autoGenerated > 0 ? (
            <p className="hint">
              You are offline. The preview shows collision-resistant provisional numbers that stay
              stable after reconnecting.
            </p>
          ) : null}
          <label className="row" style={{ gap: 8 }}>
            <input
              type="checkbox"
              className="checkbox"
              checked={autoGenerate}
              onChange={(event) => setAutoGenerate(event.target.checked)}
            />
            Generate admission numbers automatically for learners without one
          </label>
          {autoGenerate && !workspace.settings.schoolName ? (
            <p className="hint">
              Configure the school name in Settings or on the Add learner form first; automatic
              admission numbers use the school prefix.
            </p>
          ) : null}
          {preview.error ? (
            <p className="error-text" role="alert">
              <AlertTriangle size={13} /> {preview.error}
            </p>
          ) : null}
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Add</th>
                  <th>Row</th>
                  <th>Learner name</th>
                  <th>Gender</th>
                  <th>Admission number</th>
                  <th>Check</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row) => {
                  const skipped = skippedRows.has(row.rowNumber);
                  const included = row.valid && !skipped;
                  return (
                    <tr key={row.rowNumber}>
                      <td>
                        <input
                          type="checkbox"
                          className="checkbox"
                          checked={included}
                          disabled={!row.valid}
                          aria-label={`Include ${row.fullName}`}
                          onChange={(event) => {
                            setSkippedRows((current) => {
                              const next = new Set(current);
                              if (event.target.checked) next.delete(row.rowNumber);
                              else next.add(row.rowNumber);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td>{row.rowNumber}</td>
                      <td className="name">{row.fullName}</td>
                      <td>{row.gender === 'boy' ? 'Boy' : row.gender === 'girl' ? 'Girl' : '—'}</td>
                      <td>
                        {row.admissionNumber ?? '—'}
                        {row.admissionSource === 'generated' ? (
                          <span className="small muted"> (generated)</span>
                        ) : null}
                      </td>
                      <td>
                        {row.valid ? (
                          <span className="row small" style={{ color: 'var(--success)' }}>
                            <CheckCircle2 size={13} /> Ready
                          </span>
                        ) : (
                          <div className="stack-sm">
                            {row.issues.map((issue) => (
                              <span className="small" key={issue} style={{ color: '#ffb4b4' }}>
                                <XCircle size={12} /> {issue}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="hint">
            Rows with problems are never added automatically. Fix the workbook and upload again, or
            leave duplicate rows unchecked.
          </p>
        </>
      ) : null}
    </Modal>
  );
}

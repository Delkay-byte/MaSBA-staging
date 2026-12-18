import { useEffect, useMemo, useState } from 'react';
import { Check, FileSpreadsheet, RefreshCw, Upload } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Field } from '../components/ui';
import { useActiveContext } from '../app/selectors';
import { useClassAccess } from '../app/access';
import { useToast, useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useSync } from '../app/hooks';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import { createReportGateway } from '../cloud/reportGateway';
import { markKey, type Subject } from '../domain/types';
import { isBasicOneToNine, isOwopSubjectName } from '../domain/owop';
import { newId, nowIso } from '../domain/ids';
import { schemeById } from '../domain/assessment';
import { enqueueCollabOperations, listCollabOperations } from '../offline/offlineDb';
import type { MarkCollabOperation } from '../offline/types';
import {
  buildSbaImport,
  parseSbaWorkbook,
  suggestMapping,
  type SbaMapping,
  type SbaSheet,
} from '../import/sbaWorkbook';

type ImportState =
  | 'idle'
  | 'parsed'
  | 'preview'
  | 'saved-local'
  | 'waiting'
  | 'syncing'
  | 'needs-attention'
  | 'synced';

const STATE_LABEL: Record<ImportState, string> = {
  idle: 'No workbook yet',
  parsed: 'Parsed — choose subject and columns',
  preview: 'Preview ready — nothing imported',
  'saved-local': 'Saved on this device',
  waiting: 'Waiting to sync',
  syncing: 'Syncing…',
  'needs-attention': 'Rejected / needs attention',
  synced: 'Synced to school records',
};

export function SbaWorkbookPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const { collab, collabState } = useSync();
  const auth = useGoogleAuthStatus();
  const gateway = useMemo(() => createReportGateway(), []);
  const context = useActiveContext();
  const access = useClassAccess(context.cls?.id ?? null);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [sheets, setSheets] = useState<SbaSheet[]>([]);
  const [sheetName, setSheetName] = useState<string | null>(null);
  const [mapping, setMapping] = useState<SbaMapping | null>(null);
  const [manualMatches, setManualMatches] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [importState, setImportState] = useState<ImportState>('idle');
  const [stateDetail, setStateDetail] = useState('');
  const [trackedOps, setTrackedOps] = useState<string[]>([]);
  const [pendingAudit, setPendingAudit] = useState<{
    operationId: string;
    countsJson: string;
    preparedByName?: string;
    onBehalfOf?: string;
  } | null>(null);
  const [preparedByName, setPreparedByName] = useState('');
  const [onBehalfOf, setOnBehalfOf] = useState('');

  const cls = context.cls;
  const canManageClass = Boolean(
    cls &&
    !access.loading &&
    (access.localOnly || !access.shared || access.role === 'class_teacher'),
  );
  const canEnterSubject = (subject: Subject): boolean => {
    if (!cls) return false;
    return access.canEditSubject(subject);
  };
  const allowedSubjects = useMemo(() => {
    if (!cls) return [];
    return context.subjects.filter((subject) => {
      if (!canEnterSubject(subject)) return false;
      if (access.shared && access.role === 'viewer') return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cls, context.subjects, access.shared, access.role, access.permissions]);

  const selectedSubject = allowedSubjects.find((subject) => subject.id === subjectId) ?? null;
  const scheme = selectedSubject ? schemeById(workspace, selectedSubject.schemeId) : undefined;
  const sheet = sheets.find((entry) => entry.name === sheetName) ?? null;
  const result = useMemo(() => {
    if (!cls || !selectedSubject || !sheet || !mapping) return null;
    return buildSbaImport({
      workspace,
      classId: cls.id,
      subjectId: selectedSubject.id,
      sheet,
      mapping,
      manualMatches,
    });
  }, [workspace, cls, selectedSubject, sheet, mapping, manualMatches]);

  const terrain = access.shared && access.role === 'viewer';

  useEffect(() => {
    if (trackedOps.length === 0) return;
    if (!gateway.configured || auth !== 'signed-in') return;
    if (collabState.status !== 'synced' && collabState.status !== 'idle') return;
    void (async () => {
      const remaining = (await listCollabOperations()).filter((row) =>
        trackedOps.includes(row.operationId),
      );
      if (remaining.length === 0 && pendingAudit && importState !== 'synced') {
        await recordImportAudit(pendingAudit);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collabState.status, trackedOps, pendingAudit, importState, auth, gateway.configured]);

  const load = async (file: File) => {
    if (file.size > 20 * 1024 * 1024) {
      toast('Workbook must be 20 MB or less.', 'error');
      return;
    }
    setBusy(true);
    try {
      const parsed = parseSbaWorkbook(await file.arrayBuffer());
      setSheets(parsed);
      setSheetName(parsed[0]?.name ?? null);
      setManualMatches({});
      setTrackedOps([]);
      setPendingAudit(null);
      setImportState('parsed');
      setStateDetail('Workbook parsed on this device. No marks have been changed.');
      if (parsed[0] && scheme) setMapping(suggestMapping(parsed[0], scheme.components));
      toast(`${parsed.length} worksheet(s) loaded.`, 'success');
    } catch {
      toast('Could not read that workbook.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const selectSheet = (name: string) => {
    setSheetName(name);
    setManualMatches({});
    setImportState('parsed');
    setStateDetail('Choose a worksheet and map its columns.');
    const next = sheets.find((entry) => entry.name === name);
    if (next && scheme) setMapping(suggestMapping(next, scheme.components));
  };

  useEffect(() => {
    if (result && importState === 'parsed') {
      setImportState('preview');
      setStateDetail('Preview ready. Valid rows will be imported only after confirmation.');
    }
  }, [result, importState]);

  async function recordImportAudit(audit: {
    operationId: string;
    countsJson: string;
    preparedByName?: string;
    onBehalfOf?: string;
  }): Promise<void> {
    if (!cls || !selectedSubject) return;
    if (!gateway.configured) return;
    setImportState('syncing');
    try {
      await gateway.recordSbaImport({
        classId: cls.id,
        subjectId: selectedSubject.id,
        preparedByName: audit.preparedByName || undefined,
        onBehalfOf: audit.onBehalfOf || undefined,
        countsJson: audit.countsJson,
        operationId: audit.operationId,
      });
      setPendingAudit(null);
      setImportState('synced');
      setStateDetail(`School records acknowledged the import at ${nowIso()}.`);
      toast(`SBA marks for ${selectedSubject.name} synced to school records.`, 'success');
    } catch (error) {
      setImportState('needs-attention');
      setStateDetail(
        error instanceof Error
          ? `Marks may be synced, but the import audit was not recorded: ${error.message}`
          : 'Marks may be synced, but the import audit was not recorded.',
      );
    }
  }

  const commit = async () => {
    if (!cls || !selectedSubject || !result) return;
    if (isBasicOneToNine(cls.level) && isOwopSubjectName(selectedSubject.name)) {
      toast('Our World Our People (OWOP) is not assessed in Basic 1-9.', 'error');
      return;
    }
    if (!canEnterSubject(selectedSubject)) {
      toast('You do not have permission to enter marks for this subject.', 'error');
      return;
    }
    if (result.operations.length === 0) {
      toast('No valid marks to import.', 'warning');
      return;
    }
    setBusy(true);
    try {
      // 1. Durable local outbox first. A retry is a duplicate, not a second write.
      await enqueueCollabOperations(result.operations);
      const at = nowIso();
      const uploadedBy = workspace.settings.teacherName;
      const preparedBy = preparedByName.trim() || undefined;
      const behalf = onBehalfOf.trim() || undefined;
      const operationIds = result.operations.map((operation) => operation.operationId);
      // 2. Apply to the local workspace copy, preserving an audit trail.
      store.update(
        (current) => {
          const marks = { ...current.marks };
          for (const operation of result.operations) {
            const payload = operation.payload as MarkCollabOperation;
            marks[payload.entityId] = {
              learnerId: payload.learnerClientId,
              subjectId: payload.subjectClientId,
              componentId: payload.componentClientId,
              value: payload.value,
              updatedAt: at,
            };
          }
          return {
            ...current,
            marks,
            audits: [
              ...current.audits,
              {
                id: newId('audit'),
                at,
                actor: uploadedBy,
                action: 'import.commit',
                entityType: 'sbaWorkbook',
                entityId: `${cls.id}::${selectedSubject.id}`,
                summary: `Imported ${result.operations.length} marks from SBA workbook.`,
                uploadedBy,
                preparedBy,
                onBehalfOf: behalf,
              },
            ],
            updatedAt: at,
          };
        },
        { skipSyncPlanning: true },
      );
      await store.flush();
      setTrackedOps(operationIds);
      setImportState('saved-local');
      setStateDetail('Saved on this device. Waiting for school record acknowledgement.');
      const countsJson = JSON.stringify({
        ...result.summary,
        operations: result.operations.length,
        rows: result.preview.length,
      });
      const audit = {
        operationId: `sba-import:${cls.id}:${selectedSubject.id}:${operationIds[0]}`,
        countsJson,
        preparedByName: preparedBy,
        onBehalfOf: behalf,
      };
      setPendingAudit(audit);

      if (!gateway.configured) {
        setImportState('saved-local');
        setStateDetail(
          'Saved on this device only. Cloud records are not configured in this build.',
        );
        toast(
          `Imported ${result.operations.length} marks — saved on this device only. School records are not configured.`,
          'warning',
        );
        return;
      }
      if (auth !== 'signed-in') {
        setImportState('waiting');
        setStateDetail('Saved on this device. Sign in to sync to school records.');
        toast('Saved on this device. Sign in to sync to school records.', 'warning');
        return;
      }
      setImportState('syncing');
      await collab.syncNow();
      const remaining = (await listCollabOperations()).filter((row) =>
        operationIds.includes(row.operationId),
      );
      if (remaining.length === 0) {
        await recordImportAudit(audit);
      } else {
        const rejected = remaining.some(
          (row) => row.status === 'rejected' || row.status === 'conflict',
        );
        setImportState(rejected ? 'needs-attention' : 'waiting');
        setStateDetail(
          rejected
            ? remaining
                .map((row) => row.lastError)
                .filter(Boolean)
                .join('; ') || 'The school records rejected some imported marks.'
            : 'Saved on this device. Waiting to sync to school records.',
        );
        toast(
          rejected
            ? 'Some marks were rejected by the school records. Review the rows.'
            : 'Saved on this device. Waiting to sync.',
          rejected ? 'error' : 'warning',
        );
      }
    } catch (error) {
      setImportState('needs-attention');
      setStateDetail(error instanceof Error ? error.message : 'Import failed.');
      toast(error instanceof Error ? error.message : 'Import failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const retryImport = async () => {
    if (!gateway.configured || auth !== 'signed-in') {
      toast('Sign in with Google to sync to school records.', 'warning');
      return;
    }
    if (pendingAudit && trackedOps.length === 0) {
      await recordImportAudit(pendingAudit);
      return;
    }
    setBusy(true);
    try {
      setImportState('syncing');
      await collab.syncNow();
      const remaining = (await listCollabOperations()).filter((row) =>
        trackedOps.includes(row.operationId),
      );
      if (remaining.length === 0 && pendingAudit) {
        await recordImportAudit(pendingAudit);
      } else if (remaining.length > 0) {
        const rejected = remaining.some(
          (row) => row.status === 'rejected' || row.status === 'conflict',
        );
        setImportState(rejected ? 'needs-attention' : 'waiting');
        setStateDetail(
          rejected
            ? remaining
                .map((row) => row.lastError)
                .filter(Boolean)
                .join('; ')
            : 'Still waiting to sync to school records.',
        );
      }
    } finally {
      setBusy(false);
    }
  };

  if (!cls) {
    return (
      <>
        <PageHeader title="Upload SBA workbook" />
        <EmptyState
          title="No class selected"
          description="Select a class before importing a workbook."
        />
      </>
    );
  }

  const canRetry = importState === 'waiting' || importState === 'needs-attention';

  return (
    <>
      <PageHeader
        title="Upload SBA workbook"
        subtitle={`Target: ${cls.name} · ${cls.level}. The class is chosen here, never from the filename.`}
        actions={
          <Badge
            tone={
              terrain
                ? 'danger'
                : access.shared && access.role === 'subject_teacher'
                  ? 'warning'
                  : 'success'
            }
          >
            {terrain
              ? 'Read-only viewer'
              : access.shared && access.role === 'subject_teacher'
                ? access.permissions?.enterMarks === false
                  ? 'Marks entry not permitted'
                  : 'Assigned subjects only'
                : canManageClass
                  ? 'Class Teacher — all subjects'
                  : 'Local class'}
          </Badge>
        }
      />

      {terrain ? (
        <div className="sync-banner warning" role="status">
          Viewers cannot import or enter marks. This page is read-only.
        </div>
      ) : null}
      {access.shared &&
      access.role === 'subject_teacher' &&
      access.permissions?.enterMarks === false ? (
        <div className="sync-banner danger" role="alert">
          The school records say you do not have permission to enter marks in this class.
        </div>
      ) : null}

      <div className="stack">
        <Card>
          <CardHead
            title="Stage 1 — Select target"
            subtitle="Class comes from the active context; term and year follow it."
          />
          <div className="report-field-grid">
            <Field label="Class">
              <input className="input" value={cls.name} readOnly />
            </Field>
            <Field label="Term and year">
              <input
                className="input"
                readOnly
                value={`${context.term?.name ?? ''} · ${context.year?.name ?? ''}`}
              />
            </Field>
            <Field label="Subject">
              <select
                className="select"
                value={subjectId ?? ''}
                disabled={terrain}
                onChange={(event) => {
                  setSubjectId(event.target.value);
                  setMapping(null);
                  setImportState(sheets.length ? 'parsed' : 'idle');
                }}
              >
                <option value="">Select subject</option>
                {allowedSubjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                  </option>
                ))}
              </select>
            </Field>
            {canManageClass ? (
              <>
                <Field
                  label="Prepared by (optional)"
                  hint="Use when the Class Teacher uploads a workbook prepared by a Subject Teacher."
                >
                  <input
                    className="input"
                    value={preparedByName}
                    onChange={(event) => setPreparedByName(event.target.value)}
                    placeholder="Subject Teacher's name"
                  />
                </Field>
                <Field label="On behalf of (optional)">
                  <input
                    className="input"
                    value={onBehalfOf}
                    onChange={(event) => setOnBehalfOf(event.target.value)}
                    placeholder="Teacher or role"
                  />
                </Field>
              </>
            ) : null}
          </div>
        </Card>

        <Card>
          <CardHead
            title="Stage 2 — Upload and inspect"
            subtitle="Worksheets are listed; choose the relevant one."
          />
          <label className="btn">
            <Upload size={15} /> Choose workbook
            <input
              type="file"
              accept=".xlsx,.xls"
              hidden
              disabled={terrain}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void load(file);
              }}
            />
          </label>
          {sheets.length ? (
            <div className="row mt-2" style={{ flexWrap: 'wrap' }}>
              {sheets.map((entry) => (
                <button
                  type="button"
                  key={entry.name}
                  className={`btn btn-sm ${entry.name === sheetName ? 'btn-primary' : ''}`}
                  onClick={() => selectSheet(entry.name)}
                >
                  <FileSpreadsheet size={14} /> {entry.name} ({entry.rows.length})
                </button>
              ))}
            </div>
          ) : null}
          <p className="hint mt-2">
            Import status: <strong>{STATE_LABEL[importState]}</strong>
            {stateDetail ? ` · ${stateDetail}` : ''}
          </p>
          {canRetry ? (
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => void retryImport()}
              disabled={busy}
            >
              <RefreshCw size={14} /> Retry sync / audit
            </button>
          ) : null}
        </Card>

        {sheet && mapping ? (
          <Card>
            <CardHead
              title="Stage 3 — Map columns"
              subtitle="Numeric columns are not assumed to be exam scores."
            />
            <div className="report-field-grid">
              <Field label="Stable MaSBA learner ID">
                <select
                  className="select"
                  value={mapping.learnerIdColumn ?? ''}
                  onChange={(event) =>
                    setMapping({ ...mapping, learnerIdColumn: event.target.value || null })
                  }
                >
                  <option value="">None</option>
                  {sheet.headers.map((header) => (
                    <option key={header}>{header}</option>
                  ))}
                </select>
              </Field>
              <Field label="Admission / roll number">
                <select
                  className="select"
                  value={mapping.rollColumn ?? ''}
                  onChange={(event) =>
                    setMapping({ ...mapping, rollColumn: event.target.value || null })
                  }
                >
                  <option value="">None</option>
                  {sheet.headers.map((header) => (
                    <option key={header}>{header}</option>
                  ))}
                </select>
              </Field>
              <Field label="Learner name">
                <select
                  className="select"
                  value={mapping.nameColumn ?? ''}
                  onChange={(event) =>
                    setMapping({ ...mapping, nameColumn: event.target.value || null })
                  }
                >
                  <option value="">None</option>
                  {sheet.headers.map((header) => (
                    <option key={header}>{header}</option>
                  ))}
                </select>
              </Field>
              {scheme?.components.map((component) => (
                <Field label={component.name} key={component.id}>
                  <select
                    className="select"
                    value={mapping.componentColumns[component.id] ?? ''}
                    onChange={(event) =>
                      setMapping({
                        ...mapping,
                        componentColumns: {
                          ...mapping.componentColumns,
                          [component.id]: event.target.value,
                        },
                      })
                    }
                  >
                    <option value="">Not imported</option>
                    {sheet.headers.map((header) => (
                      <option key={header}>{header}</option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
          </Card>
        ) : null}

        {result ? (
          <Card>
            <CardHead
              title="Stages 4-6 — Match, validate and confirm"
              subtitle="Ambiguous, spelling-variation or missing matches stop for manual confirmation. Invalid rows stay visible and are not imported."
            />
            <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
              <Badge tone="success">{result.summary.ready} new</Badge>
              <Badge tone="warning">{result.summary.updates} updates</Badge>
              <Badge tone="danger">{result.summary.invalid} invalid</Badge>
              <Badge tone="danger">{result.summary.unmatched} unmatched</Badge>
              <Badge tone="danger">{result.summary.ambiguous} ambiguous</Badge>
              <Badge tone="danger">{result.summary.duplicate} duplicate</Badge>
            </div>
            <div className="table-wrap mt-2" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Workbook name</th>
                    <th>Roll / admission</th>
                    <th>Status</th>
                    <th>Matched learner</th>
                    <th>Values</th>
                    <th>Issues</th>
                  </tr>
                </thead>
                <tbody>
                  {result.preview.map((row) => (
                    <tr key={row.rowNumber}>
                      <td>{row.rowNumber}</td>
                      <td>{row.rawName || '—'}</td>
                      <td>{row.rawRoll || '—'}</td>
                      <td>{row.status}</td>
                      <td>
                        {terrain ? (
                          (workspace.learners.find((learner) => learner.id === row.matchedLearnerId)
                            ?.fullName ?? '—')
                        ) : (
                          <select
                            className="select"
                            aria-label={`Learner match for row ${row.rowNumber}`}
                            value={row.matchedLearnerId ?? manualMatches[row.rowNumber] ?? ''}
                            onChange={(event) =>
                              setManualMatches({
                                ...manualMatches,
                                [row.rowNumber]: event.target.value,
                              })
                            }
                          >
                            <option value="">Choose learner manually</option>
                            {context.learners.map((learner) => (
                              <option key={learner.id} value={learner.id}>
                                {learner.fullName}
                                {learner.admissionNumber ? ` (${learner.admissionNumber})` : ''}
                              </option>
                            ))}
                          </select>
                        )}
                        {row.matchMethod ? (
                          <div className="hint">Matched by {row.matchMethod}</div>
                        ) : null}
                      </td>
                      <td>
                        {Object.entries(row.values).map(([componentId, value]) => {
                          const component = scheme?.components.find(
                            (entry) => entry.id === componentId,
                          );
                          const existing = row.matchedLearnerId
                            ? workspace.marks[
                                markKey(selectedSubject!.id, row.matchedLearnerId, componentId)
                              ]?.value
                            : null;
                          return (
                            <div key={componentId}>
                              {component?.name}: {existing ?? 'blank'} → {value ?? 'blank'}
                            </div>
                          );
                        })}
                      </td>
                      <td>{row.errors.join('; ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="btn btn-primary mt-2"
              type="button"
              disabled={busy || terrain || result.operations.length === 0 || !selectedSubject}
              onClick={() => void commit()}
            >
              <Check size={15} /> Confirm and import {result.operations.length} marks
            </button>
            <p className="hint">
              Saved on this device first, then sent as single-record operations. Success is shown
              only after the school records acknowledge every mark. The uploader is the
              authenticated teacher; the prepared-by teacher is recorded separately when supplied.
            </p>
          </Card>
        ) : null}
      </div>
    </>
  );
}

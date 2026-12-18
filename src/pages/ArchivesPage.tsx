import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  CalendarDays,
  Cloud,
  Download,
  FileJson,
  FileSpreadsheet,
  History,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Modal } from '../components/ui';
import { createBackup, inspectBackup, type RestorePreview } from '../domain/backup';
import {
  createRecoveryExport,
  inspectRecoveryExport,
  type RecoveryPreview,
} from '../domain/recoveryExport';
import {
  collectReportingDataForWorkspace,
  restoreRecoveryExport,
} from '../offline/recoveryRestore';
import { getSyncMetadata, listAllConflicts, listOperations } from '../offline/offlineDb';
import { replaceWorkspace } from '../data/actions';
import { downloadTextFile, safeFilename } from '../domain/csv';
import {
  allSubjectMarksCsv,
  classResultsCsv,
  learnerPositionsCsv,
  subjectMarksCsv,
} from '../lib/exports';
import { formatDate, formatDateTime } from '../lib/format';
import type { Workspace } from '../domain/types';
import {
  connectDriveBackup,
  downloadBackup as downloadDriveBackup,
  DriveAuthError,
  driveBackupConnected,
  driveBackupWasUsed,
  listBackups,
  uploadBackup,
  type DriveBackupFile,
} from '../cloud/driveBackup';
import { useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useToast } from '../app/hooks';

export function ArchivesPage() {
  const state = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const { workspace } = state;
  const fileInput = useRef<HTMLInputElement>(null);
  const recoveryInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [recoveryPreview, setRecoveryPreview] = useState<RecoveryPreview | null>(null);
  const [recovery, setRecovery] = useState<Workspace | null>(null);
  const [recoveryConfirm, setRecoveryConfirm] = useState(false);
  const [subjectId, setSubjectId] = useState(workspace.subjects[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [driveConnected, setDriveConnected] = useState(driveBackupConnected());
  const [driveWasUsed, setDriveWasUsed] = useState(driveBackupWasUsed());
  const handleDriveError = (error: unknown, fallback: string) => {
    if (error instanceof DriveAuthError) {
      setDriveConnected(false);
      setDriveWasUsed(true);
      toast(error.message, 'warning');
      return;
    }
    toast(error instanceof Error ? error.message : fallback, 'error');
  };

  const [driveFiles, setDriveFiles] = useState<DriveBackupFile[]>([]);
  const [driveBusy, setDriveBusy] = useState(false);
  useEffect(() => {
    void store.readRecovery().then((value) => setRecovery(value ?? null));
  }, [store]);
  const refreshDrive = async () => {
    try {
      setDriveFiles(await listBackups());
      setDriveConnected(true);
    } catch (error) {
      setDriveConnected(false);
      toast(error instanceof Error ? error.message : 'Could not list Drive backups.', 'error');
    }
  };
  useEffect(() => {
    if (driveBackupConnected()) void refreshDrive();
    // Run once on mount; token state is in memory.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const activeClassId = workspace.settings.activeClassId ?? workspace.classes[0]?.id ?? null;
  const downloadBackup = async () => {
    const backup = await createBackup(workspace);
    downloadTextFile(
      `${safeFilename(`MaSBA backup ${new Date().toISOString().slice(0, 10)}`)}.json`,
      JSON.stringify(backup, null, 2),
      'application/json',
    );
    toast('Full backup downloaded. Keep it somewhere private.', 'success');
  };
  const downloadRecovery = async () => {
    try {
      const [operations, conflicts, syncMetadata] = await Promise.all([
        listOperations(),
        listAllConflicts(),
        getSyncMetadata(),
      ]);
      const reporting = await collectReportingDataForWorkspace(workspace);
      const file = await createRecoveryExport({
        workspace,
        operations,
        conflicts,
        syncMetadata,
        reporting,
        release: import.meta.env.VITE_APP_RELEASE ?? 'masba@local',
      });
      downloadTextFile(
        `${safeFilename(`MaSBA recovery ${new Date().toISOString().slice(0, 10)}`)}.json`,
        JSON.stringify(file, null, 2),
        'application/json',
      );
      toast(
        `Recovery export downloaded: ${file.operations.length} mark operation(s), ${file.conflicts.length} conflict record(s), ${file.manifest.counts.reportFields} report field set(s), ${file.manifest.counts.issuedReports} issued report(s). Keep it private.`,
        'success',
      );
    } catch (error) {
      toast(
        error instanceof Error ? error.message : 'Could not build the recovery export.',
        'error',
      );
    }
  };
  const handleRecoveryFile = async (file: File | undefined) => {
    if (!file) return;
    setRecoveryPreview(await inspectRecoveryExport(await file.text()));
  };
  const confirmRecoveryRestore = async () => {
    if (!recoveryPreview?.ok || !recoveryPreview.file) return;
    setBusy(true);
    try {
      const result = await restoreRecoveryExport(recoveryPreview.file, async (restored) => {
        await store.restoreWorkspace(
          replaceWorkspace(restored, 'Restored a private recovery export.'),
        );
      });
      toast(
        `Recovery export restored: workspace, ${result.operations} mark operation(s), ${result.reportFields} report field set(s), ${result.reportOperations} report operation(s), ${result.issuedReports} issued report(s). ${result.skippedOlderRecords} newer record(s) kept. Nothing was pushed.`,
        'success',
      );
      setRecoveryPreview(null);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Recovery restore failed.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const raw: unknown = JSON.parse(text);
      const result = await inspectBackup(raw);
      setPreview(result);
    } catch {
      toast('That file is not valid JSON. Choose a MaSBA backup.', 'error');
    }
  };
  const confirmRestore = async () => {
    if (!preview?.workspace) return;
    setBusy(true);
    try {
      const reason = `Restored backup exported ${preview.manifest?.exportedAt ?? 'unknown date'}.`;
      await store.restoreWorkspace(replaceWorkspace(preview.workspace, reason));
      toast('Backup restored. A recovery copy of the previous workspace is kept.', 'success');
      setPreview(null);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Restore failed.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const confirmRecovery = async () => {
    if (!recovery) return;
    setBusy(true);
    try {
      await store.restoreWorkspace(
        replaceWorkspace(recovery, 'Restored the device recovery copy.'),
      );
      toast('Recovery copy restored.', 'success');
      setRecoveryConfirm(false);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Recovery failed.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const openClass = (classId: string) => {
    const cls = workspace.classes.find((c) => c.id === classId);
    const term = workspace.terms.find((t) => t.id === cls?.termId);
    store.update((current) => ({
      ...current,
      settings: {
        ...current.settings,
        activeClassId: classId,
        activeTermId: term?.id ?? null,
        activeAcademicYearId: term?.academicYearId ?? null,
      },
    }));
    toast('Class opened in the workspace.', 'success');
  };
  return (
    <>
      <PageHeader
        title="Archives"
        subtitle="Past terms, complete backups, exports and recovery. Nothing is deleted automatically."
        actions={
          <>
            <button
              className="btn"
              data-tour="archives-restore"
              onClick={() => fileInput.current?.click()}
              type="button"
            >
              <Upload size={15} /> Restore backup
            </button>
            <button
              className="btn btn-primary"
              data-tour="archives-exports"
              onClick={downloadBackup}
              type="button"
            >
              <Download size={15} /> Download full backup
            </button>
            <input
              ref={fileInput}
              type="file"
              aria-label="Choose a MaSBA backup file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                void handleFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <button className="btn" onClick={() => void downloadRecovery()} type="button">
              <Download size={15} /> Recovery export
            </button>
            <button className="btn" onClick={() => recoveryInput.current?.click()} type="button">
              <Upload size={15} /> Restore recovery
            </button>
            <input
              ref={recoveryInput}
              type="file"
              aria-label="Choose a MaSBA recovery export"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                void handleRecoveryFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </>
        }
      />
      <div className="grid grid-3">
        <Card>
          <CardHead title="Class results CSV" subtitle="One row per learner, all subjects." />
          <button
            className="btn w-full"
            disabled={!activeClassId}
            onClick={() => {
              if (!activeClassId) return;
              downloadTextFile(
                `${safeFilename(`MaSBA class results ${workspace.classes.find((c) => c.id === activeClassId)?.name ?? ''}`)}.csv`,
                classResultsCsv(workspace, activeClassId),
              );
              toast('Class results exported.', 'success');
            }}
            type="button"
          >
            <FileSpreadsheet size={15} /> Export class results
          </button>
        </Card>
        <Card>
          <CardHead title="Learner positions CSV" subtitle="Overall averages and positions." />
          <button
            className="btn w-full"
            disabled={!activeClassId}
            onClick={() => {
              if (!activeClassId) return;
              downloadTextFile(
                `${safeFilename('MaSBA learner positions')}.csv`,
                learnerPositionsCsv(workspace, activeClassId),
              );
              toast('Learner positions exported.', 'success');
            }}
            type="button"
          >
            <FileSpreadsheet size={15} /> Export positions
          </button>
        </Card>
        <Card>
          <CardHead title="Subject marks CSV" subtitle="All components for one subject." />
          <select
            className="select"
            value={subjectId}
            onChange={(event) => setSubjectId(event.target.value)}
            aria-label="Subject to export"
          >
            {workspace.subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </select>
          <button
            className="btn w-full mt-2"
            disabled={!subjectId}
            onClick={() => {
              if (!subjectId) return;
              downloadTextFile(
                `${safeFilename(`MaSBA ${workspace.subjects.find((s) => s.id === subjectId)?.name ?? 'subject'} marks`)}.csv`,
                subjectMarksCsv(workspace, subjectId),
              );
              toast('Subject marks exported.', 'success');
            }}
            type="button"
          >
            <FileSpreadsheet size={15} /> Export subject marks
          </button>
        </Card>
      </div>
      <Card className="mt-4" data-tour="archives-drive">
        <CardHead
          title="Google Drive backups"
          subtitle="Optional. Stores complete JSON backups in your Drive. Google Sheets is not used as a database."
          actions={
            <Badge tone={driveConnected ? 'success' : driveWasUsed ? 'warning' : 'default'}>
              {driveConnected ? 'Connected' : driveWasUsed ? 'Reconnect needed' : 'Not connected'}
            </Badge>
          }
        />
        {!driveConnected ? (
          <div className="stack-sm">
            <button
              className="btn"
              disabled={driveBusy || !import.meta.env.VITE_GOOGLE_CLIENT_ID}
              onClick={async () => {
                setDriveBusy(true);
                try {
                  await connectDriveBackup(import.meta.env.VITE_GOOGLE_CLIENT_ID!);
                  setDriveConnected(true);
                  setDriveWasUsed(true);
                  await refreshDrive();
                  toast('Google Drive backup connected.', 'success');
                } catch (error) {
                  toast(error instanceof Error ? error.message : 'Could not connect.', 'error');
                } finally {
                  setDriveBusy(false);
                }
              }}
              type="button"
            >
              <Cloud size={15} /> {driveWasUsed ? 'Reconnect Google Drive' : 'Connect Google Drive'}
            </button>
            {driveWasUsed ? (
              <p className="hint">
                Drive access is held in memory only. The page reloaded or the access token expired,
                so reconnect to continue the pending backup or restore.
              </p>
            ) : null}
            {!import.meta.env.VITE_GOOGLE_CLIENT_ID ? (
              <p className="hint">Google OAuth client ID is not configured in this build.</p>
            ) : (
              <p className="hint">
                MaSBA asks only for access to files it creates. It cannot see the rest of your
                Drive.
              </p>
            )}
          </div>
        ) : (
          <div className="stack">
            <div className="row">
              <button
                className="btn btn-primary"
                disabled={driveBusy}
                onClick={async () => {
                  setDriveBusy(true);
                  try {
                    await uploadBackup(workspace);
                    await refreshDrive();
                    toast('Backup uploaded to Google Drive.', 'success');
                  } catch (error) {
                    handleDriveError(error, 'Backup failed.');
                  } finally {
                    setDriveBusy(false);
                  }
                }}
                type="button"
              >
                <Upload size={15} /> Back up now
              </button>
              <button className="btn" onClick={() => void refreshDrive()} type="button">
                <RefreshCw size={15} /> Refresh
              </button>
            </div>
            {driveFiles.length === 0 ? (
              <p className="muted small">No Drive backups yet.</p>
            ) : (
              <div className="table-wrap" tabIndex={0}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Backup</th>
                      <th>Created</th>
                      <th className="num">Size</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {driveFiles.map((file) => (
                      <tr key={file.id}>
                        <td className="name">{file.name}</td>
                        <td>{formatDateTime(file.createdTime)}</td>
                        <td className="num">
                          {file.size ? `${Math.round(Number(file.size) / 1024)} KB` : '—'}
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              className="btn btn-sm"
                              onClick={async () => {
                                try {
                                  const raw = await downloadDriveBackup(file.id);
                                  downloadTextFile(
                                    file.name,
                                    JSON.stringify(raw, null, 2),
                                    'application/json',
                                  );
                                  toast('Backup downloaded.', 'success');
                                } catch (error) {
                                  handleDriveError(error, 'Download failed.');
                                }
                              }}
                              type="button"
                            >
                              <Download size={13} /> Download
                            </button>
                            <button
                              className="btn btn-sm"
                              onClick={async () => {
                                try {
                                  const raw = await downloadDriveBackup(file.id);
                                  const result = await inspectBackup(raw);
                                  setPreview(result);
                                } catch (error) {
                                  handleDriveError(error, 'Restore check failed.');
                                }
                              }}
                              type="button"
                            >
                              <RotateCcw size={13} /> Restore
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="hint">
              Backups contain learner names and marks. Keep the Drive account private and download
              copies only to a trusted device.
            </p>
          </div>
        )}
      </Card>
      {recovery ? (
        <Card className="mt-4">
          <CardHead
            title="Recovery copy on this device"
            subtitle={`Saved ${formatDateTime(workspace.updatedAt)} · revision ${recovery.revision}`}
            actions={<Badge tone="warning">Available</Badge>}
          />
          <div className="row-between">
            <p className="small muted">
              A copy of a previous workspace is kept on this device. Restoring it replaces the
              current workspace, and the current one becomes the new recovery copy.
            </p>
            <button className="btn" onClick={() => setRecoveryConfirm(true)} type="button">
              <RotateCcw size={14} /> Review and restore
            </button>
          </div>
        </Card>
      ) : null}
      <Card className="mt-4">
        <CardHead
          title="All records by term"
          subtitle="Previous academic records stay intact when you start a new term."
          actions={<Badge>{workspace.classes.length} class(es)</Badge>}
        />
        {workspace.classes.length === 0 ? (
          <EmptyState
            icon={<Archive size={22} />}
            title="No records yet"
            description="Classes you create or import will appear here."
          />
        ) : (
          <div className="stack">
            {workspace.classes.map((cls) => {
              const term = workspace.terms.find((t) => t.id === cls.termId);
              const year = workspace.academicYears.find((y) => y.id === term?.academicYearId);
              const learners = workspace.learners.filter((l) => l.classId === cls.id);
              const subjects = workspace.subjects.filter((s) => s.classId === cls.id);
              const marks = Object.values(workspace.marks).filter((m) =>
                subjects.some((s) => s.id === m.subjectId),
              ).length;
              return (
                <div className="action-item" key={cls.id}>
                  <span className="action-icon">
                    <CalendarDays size={14} />
                  </span>
                  <span style={{ flex: 1 }}>
                    <div className="action-title">
                      {cls.name} · {term?.name ?? 'No term'}{' '}
                      {workspace.settings.activeClassId === cls.id ? (
                        <Badge tone="success">Open</Badge>
                      ) : null}
                    </div>
                    <div className="action-sub">
                      {year?.name ?? 'No year'} · {learners.length} learners · {subjects.length}{' '}
                      subjects · {marks} marks · updated {formatDate(cls.updatedAt)}
                    </div>
                  </span>
                  <button className="btn btn-sm" onClick={() => openClass(cls.id)} type="button">
                    <History size={13} /> Open
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Card>
      <Card className="mt-4">
        <CardHead
          title="Bulk export"
          subtitle="Every subject, every learner, one Excel-friendly file."
        />
        <button
          className="btn"
          onClick={() => {
            downloadTextFile(
              `${safeFilename('MaSBA all subject marks')}.csv`,
              allSubjectMarksCsv(workspace),
            );
            toast('All subject marks exported.', 'success');
          }}
          type="button"
        >
          <FileJson size={15} /> Export all subject marks
        </button>
      </Card>
      <Modal
        open={preview !== null}
        title="Review backup before restoring"
        description="A restore replaces the current workspace. A recovery copy is kept on this device first."
        onClose={() => setPreview(null)}
        wide
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setPreview(null)} type="button">
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={!preview?.ok || busy}
              onClick={confirmRestore}
              type="button"
            >
              Restore this backup
            </button>
          </>
        }
      >
        {preview ? (
          <div className="stack">
            {preview.manifest ? (
              <div className="stack-sm small">
                <div className="row-between">
                  <span className="muted">Exported</span>
                  <span>{formatDateTime(preview.manifest.exportedAt)}</span>
                </div>
                <div className="row-between">
                  <span className="muted">Schema version</span>
                  <span>{preview.manifest.schemaVersion}</span>
                </div>
                <div className="row-between">
                  <span className="muted">Revision</span>
                  <span>{preview.manifest.revision}</span>
                </div>
                <div className="row-between">
                  <span className="muted">Contents</span>
                  <span>
                    {preview.manifest.counts.learners} learners · {preview.manifest.counts.subjects}{' '}
                    subjects · {preview.manifest.counts.marks} marks
                  </span>
                </div>
              </div>
            ) : null}
            {preview.errors.length > 0 ? (
              <div className="card flat">
                <strong className="small">This backup cannot be restored:</strong>
                <ul className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {preview.errors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <Badge tone="success">Backup integrity checks passed</Badge>
            )}
            {preview.warnings.length > 0 ? (
              <div>
                <strong className="small">Warnings</strong>
                <ul className="small muted" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {preview.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
      <Modal
        open={recoveryConfirm}
        title="Restore recovery copy"
        description="This replaces the current workspace. The current workspace becomes the new recovery copy."
        onClose={() => setRecoveryConfirm(false)}
        footer={
          <>
            <button
              className="btn btn-ghost"
              onClick={() => setRecoveryConfirm(false)}
              type="button"
            >
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={confirmRecovery}
              disabled={busy}
              type="button"
            >
              Restore recovery copy
            </button>
          </>
        }
      >
        <p className="small muted">
          Recovery revision {recovery?.revision ?? '—'} · {recovery?.learners.length ?? 0} learners
          · {recovery?.subjects.length ?? 0} subjects
        </p>
      </Modal>
      <Modal
        open={recoveryPreview !== null}
        title="Restore a private recovery export?"
        description="This restores the workspace, the pending outbox operations and the conflict records from the file. Nothing is pushed to the cloud."
        onClose={() => setRecoveryPreview(null)}
        footer={
          <>
            <button
              className="btn btn-ghost"
              onClick={() => setRecoveryPreview(null)}
              type="button"
            >
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={confirmRecoveryRestore}
              disabled={busy || !recoveryPreview?.ok}
              type="button"
            >
              Restore recovery export
            </button>
          </>
        }
      >
        {recoveryPreview ? (
          <div className="stack-sm">
            {recoveryPreview.errors.map((message) => (
              <p className="error-text" key={message}>
                {message}
              </p>
            ))}
            {recoveryPreview.warnings.map((message) => (
              <p className="hint" key={message}>
                {message}
              </p>
            ))}
            {recoveryPreview.manifest ? (
              <p className="small muted">
                Exported {formatDateTime(recoveryPreview.manifest.exportedAt)} ·{' '}
                {recoveryPreview.manifest.counts.learners} learners ·{' '}
                {recoveryPreview.manifest.counts.marks} marks ·{' '}
                {recoveryPreview.manifest.counts.operations} pending operation(s) ·{' '}
                {recoveryPreview.manifest.counts.conflicts} conflict record(s),{' '}
                {recoveryPreview.manifest.counts.resolvedConflicts} resolved ·{' '}
                {recoveryPreview.manifest.counts.reportFields} report field set(s) ·{' '}
                {recoveryPreview.manifest.counts.issuedReports} issued report(s)
              </p>
            ) : null}
            {recoveryPreview.file?.reporting ? (
              <p className="hint">{recoveryPreview.file.reporting.protectedArtifactGuidance}</p>
            ) : null}
            <p className="hint">
              The current workspace is kept as the device recovery copy. Existing outbox rows with
              the same operation ID are replaced, not duplicated. Keep the file private.
            </p>
          </div>
        ) : null}
      </Modal>
    </>
  );
}

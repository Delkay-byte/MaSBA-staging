import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  CalendarDays,
  Download,
  FileJson,
  FileSpreadsheet,
  History,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Modal } from '../components/ui';
import { useWorkspaceState, useWorkspaceStore } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastProvider';
import { createBackup, inspectBackup, type RestorePreview } from '../domain/backup';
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

export function ArchivesPage() {
  const state = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const { workspace } = state;
  const fileInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [recovery, setRecovery] = useState<Workspace | null>(null);
  const [recoveryConfirm, setRecoveryConfirm] = useState(false);
  const [subjectId, setSubjectId] = useState(workspace.subjects[0]?.id ?? '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void store.readRecovery().then((value) => setRecovery(value ?? null));
  }, [store]);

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
            <button className="btn" onClick={() => fileInput.current?.click()} type="button">
              <Upload size={15} /> Restore backup
            </button>
            <button className="btn btn-primary" onClick={downloadBackup} type="button">
              <Download size={15} /> Download full backup
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                void handleFile(event.target.files?.[0]);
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
    </>
  );
}

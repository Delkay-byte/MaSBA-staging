import { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  Database,
  KeyRound,
  LockKeyhole,
  ShieldCheck,
  LogOut,
  Plus,
  Save,
  Settings,
  Trash2,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, Field, Modal } from '../components/ui';
import { InstallGuidance } from '../app/InstallPrompt';
import { updateScheme, updateSettings } from '../data/actions';
import { LocalRepository } from '../data/localRepository';
import { disconnectGoogle } from '../data/google/auth';
import type { AssessmentComponent } from '../domain/types';
import { newId } from '../domain/ids';
import { schemeTotalMax } from '../domain/assessment';
import { formatDateTime } from '../lib/format';
import { clearOfflineData, listAllConflicts, listOperations } from '../offline/offlineDb';
import type { SyncConflict } from '../offline/types';
import { clearGoogleIdToken, renderGoogleButton } from '../cloud/googleIdentity';
import { googleAuthLabel, useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import { collectSyncDiagnostic, syncDiagnosticFileName } from '../offline/syncDiagnostics';
import { classifySignInError, recentCspViolation, signInMessage } from '../cloud/cloudErrors';
import { SharedClassesCard } from '../components/SharedClassesCard';
import { ConflictReviewCard } from '../components/ConflictReview';
import type { ConflictReview } from '../offline/conflictReview';
import { downloadTextFile } from '../domain/csv';
import { buildDiagnostics } from '../lib/diagnostics';
import { useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useToast } from '../app/hooks';
import { useAppLock } from '../app/hooks';
import { useSync } from '../app/hooks';
import { useClassAccess } from '../app/access';
export function SettingsPage() {
  const state = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const { workspace } = state;
  const access = useClassAccess(workspace.settings.activeClassId ?? null);
  const classTeacher = !access.shared || access.role === 'class_teacher';
  const lock = useAppLock();
  const sync = useSync();
  const googleAuthStatus = useGoogleAuthStatus();
  const [cloudConflicts, setCloudConflicts] = useState<SyncConflict[]>([]);
  const [resolvedConflicts, setResolvedConflicts] = useState(0);
  const [conflictReviews, setConflictReviews] = useState<Record<string, ConflictReview>>({});
  const [loadingReviews, setLoadingReviews] = useState<string[]>([]);
  const [resolvingReviews, setResolvingReviews] = useState<string[]>([]);
  const [snapshotSummary, setSnapshotSummary] = useState<string[]>([]);
  const [classRoles, setClassRoles] = useState<string[]>([]);
  const [rolesKnown, setRolesKnown] = useState(false);
  const [checkingPermission, setCheckingPermission] = useState(false);

  useEffect(() => {
    let active = true;
    void listOperations()
      .then((rows) => {
        if (!active) return;
        const counts: Record<string, number> = {};
        for (const row of rows) {
          for (const change of row.changes) {
            const label = `${change.action} ${change.entityType}`;
            counts[label] = (counts[label] ?? 0) + 1;
          }
        }
        setSnapshotSummary(Object.entries(counts).map(([label, count]) => `${count} ${label}`));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [sync.state.pendingCount, sync.state.permissionRequiredCount, sync.state.conflictCount]);

  useEffect(() => {
    if (googleAuthStatus !== 'signed-in' || sync.collabState.status === 'local-only') {
      setClassRoles([]);
      setRolesKnown(false);
      return;
    }
    let active = true;
    void sync.collab
      .classes()
      .then((rows) => {
        if (!active) return;
        setClassRoles([...new Set(rows.map((row) => row.role))]);
        setRolesKnown(true);
      })
      .catch(() => {
        if (active) setRolesKnown(false);
      });
    return () => {
      active = false;
    };
  }, [googleAuthStatus, sync.collab, sync.collabState.status, sync.collabState.lastSuccessAt]);

  const snapshotStatusLabel = {
    'local-only': 'On this device only',
    idle: 'Saved on this device',
    offline: 'Saved on this device · offline',
    pending: 'Waiting to sync',
    syncing: 'Syncing',
    synced: 'Synced to school records',
    conflict: 'Needs attention',
    error: 'Needs attention',
    'auth-required': 'Sign in required',
    'permission-required': 'Permission required',
  }[sync.state.status];
  const roleExplanation = !rolesKnown
    ? 'Your shared-class role is not confirmed yet. Sign in to check it from school records.'
    : classRoles.length === 0
      ? 'No shared class role is recorded for this account. Classes created on this device stay local until a Class Teacher uploads them.'
      : classRoles.includes('class_teacher')
        ? 'Your role on at least one shared class is Class Teacher, so authorised workspace uploads are allowed for those classes only.'
        : classRoles.includes('subject_teacher')
          ? 'Your role on shared classes is Subject Teacher. You can send single-record mark and learner changes, but you cannot replace a whole workspace.'
          : 'Your role on shared classes is Viewer. You can read shared records, but you cannot send changes or replace a workspace.';

  const refreshConflicts = async () => {
    const rows = await listAllConflicts();
    setCloudConflicts(rows.filter((row) => !row.resolvedAt));
    setResolvedConflicts(rows.filter((row) => row.resolvedAt).length);
  };

  const loadReview = async (operationId: string) => {
    setLoadingReviews((current) => [...new Set([...current, operationId])]);
    try {
      const review = await sync.engine.loadConflictReview(operationId);
      setConflictReviews((current) => ({ ...current, [operationId]: review }));
    } catch (error) {
      toast(
        error instanceof Error ? error.message : 'Could not load the comparison for this conflict.',
        'error',
      );
    } finally {
      setLoadingReviews((current) => current.filter((id) => id !== operationId));
    }
  };

  const applyResolution = async (
    review: ConflictReview,
    resolution: 'keep-local' | 'use-server',
  ) => {
    const operationId = review.operationId;
    setResolvingReviews((current) => [...new Set([...current, operationId])]);
    try {
      await sync.engine.resolveConflict(operationId, resolution, {
        localFingerprint: review.localFingerprint,
        serverSnapshotRevision: review.serverSnapshotRevision,
      });
      toast(
        resolution === 'keep-local'
          ? 'Your copy was confirmed by the cloud. The conflict is resolved.'
          : 'The cloud copy was applied. The conflict is resolved.',
        'success',
      );
      setConflictReviews((current) => {
        const next = { ...current };
        delete next[operationId];
        return next;
      });
      await refreshConflicts();
    } catch (error) {
      toast(
        error instanceof Error
          ? error.message
          : 'Could not resolve the conflict. Your copies are preserved.',
        'error',
      );
      await refreshConflicts();
      await loadReview(operationId);
    } finally {
      setResolvingReviews((current) => current.filter((id) => id !== operationId));
    }
  };
  const cloudSignedIn = googleAuthStatus === 'signed-in';
  const googleButtonRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId || cloudSignedIn || !googleButtonRef.current) return;
    void renderGoogleButton(googleButtonRef.current, clientId, async () => {
      try {
        await sync.collab.bootstrapAccount();
      } catch (error) {
        const failure = classifySignInError(error, {
          online: navigator.onLine,
          violatedDirective: recentCspViolation(),
        });
        toast(signInMessage(failure === 'unknown' ? 'bootstrap-failed' : failure), 'error');
        return;
      }
      try {
        await sync.engine.syncNow();
        // Signing in alone must not submit a large paused collaboration
        // backlog; the teacher starts that explicitly from Shared classes.
        toast('Signed in for cloud sync.', 'success');
      } catch {
        toast(
          'Signed in, but syncing did not finish. Your records on this device are unchanged. Retry from Sync.',
          'warning',
        );
      }
    }).catch(() => {
      toast(signInMessage('config'), 'error');
    });
  }, [cloudSignedIn, sync, toast]);

  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [disablePin, setDisablePin] = useState('');
  const [lockTimeoutDraft, setLockTimeoutDraft] = useState(String(lock.timeoutMinutes));
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultConfirm, setVaultConfirm] = useState('');
  const [teacherName, setTeacherName] = useState(workspace.settings.teacherName);
  const [schoolName, setSchoolName] = useState(workspace.settings.schoolName);
  const [passThreshold, setPassThreshold] = useState(
    workspace.settings.passThreshold === null ? '' : String(workspace.settings.passThreshold),
  );
  const [weighting, setWeighting] = useState(workspace.settings.overallWeighting);
  const [strengthThreshold, setStrengthThreshold] = useState(
    String(workspace.settings.strengthThreshold),
  );
  const [supportThreshold, setSupportThreshold] = useState(
    String(workspace.settings.supportThreshold),
  );
  const [targetThreshold, setTargetThreshold] = useState(
    String(workspace.settings.targetThreshold),
  );
  const [declineThreshold, setDeclineThreshold] = useState(
    String(workspace.settings.declineThreshold),
  );
  const [weights, setWeights] = useState<Record<string, string>>(
    Object.fromEntries(
      workspace.subjects.map((subject) => [
        subject.id,
        String(workspace.settings.subjectWeights[subject.id] ?? 1),
      ]),
    ),
  );
  const [schemeId, setSchemeId] = useState(workspace.schemes[0]?.id ?? '');
  const [components, setComponents] = useState<AssessmentComponent[]>([]);
  const [examScaleMax, setExamScaleMax] = useState(50);
  const [schemeModal, setSchemeModal] = useState(false);
  const [signOutConfirm, setSignOutConfirm] = useState(false);
  const scheme = workspace.schemes.find((s) => s.id === schemeId) ?? workspace.schemes[0];
  const loadedSchemeId = useRef('');
  useEffect(() => {
    if (!scheme || loadedSchemeId.current === scheme.id) return;
    loadedSchemeId.current = scheme.id;
    setComponents(
      [...scheme.components]
        .sort((a, b) => a.order - b.order)
        .map((component) => ({ ...component })),
    );
    setExamScaleMax(scheme.examScaleMax);
  }, [scheme]);
  useEffect(() => {
    void listAllConflicts().then((rows) => {
      setCloudConflicts(rows.filter((row) => !row.resolvedAt));
      setResolvedConflicts(rows.filter((row) => row.resolvedAt).length);
    });
  }, [sync.state.conflictCount]);
  const saveSettings = () => {
    const threshold = passThreshold.trim() === '' ? null : Number(passThreshold);
    if (threshold !== null && (!Number.isFinite(threshold) || threshold < 0 || threshold > 100)) {
      toast('The pass threshold must be between 0 and 100, or blank.', 'warning');
      return;
    }
    const numericWeights = Object.fromEntries(
      Object.entries(weights).map(([key, value]) => [key, Number(value)]),
    );
    const thresholds = {
      strengthThreshold: Number(strengthThreshold),
      supportThreshold: Number(supportThreshold),
      targetThreshold: Number(targetThreshold),
      declineThreshold: Number(declineThreshold),
    };
    for (const [label, value] of Object.entries(thresholds)) {
      if (!Number.isFinite(value) || value < 0) {
        toast(`${label} must be a positive number.`, 'warning');
        return;
      }
    }
    if (
      thresholds.strengthThreshold > 100 ||
      thresholds.supportThreshold > 100 ||
      thresholds.targetThreshold > 100
    ) {
      toast('Percentage thresholds must be between 0 and 100.', 'warning');
      return;
    }
    if (thresholds.supportThreshold >= thresholds.strengthThreshold) {
      toast('The support threshold must be lower than the strength threshold.', 'warning');
      return;
    }
    if (weighting === 'custom') {
      if (Object.values(numericWeights).some((value) => !Number.isFinite(value) || value < 0)) {
        toast('Subject weights must be zero or positive numbers.', 'warning');
        return;
      }
      if (Object.values(numericWeights).reduce((a, b) => a + b, 0) <= 0) {
        toast('At least one subject weight must be greater than zero.', 'warning');
        return;
      }
    }
    store.update((current) =>
      updateSettings(current, {
        teacherName: teacherName.trim(),
        schoolName: schoolName.trim(),
        passThreshold: threshold,
        overallWeighting: weighting,
        subjectWeights: weighting === 'custom' ? numericWeights : {},
        ...thresholds,
      }),
    );
    toast('Settings saved.', 'success');
  };
  const saveScheme = () => {
    try {
      store.update((current) => updateScheme(current, scheme.id, components, examScaleMax));
      toast('Assessment scheme saved.', 'success');
      setSchemeModal(false);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not save the scheme.', 'error');
    }
  };
  const signOut = async () => {
    disconnectGoogle();
    clearGoogleIdToken();
    await new LocalRepository().clearAll();
    await clearOfflineData();
    window.location.hash = '';
    window.location.reload();
  };
  const activeSubjects = workspace.subjects;
  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Account, storage, assessment configuration and data controls."
        actions={
          <button className="btn btn-primary" onClick={saveSettings} type="button">
            <Save size={15} /> Save settings
          </button>
        }
      />
      {!classTeacher ? (
        <Card className="mt-4">
          <CardHead
            title="Your account"
            subtitle="School and assessment configuration is managed by the Class Teacher."
          />
          <p className="hint">
            You can still use My subjects, Messages, Help and sign out from this page. Ask the Class
            Teacher to change school, scheme or reporting settings.
          </p>
        </Card>
      ) : null}
      {classTeacher ? (
        <div className="grid grid-2 mt-4">
          <Card>
            <CardHead
              title="Teacher and school"
              subtitle="Used on exports and printed summaries."
            />
            <div className="stack">
              <Field label="Teacher name">
                <input
                  className="input"
                  value={teacherName}
                  onChange={(e) => setTeacherName(e.target.value)}
                />
              </Field>
              <Field label="School name">
                <input
                  className="input"
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                />
              </Field>
              <Field
                label="Pass threshold"
                hint="Leave blank unless the school has an official pass mark. MaSBA never invents one."
              >
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={100}
                  step="0.1"
                  placeholder="Not configured"
                  value={passThreshold}
                  onChange={(e) => setPassThreshold(e.target.value)}
                />
              </Field>
            </div>
          </Card>
          <Card>
            <CardHead
              title="Overall weighting"
              subtitle="Equal weighting is the default. Only change it with an explicit school rule."
            />
            <div className="segmented" role="tablist" aria-label="Weighting mode">
              <button
                className={weighting === 'equal' ? 'active' : ''}
                onClick={() => setWeighting('equal')}
                role="tab"
                aria-selected={weighting === 'equal'}
                type="button"
              >
                Equal
              </button>
              <button
                className={weighting === 'custom' ? 'active' : ''}
                onClick={() => setWeighting('custom')}
                role="tab"
                aria-selected={weighting === 'custom'}
                type="button"
              >
                Custom
              </button>
            </div>
            {weighting === 'custom' ? (
              <div className="stack-sm mt-3">
                {activeSubjects.length === 0 ? (
                  <p className="muted small">No subjects in the active class.</p>
                ) : (
                  activeSubjects.map((subject) => (
                    <div className="row-between" key={subject.id}>
                      <span className="small">{subject.name}</span>
                      <input
                        className="input"
                        style={{ width: 90 }}
                        type="number"
                        min={0}
                        step="0.5"
                        value={weights[subject.id] ?? '1'}
                        onChange={(event) =>
                          setWeights((current) => ({
                            ...current,
                            [subject.id]: event.target.value,
                          }))
                        }
                        aria-label={`Weight for ${subject.name}`}
                      />
                    </div>
                  ))
                )}
                <p className="hint">
                  Weights apply only to subjects included in the overall result. A weight of zero
                  excludes that subject from the average.
                </p>
              </div>
            ) : (
              <p className="hint mt-3">
                Every required subject contributes equally after being normalized to 100.
              </p>
            )}
          </Card>
        </div>
      ) : null}
      {classTeacher ? (
        <Card className="mt-4">
          <CardHead
            title="Assessment schemes"
            subtitle="Components and maxima are configurable per subject. The workbook scheme is the default."
            actions={
              <button className="btn btn-sm" onClick={() => setSchemeModal(true)} type="button">
                <Settings size={13} /> Edit scheme
              </button>
            }
          />
          <div className="stack-sm">
            <select
              className="select"
              value={scheme?.id ?? ''}
              onChange={(event) => setSchemeId(event.target.value)}
              aria-label="Choose assessment scheme"
            >
              {workspace.schemes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            {scheme ? (
              <>
                <div className="row">
                  {[...scheme.components]
                    .sort((a, b) => a.order - b.order)
                    .map((component) => (
                      <Badge
                        key={component.id}
                        tone={component.kind === 'exam' ? 'blue' : 'default'}
                      >
                        {component.name} /{component.max}
                      </Badge>
                    ))}
                  <Badge tone="success">Total /{schemeTotalMax(scheme)}</Badge>
                </div>
                <p className="hint">
                  Used by {workspace.subjects.filter((s) => s.schemeId === scheme.id).length}{' '}
                  subject(s).
                </p>
              </>
            ) : null}
          </div>
        </Card>
      ) : null}
      <Card className="mt-4">
        <CardHead
          title="Data controls"
          subtitle="What is stored on this device and in the browser."
          actions={<Badge tone="default">Offline-first</Badge>}
        />
        <div className="stack-sm small muted">
          <div className="row-between">
            <span>Last successful save</span>
            <span>{formatDateTime(state.lastSavedAt)}</span>
          </div>
          <div className="row-between">
            <span>Workspace revision</span>
            <span>{workspace.revision}</span>
          </div>
          <p>
            Access tokens are kept in memory only. The workspace, unsaved edits and a recovery copy
            live in this browser's IndexedDB until saved, cleared or signed out.
          </p>
          <div className="row">
            <button
              className="btn btn-sm"
              onClick={async () => {
                await store.discardPending();
                toast('Unsaved recovery copy cleared.', 'success');
              }}
              type="button"
            >
              <Trash2 size={13} /> Clear unsaved recovery copy
            </button>
            <button
              className="btn btn-sm btn-danger"
              onClick={() => setSignOutConfirm(true)}
              type="button"
            >
              <LogOut size={13} /> Sign out and clear device cache
            </button>
          </div>
          <p className="hint">
            Signing out clears the local workspace and any queued changes on this device. It does
            not delete cloud records or Google Drive backups. Download a backup first if changes are
            unsynced.
          </p>
        </div>
      </Card>
      {classTeacher ? (
        <Card className="mt-4">
          <CardHead
            title="Performance thresholds"
            subtitle="Used by strengths, support lists, at-risk indicators and assessment quality. They are configurable, not fixed labels."
          />
          <div className="grid grid-4">
            <Field label="Strength at or above" hint="Default 70%">
              <input
                className="input"
                type="number"
                min={0}
                max={100}
                value={strengthThreshold}
                onChange={(event) => setStrengthThreshold(event.target.value)}
              />
            </Field>
            <Field label="Support at or below" hint="Default 40%">
              <input
                className="input"
                type="number"
                min={0}
                max={100}
                value={supportThreshold}
                onChange={(event) => setSupportThreshold(event.target.value)}
              />
            </Field>
            <Field label="Target" hint="Default 60%">
              <input
                className="input"
                type="number"
                min={0}
                max={100}
                value={targetThreshold}
                onChange={(event) => setTargetThreshold(event.target.value)}
              />
            </Field>
            <Field label="Decline alert" hint="Points, default 5">
              <input
                className="input"
                type="number"
                min={0}
                value={declineThreshold}
                onChange={(event) => setDeclineThreshold(event.target.value)}
              />
            </Field>
          </div>
        </Card>
      ) : null}
      {classTeacher ? (
        <Card className="mt-4">
          <CardHead
            title="Cloud sync"
            subtitle="Convex is the authoritative cloud copy. This device keeps working offline and syncs queued changes."
            actions={
              <Badge
                tone={
                  sync.state.status === 'synced'
                    ? 'success'
                    : sync.state.status === 'conflict' ||
                        sync.state.status === 'error' ||
                        sync.state.status === 'auth-required' ||
                        sync.state.status === 'permission-required'
                      ? 'danger'
                      : sync.state.status === 'pending' ||
                          sync.state.status === 'offline' ||
                          sync.state.status === 'syncing'
                        ? 'warning'
                        : 'default'
                }
              >
                {snapshotStatusLabel}
              </Badge>
            }
          />
          <div className="stack-sm">
            <div className="row-between small">
              <span className="muted">Connection</span>
              <span>{sync.state.online ? 'Online' : 'Offline'}</span>
            </div>
            <div className="row-between small">
              <span className="muted">Cloud sign-in</span>
              <span>{googleAuthLabel(googleAuthStatus)}</span>
            </div>
            <div className="row-between small">
              <span className="muted">Download (pull)</span>
              <span>
                {sync.state.pullStatus}
                {sync.state.pullSessionId ? ` · ref ${sync.state.pullSessionId.slice(0, 8)}` : ''}
              </span>
            </div>
            <div className="row-between small">
              <span className="muted">Upload (push)</span>
              <span>{sync.state.pushStatus}</span>
            </div>
            <div className="card flat" data-testid="collab-sync-summary">
              <strong className="small">Single-record collaboration changes</strong>
              <div className="row-between small">
                <span className="muted">Queued on this device</span>
                <span>{sync.collabState.pendingCount}</span>
              </div>
              <div className="row-between small">
                <span className="muted">Conflicts / rejected needing attention</span>
                <span>
                  {sync.collabState.conflictCount} / {sync.collabState.rejectedCount}
                </span>
              </div>
              <p className="hint">
                Mark and learner edits. Any role with permission may send these. They are sent one
                record at a time and never replace the workspace. Local records are kept if the
                server rejects or conflicts with a change.
              </p>
            </div>
            <div className="card flat" data-testid="snapshot-sync-summary">
              <strong className="small">Whole-workspace snapshot changes</strong>
              <div className="row-between small">
                <span className="muted">Waiting to sync</span>
                <span>{sync.state.pendingCount}</span>
              </div>
              <div className="row-between small">
                <span className="muted">Permission required</span>
                <span>{sync.state.permissionRequiredCount}</span>
              </div>
              {snapshotSummary.length > 0 ? (
                <p className="hint">
                  Contains: {snapshotSummary.join(' · ')}. Only counts are shown here.
                </p>
              ) : null}
              <p className="hint">{roleExplanation}</p>
              {sync.state.permissionRequiredCount > 0 ? (
                <div className="stack-sm">
                  <p className="error-text">
                    {sync.state.permissionRequiredCount} whole-workspace change(s) on this device
                    need the Class Teacher. They are kept safely on this device and are not sent.
                    Subject Teachers and Viewers must not replace the workspace; permitted mark and
                    learner changes still sync individually. Ask the Class Teacher to sign in on
                    this device and upload the snapshot, or keep working — nothing is lost.
                  </p>
                  <button
                    className="btn btn-sm"
                    type="button"
                    disabled={checkingPermission || !sync.state.online}
                    onClick={async () => {
                      setCheckingPermission(true);
                      try {
                        const released = await sync.engine.recheckPermissionRequired();
                        toast(
                          released > 0
                            ? 'Permission confirmed. Uploading the authorised workspace snapshot.'
                            : 'This account is still not the Class Teacher for every class in the snapshot. It stays saved on this device.',
                          released > 0 ? 'success' : 'warning',
                        );
                      } finally {
                        setCheckingPermission(false);
                      }
                    }}
                  >
                    Check permission again
                  </button>
                </div>
              ) : null}
              <p className="hint">
                Whole-workspace uploads are limited to the authorised Class Teacher workflow. They
                never run automatically after refresh, sign-in or reconnect, and a stale snapshot
                cannot overwrite newer collaboration changes.
              </p>
            </div>
            <div className="row-between small">
              <span className="muted">Snapshot conflicts needing attention</span>
              <span>{sync.state.conflictCount}</span>
            </div>
            <div className="row-between small">
              <span className="muted">Resolved conflict records kept</span>
              <span>{resolvedConflicts}</span>
            </div>
            <div className="row-between small">
              <span className="muted">Last successful pull</span>
              <span>{formatDateTime(sync.state.lastPulledAt)}</span>
            </div>
            <div className="row-between small">
              <span className="muted">Last successful push</span>
              <span>{formatDateTime(sync.state.lastPushedAt)}</span>
            </div>
            <div className="row-between small">
              <span className="muted">Last fully successful sync</span>
              <span>{formatDateTime(sync.state.lastFullySyncedAt)}</span>
            </div>
            <div className="row-between small">
              <span className="muted">Cloud revision</span>
              <span>{sync.state.serverRevision}</span>
            </div>
            {sync.state.conflictCount > 0 ? (
              <p className="hint">
                Not fully synced: {sync.state.conflictCount} conflict(s) need attention below. A
                recent pull does not resolve them.
              </p>
            ) : null}
            {sync.state.error ? (
              <p className="error-text">
                {sync.state.permissionRequiredCount > 0 &&
                /FORBIDDEN|Class Teacher/i.test(sync.state.error)
                  ? 'Permission required: only the Class Teacher can replace this workspace. Your local records are unchanged.'
                  : sync.state.error}
              </p>
            ) : null}
            {!sync.state.retryable && sync.state.pullStatus === 'failed' ? (
              <p className="hint">
                This failure will not get better by retrying. Update MaSBA or ask for support with
                the reference above.
              </p>
            ) : null}
            <div className="row">
              <button
                className="btn btn-sm"
                onClick={() => void sync.engine.syncNow()}
                disabled={sync.state.pushStatus === 'running'}
                type="button"
              >
                <Cloud size={13} /> Sync now
              </button>
              <button
                className="btn btn-sm"
                onClick={() => void sync.engine.retryNow()}
                disabled={sync.state.pushStatus === 'running' || !sync.state.retryable}
                type="button"
              >
                Retry failed
              </button>
              {sync.state.pullSessionId ? (
                <button
                  className="btn btn-sm"
                  onClick={async () => {
                    try {
                      await sync.engine.pullNow({ force: true });
                      toast('Finished downloading the school records.', 'success');
                    } catch (error) {
                      toast(
                        error instanceof Error ? error.message : 'Could not finish the download.',
                        'error',
                      );
                    }
                  }}
                  disabled={sync.state.pullStatus === 'running'}
                  type="button"
                >
                  Resume download
                </button>
              ) : null}
              <button
                className="btn btn-sm"
                onClick={async () => {
                  try {
                    await sync.engine.pullNow();
                    toast('Loaded the latest cloud copy.', 'success');
                  } catch (error) {
                    toast(
                      error instanceof Error ? error.message : 'Could not pull from the cloud.',
                      'error',
                    );
                  }
                }}
                disabled={
                  sync.state.pullStatus === 'running' ||
                  (sync.state.pullStatus === 'failed' && !sync.state.retryable)
                }
                type="button"
              >
                Pull from cloud
              </button>
              <button
                className="btn btn-sm"
                onClick={async () => {
                  try {
                    const report = await collectSyncDiagnostic();
                    downloadTextFile(
                      syncDiagnosticFileName(),
                      JSON.stringify(report, null, 2),
                      'application/json',
                    );
                    toast(
                      'Sync diagnostic downloaded. It contains counts only, no marks.',
                      'success',
                    );
                  } catch (error) {
                    toast(
                      error instanceof Error ? error.message : 'Could not create the diagnostic.',
                      'error',
                    );
                  }
                }}
                type="button"
              >
                Download sync diagnostic
              </button>
              <span className="hint">
                Pull downloads the school records. It is not the same as Keep my copy or Use cloud
                copy, which decide one conflicting record. The diagnostic contains counts and record
                IDs only — no learner names, marks, or tokens.
              </span>
              {import.meta.env.VITE_GOOGLE_CLIENT_ID ? (
                cloudSignedIn ? (
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      clearGoogleIdToken();
                      toast('Google sign-in cleared for this session.', 'success');
                    }}
                    type="button"
                  >
                    Sign out of Google
                  </button>
                ) : (
                  <div ref={googleButtonRef} data-testid="google-signin" />
                )
              ) : null}
            </div>
            {!import.meta.env.VITE_GOOGLE_CLIENT_ID ? null : (
              <p className="hint">
                Signing in uses your Google account. MaSBA has no password or registration form.
                Without signing in, MaSBA keeps working on this device only and nothing is sent to
                school records.
              </p>
            )}
            {sync.state.status === 'local-only' ? (
              <p className="hint">
                Cloud sync is not configured in this build. MaSBA still works offline on this
                device.
              </p>
            ) : null}
            {cloudConflicts.length ? (
              <div className="stack-sm">
                <strong className="small">Conflicting records</strong>
                <p className="hint">
                  Nothing has been overwritten. Open the comparison to see exactly which record and
                  values differ before choosing a copy.
                </p>
                {cloudConflicts.map((conflict) => {
                  const review = conflictReviews[conflict.operationId];
                  const loading = loadingReviews.includes(conflict.operationId);
                  if (review) {
                    return (
                      <ConflictReviewCard
                        key={conflict.operationId}
                        review={review}
                        busy={resolvingReviews.includes(conflict.operationId)}
                        onKeepLocal={(row) => void applyResolution(row, 'keep-local')}
                        onUseCloud={(row) => void applyResolution(row, 'use-server')}
                        onReload={(id) => void loadReview(id)}
                      />
                    );
                  }
                  return (
                    <div className="card flat" key={conflict.operationId}>
                      <div className="small">
                        A local change conflicts with cloud revision {conflict.serverRevision}.
                        Detected {formatDateTime(conflict.detectedAt)}.
                      </div>
                      <div className="row">
                        <button
                          className="btn btn-sm"
                          type="button"
                          disabled={loading}
                          aria-busy={loading}
                          onClick={() => void loadReview(conflict.operationId)}
                        >
                          {loading ? 'Loading comparison…' : 'Review this conflict'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}
      {classTeacher ? (
        <Card className="mt-4" data-tour="settings-lock">
          <CardHead
            title="Device lock"
            subtitle="A local PIN protects the app after inactivity. It is verified on this device and is never sent to a server."
            actions={
              <Badge tone={lock.enabled ? 'success' : 'default'}>
                {lock.enabled ? 'On' : 'Off'}
              </Badge>
            }
          />
          {lock.enabled ? (
            <div className="stack">
              <div className="row-between small">
                <span className="muted">Lock after inactivity</span>
                <span className="row">
                  <input
                    className="input"
                    style={{ width: 90 }}
                    type="number"
                    min={1}
                    max={240}
                    value={lockTimeoutDraft}
                    onChange={(event) => setLockTimeoutDraft(event.target.value)}
                    aria-label="Lock timeout in minutes"
                  />
                  <span>minutes</span>
                  <button
                    className="btn btn-sm"
                    onClick={async () => {
                      try {
                        await lock.updateTimeout(Number(lockTimeoutDraft));
                        toast('Lock timeout saved.', 'success');
                      } catch (error) {
                        toast(error instanceof Error ? error.message : 'Could not save.', 'error');
                      }
                    }}
                    type="button"
                  >
                    Save
                  </button>
                </span>
              </div>
              <div className="row">
                <button className="btn" onClick={lock.lockNow} type="button">
                  <LockKeyhole size={14} /> Lock now
                </button>
              </div>
              <div className="row">
                <input
                  className="input"
                  style={{ maxWidth: 180 }}
                  type="password"
                  inputMode="numeric"
                  placeholder="PIN to turn off"
                  aria-label="PIN to turn off the device lock"
                  value={disablePin}
                  onChange={(event) => setDisablePin(event.target.value.replace(/\D/g, ''))}
                />
                <button
                  className="btn btn-danger"
                  onClick={async () => {
                    const ok = await lock.disable(disablePin);
                    setDisablePin('');
                    toast(
                      ok ? 'Device lock turned off.' : 'That PIN is not correct.',
                      ok ? 'success' : 'error',
                    );
                  }}
                  type="button"
                >
                  Turn off
                </button>
              </div>
            </div>
          ) : (
            <div className="stack">
              <div className="row">
                <input
                  className="input"
                  style={{ maxWidth: 180 }}
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  placeholder="New PIN (4–8 digits)"
                  aria-label="New device PIN"
                  value={pin}
                  onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
                />
                <input
                  className="input"
                  style={{ maxWidth: 180 }}
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  placeholder="Confirm PIN"
                  aria-label="Confirm device PIN"
                  value={confirmPin}
                  onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, ''))}
                />
                <input
                  className="input"
                  style={{ width: 90 }}
                  type="number"
                  min={1}
                  max={240}
                  value={lockTimeoutDraft}
                  onChange={(event) => setLockTimeoutDraft(event.target.value)}
                  aria-label="Lock timeout in minutes"
                />
                <button
                  className="btn btn-primary"
                  onClick={async () => {
                    if (pin !== confirmPin) {
                      toast('The PIN entries do not match.', 'warning');
                      return;
                    }
                    try {
                      await lock.configure(pin, Number(lockTimeoutDraft));
                      setPin('');
                      setConfirmPin('');
                      toast('Device lock enabled.', 'success');
                    } catch (error) {
                      toast(
                        error instanceof Error ? error.message : 'Could not enable the lock.',
                        'error',
                      );
                    }
                  }}
                  type="button"
                >
                  <LockKeyhole size={14} /> Enable lock
                </button>
              </div>
              <p className="hint">
                Use a PIN you can remember. Only a one-way verifier is stored on this device. It
                protects against casual access, not against malware or a determined attacker.
              </p>
            </div>
          )}
        </Card>
      ) : null}
      <SharedClassesCard />
      {classTeacher ? (
        <Card className="mt-4">
          <CardHead
            title="Local data encryption"
            subtitle="Learner records saved on this device are encrypted with AES-GCM when a recovery vault exists."
            actions={
              <Badge tone={lock.vaultPresent ? 'success' : 'default'}>
                {lock.vaultPresent ? 'Encrypted' : 'Not enabled'}
              </Badge>
            }
          />
          {lock.vaultPresent ? (
            <div className="row">
              <button className="btn" onClick={lock.lockData} type="button">
                <LockKeyhole size={14} /> Lock encrypted records
              </button>
              <p className="hint">
                Forgetting the passphrase loses local records. Recover them from an authorised cloud
                backup or Drive backup.
              </p>
            </div>
          ) : (
            <div className="stack">
              <div className="row">
                <input
                  className="input"
                  style={{ maxWidth: 220 }}
                  type="password"
                  autoComplete="off"
                  placeholder="Recovery passphrase"
                  aria-label="New recovery passphrase"
                  value={vaultPassphrase}
                  onChange={(event) => setVaultPassphrase(event.target.value)}
                />
                <input
                  className="input"
                  style={{ maxWidth: 220 }}
                  type="password"
                  autoComplete="off"
                  placeholder="Confirm passphrase"
                  aria-label="Confirm recovery passphrase"
                  value={vaultConfirm}
                  onChange={(event) => setVaultConfirm(event.target.value)}
                />
                <button
                  className="btn btn-primary"
                  type="button"
                  onClick={async () => {
                    if (vaultPassphrase !== vaultConfirm) {
                      toast('The passphrase entries do not match.', 'warning');
                      return;
                    }
                    try {
                      await lock.createDataVault(vaultPassphrase);
                      setVaultPassphrase('');
                      setVaultConfirm('');
                      toast('Local data encryption enabled.', 'success');
                    } catch (error) {
                      toast(
                        error instanceof Error ? error.message : 'Could not enable encryption.',
                        'error',
                      );
                    }
                  }}
                >
                  <ShieldCheck size={14} /> Enable encryption
                </button>
              </div>
              <p className="hint">
                Use at least 12 characters with non-digit characters. The passphrase is never stored
                and cannot be recovered by BloomCore.
              </p>
            </div>
          )}
        </Card>
      ) : null}
      <Card className="mt-4">
        <CardHead title="About MaSBA" subtitle="BloomCore Technologies" />
        <div className="row small muted">
          <span>Version 1.0.0</span>
          <span>·</span>
          <span>Release {import.meta.env.VITE_APP_RELEASE ?? 'local'}</span>
          <span>·</span>
          <span>Schema {workspace.schemaVersion}</span>
          <span>·</span>
          <span>Standard BC-SEC-STD-001 v1.0</span>
          <span>·</span>
          <span>Runtime tier 2 (Convex backend), confidential learner data</span>
        </div>
        <div className="mt-3">
          <strong className="small">Install MaSBA</strong>
          <InstallGuidance />
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button
            className="btn btn-sm"
            type="button"
            onClick={() =>
              downloadTextFile(
                'masba-diagnostics.json',
                JSON.stringify(
                  buildDiagnostics({
                    release: import.meta.env.VITE_APP_RELEASE ?? 'masba@local',
                    status: state.status,
                    mode: state.mode,
                    online: sync.state.online,
                    pendingCount:
                      sync.state.pendingCount +
                      sync.state.permissionRequiredCount +
                      sync.collabState.pendingCount,
                    conflictCount: sync.state.conflictCount + sync.collabState.conflictCount,
                    rejectedCount: sync.collabState.rejectedCount,
                    error: sync.state.error ?? sync.collabState.error,
                    message: state.message,
                  }),
                  null,
                  2,
                ),
                'application/json',
              )
            }
          >
            Download support diagnostics
          </button>
          <span className="hint">
            Contains counts and error codes only. No learner names, marks or tokens.
          </span>
        </div>
      </Card>
      <Modal
        open={schemeModal}
        title="Edit assessment scheme"
        description="Continuous assessment components plus exactly one examination component."
        onClose={() => setSchemeModal(false)}
        wide
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setSchemeModal(false)} type="button">
              Cancel
            </button>
            <button className="btn btn-primary" onClick={saveScheme} type="button">
              Save scheme
            </button>
          </>
        }
      >
        {scheme ? (
          <div className="stack">
            <Field label="Scheme name">
              <input className="input" value={scheme.name} readOnly aria-readonly="true" />
            </Field>
            <Field
              label="Scaled examination maximum"
              hint="The workbook scales the raw examination mark to 50."
            >
              <input
                className="input"
                type="number"
                min={1}
                step="1"
                value={examScaleMax}
                onChange={(event) => setExamScaleMax(Number(event.target.value))}
              />
            </Field>
            <div className="stack-sm">
              {components.map((component, index) => (
                <div className="row" key={component.id}>
                  <input
                    className="input"
                    style={{ flex: 2 }}
                    value={component.name}
                    onChange={(event) =>
                      setComponents((current) =>
                        current.map((item) =>
                          item.id === component.id ? { ...item, name: event.target.value } : item,
                        ),
                      )
                    }
                    aria-label={`Component ${index + 1} name`}
                  />
                  <input
                    className="input"
                    style={{ width: 90 }}
                    type="number"
                    min={0.1}
                    step="0.1"
                    value={component.max}
                    onChange={(event) =>
                      setComponents((current) =>
                        current.map((item) =>
                          item.id === component.id
                            ? { ...item, max: Number(event.target.value) }
                            : item,
                        ),
                      )
                    }
                    aria-label={`Component ${index + 1} maximum`}
                  />
                  <Badge tone={component.kind === 'exam' ? 'blue' : 'default'}>
                    {component.kind}
                  </Badge>
                  <button
                    className="icon-btn"
                    disabled={component.kind === 'exam'}
                    onClick={() =>
                      setComponents((current) => current.filter((item) => item.id !== component.id))
                    }
                    aria-label={`Remove ${component.name}`}
                    type="button"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              <button
                className="btn btn-sm"
                onClick={() =>
                  setComponents((current) => [
                    ...current,
                    {
                      id: newId('component'),
                      name: 'New component',
                      kind: 'ca',
                      max: 10,
                      order: current.length + 1,
                    },
                  ])
                }
                type="button"
              >
                <Plus size={13} /> Add continuous assessment component
              </button>
            </div>
            <p className="hint">
              Total maximum: CA{' '}
              {components.filter((c) => c.kind === 'ca').reduce((sum, c) => sum + c.max, 0)} + exam{' '}
              {examScaleMax} ={' '}
              {components.filter((c) => c.kind === 'ca').reduce((sum, c) => sum + c.max, 0) +
                examScaleMax}
              . Editing a scheme changes results for every subject that uses it.
            </p>
          </div>
        ) : null}
      </Modal>
      <Modal
        open={signOutConfirm}
        title="Sign out and clear this device?"
        description="The workspace cached in this browser is removed. Your Google Drive data file is not deleted."
        onClose={() => setSignOutConfirm(false)}
        footer={
          <>
            <button
              className="btn btn-ghost"
              onClick={() => setSignOutConfirm(false)}
              type="button"
            >
              Cancel
            </button>
            <button className="btn btn-danger" onClick={signOut} type="button">
              <LogOut size={14} /> Sign out
            </button>
          </>
        }
      >
        <p className="small muted">
          Download a backup first if you are not sure the latest changes reached Google Drive.
        </p>
        <div className="row">
          <Database size={16} />
          <span className="small">Local workspace and recovery copies will be cleared.</span>
        </div>
        <div className="row">
          <KeyRound size={16} />
          <span className="small">The in-memory Google access token is discarded.</span>
        </div>
      </Modal>
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Cloud, Database, KeyRound, LogOut, Plus, Save, Settings, Trash2 } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, Field, Modal } from '../components/ui';
import { useWorkspaceState, useWorkspaceStore } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastProvider';
import { updateScheme, updateSettings } from '../data/actions';
import { LocalRepository } from '../data/localRepository';
import { connectGoogle, disconnectGoogle } from '../data/google/auth';
import { GoogleSheetsRepository } from '../data/google/sheetsRepository';
import type { AssessmentComponent } from '../domain/types';
import { newId } from '../domain/ids';
import { schemeTotalMax } from '../domain/assessment';
import { formatDateTime } from '../lib/format';

export function SettingsPage() {
  const state = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const { workspace } = state;

  const [teacherName, setTeacherName] = useState(workspace.settings.teacherName);
  const [schoolName, setSchoolName] = useState(workspace.settings.schoolName);
  const [passThreshold, setPassThreshold] = useState(
    workspace.settings.passThreshold === null ? '' : String(workspace.settings.passThreshold),
  );
  const [weighting, setWeighting] = useState(workspace.settings.overallWeighting);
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
  const [busy, setBusy] = useState(false);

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

  const saveSettings = () => {
    const threshold = passThreshold.trim() === '' ? null : Number(passThreshold);
    if (threshold !== null && (!Number.isFinite(threshold) || threshold < 0 || threshold > 100)) {
      toast('The pass threshold must be between 0 and 100, or blank.', 'warning');
      return;
    }
    const numericWeights = Object.fromEntries(
      Object.entries(weights).map(([key, value]) => [key, Number(value)]),
    );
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

  const connectDrive = async () => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) {
      toast('Google client ID is not configured for this build.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const token = await connectGoogle(clientId, { forceConsent: true });
      const repo = new GoogleSheetsRepository(token);
      if (state.mode === 'google') await store.reauthenticate(repo, 'google');
      else await store.connect(repo, 'google');
      toast('Google Drive connected.', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not connect Google Drive.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    disconnectGoogle();
    await new LocalRepository().clearAll();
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

      <Card className="mt-4">
        <CardHead
          title="All sections"
          subtitle="Every page is reachable on small screens from here."
        />
        <div className="quick-grid">
          {[
            ['/classes', 'Classes'],
            ['/learners', 'Learners'],
            ['/marks', 'Marks Entry'],
            ['/results', 'Results'],
            ['/analytics', 'Analytics'],
            ['/archives', 'Archives'],
            ['/import', 'Import workbook'],
          ].map(([to, label]) => (
            <Link className="quick-action" to={to} key={to}>
              {label}
            </Link>
          ))}
        </div>
      </Card>

      <div className="grid grid-2 mt-4">
        <Card>
          <CardHead title="Teacher and school" subtitle="Used on exports and printed summaries." />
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
                        setWeights((current) => ({ ...current, [subject.id]: event.target.value }))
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
                    <Badge key={component.id} tone={component.kind === 'exam' ? 'blue' : 'default'}>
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

      <div className="grid grid-2 mt-4">
        <Card>
          <CardHead
            title="Storage connection"
            subtitle="Google Drive is the production store. This device is the offline cache."
            actions={
              <Badge tone={state.mode === 'google' ? 'success' : 'warning'}>
                {state.mode === 'google' ? 'Google Drive' : 'This device'}
              </Badge>
            }
          />
          <div className="stack-sm">
            <div className="row-between small">
              <span className="muted">Last successful save</span>
              <span>{formatDateTime(state.lastSavedAt)}</span>
            </div>
            <div className="row-between small">
              <span className="muted">Workspace revision</span>
              <span>{workspace.revision}</span>
            </div>
            <div className="row">
              <button className="btn" onClick={connectDrive} disabled={busy} type="button">
                <Cloud size={14} />{' '}
                {state.mode === 'google' ? 'Reconnect Google Drive' : 'Connect Google Drive'}
              </button>
              <button
                className="btn btn-danger"
                onClick={() => setSignOutConfirm(true)}
                type="button"
              >
                <LogOut size={14} /> Sign out and clear device cache
              </button>
            </div>
            {!import.meta.env.VITE_GOOGLE_CLIENT_ID ? (
              <p className="hint">
                Google OAuth client ID is not configured. Owner action required before deployment.
              </p>
            ) : null}
          </div>
        </Card>

        <Card>
          <CardHead title="Data controls" subtitle="What is stored on this device." />
          <div className="stack-sm small muted">
            <p>
              Access tokens are kept in memory only. Unsaved edits and a recovery copy are kept in
              this browser's IndexedDB until the save is confirmed or you clear them.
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
            </div>
            <p className="hint">
              Signing out clears the local workspace cache. The Google Drive data file is not
              deleted.
            </p>
          </div>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHead title="About MaSBA" subtitle="BloomCore Technologies" />
        <div className="row small muted">
          <span>Version 1.0.0</span>
          <span>·</span>
          <span>Schema {workspace.schemaVersion}</span>
          <span>·</span>
          <span>Standard BC-SEC-STD-001 v1.0</span>
          <span>·</span>
          <span>Runtime tier 1 (static hosting), elevated data-protection profile</span>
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

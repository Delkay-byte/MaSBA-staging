import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Pencil, Plus, Search, Upload, Users } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, EmptyState, Field, Modal } from '../components/ui';
import { AddLearnerModal } from '../components/AddLearnerModal';
import { RosterImportModal } from '../components/RosterImportModal';
import { useActiveContext } from '../app/selectors';
import { updateLearner, updateSettings } from '../data/actions';
import { computeOverallResults, computeSubjectResults } from '../domain/assessment';
import { subjectsForCurrentCurriculum } from '../domain/owop';
import type { Learner } from '../domain/types';
import { formatNumber, initials, positionLabel } from '../lib/format';
import { downloadTextFile, safeFilename, toCsv } from '../domain/csv';
import { useSync, useToast, useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import { createCollabGateway } from '../cloud/collabGateway';
import { resolveGeneratedAdmissionNumbers } from '../cloud/admissionReservation';
import {
  cleanAdmissionNumber,
  findAdmissionConflict,
  previewGeneratedAdmissionNumber,
  validateAdmissionNumberFormat,
  type AdmissionMode,
} from '../domain/admissionNumbers';

type SortMode = 'name-az' | 'name-za' | 'position' | 'roster';
type GenderFilter = 'all' | 'boy' | 'girl' | 'needs-correction';

export function LearnersPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const { collabState } = useSync();
  const googleAuthStatus = useGoogleAuthStatus();
  const context = useActiveContext();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | Learner['status']>('active');
  const [sort, setSort] = useState<SortMode>('name-az');
  const [genderFilter, setGenderFilter] = useState<GenderFilter>('all');
  const [adding, setAdding] = useState(false);
  const [uploadingRoster, setUploadingRoster] = useState(false);
  const [editing, setEditing] = useState<Learner | null>(null);
  const [viewing, setViewing] = useState<Learner | null>(null);
  const [editName, setEditName] = useState('');
  const [editStatus, setEditStatus] = useState<Learner['status']>('active');
  const [editGender, setEditGender] = useState<'boy' | 'girl' | 'unspecified'>('unspecified');
  const [editAdmissionMode, setEditAdmissionMode] = useState<AdmissionMode>('auto');
  const [editManualAdmission, setEditManualAdmission] = useState('');
  const [editSchoolName, setEditSchoolName] = useState('');
  const [editError, setEditError] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const overall = useMemo(
    () => (context.cls ? computeOverallResults(workspace, context.cls.id) : null),
    [workspace, context.cls],
  );
  const positionById = useMemo(() => {
    const map = new Map<
      string,
      {
        provisional: number | null;
        final: number | null;
        average: number | null;
        complete: boolean;
      }
    >();
    for (const result of overall?.results ?? []) {
      map.set(result.learnerId, {
        provisional: result.provisionalPosition,
        final: result.finalPosition,
        average: result.average,
        complete: result.complete,
      });
    }
    return map;
  }, [overall]);
  const signedIn = googleAuthStatus === 'signed-in' && collabState.status !== 'local-only';
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

  if (!context.cls) {
    return (
      <>
        <PageHeader title="Learners" subtitle="The master learner list for the active class." />
        <EmptyState
          icon={<Users size={22} />}
          title="No class selected"
          description="Create or select a class before adding learners."
          action={
            <Link className="btn btn-primary" to="/classes">
              Set up a class
            </Link>
          }
        />
      </>
    );
  }
  const classId = context.cls.id;
  const className = context.cls.name;
  const allLearners = workspace.learners.filter((l) => l.classId === classId);
  const rosterIndex = new Map(allLearners.map((learner, index) => [learner.id, index]));
  const filtered = allLearners
    .filter((learner) => (status === 'all' ? true : learner.status === status))
    .filter((learner) => {
      if (genderFilter === 'all') return true;
      if (genderFilter === 'needs-correction') {
        return !learner.gender || learner.gender === 'unspecified';
      }
      return learner.gender === genderFilter;
    })
    .filter((learner) => {
      const term = query.toLowerCase().trim();
      if (!term) return true;
      return (
        learner.fullName.toLowerCase().includes(term) ||
        (learner.admissionNumber ?? '').toLowerCase().includes(term)
      );
    })
    .sort((a, b) => {
      if (sort === 'name-az') return a.fullName.localeCompare(b.fullName);
      if (sort === 'name-za') return b.fullName.localeCompare(a.fullName);
      if (sort === 'roster') return (rosterIndex.get(a.id) ?? 0) - (rosterIndex.get(b.id) ?? 0);
      const pa = positionById.get(a.id)?.provisional ?? Number.MAX_SAFE_INTEGER;
      const pb = positionById.get(b.id)?.provisional ?? Number.MAX_SAFE_INTEGER;
      return pa - pb || a.fullName.localeCompare(b.fullName);
    });

  const openEdit = (learner: Learner) => {
    setEditing(learner);
    setEditName(learner.fullName);
    setEditStatus(learner.status);
    setEditGender(learner.gender ?? 'unspecified');
    setEditAdmissionMode('auto');
    setEditManualAdmission('');
    setEditSchoolName(workspace.settings.schoolName);
    setEditError('');
    setEditBusy(false);
  };

  const editEffectiveSchool = (editSchoolName || workspace.settings.schoolName || '').trim();
  const editProvisionalPreview = signedIn && !online;
  const editGeneratedPreview =
    editing && !editing.admissionNumber && editAdmissionMode === 'auto' && editEffectiveSchool
      ? previewGeneratedAdmissionNumber(workspace, editEffectiveSchool, {
          provisional: editProvisionalPreview,
        })
      : null;
  const editManualIssue = (() => {
    if (!editing || editing.admissionNumber || editAdmissionMode !== 'manual') return null;
    const trimmed = editManualAdmission.trim();
    if (!trimmed) return 'Enter an admission number.';
    const formatIssue = validateAdmissionNumberFormat(trimmed);
    if (formatIssue) return formatIssue;
    const conflict = findAdmissionConflict(workspace, trimmed, {
      excludeLearnerId: editing.id,
      masterId: editing.masterId || editing.id,
      classId: editing.classId,
    });
    if (conflict) {
      return `Admission number ${cleanAdmissionNumber(trimmed)} is already used by ${conflict.fullName}.`;
    }
    return null;
  })();

  const saveEdit = async () => {
    if (!editing) return;
    if (!editName.trim()) {
      toast('A learner needs a name.', 'warning');
      return;
    }
    setEditError('');
    let newAdmissionNumber: string | undefined;
    if (!editing.admissionNumber) {
      if (editAdmissionMode === 'manual') {
        if (editManualIssue) {
          setEditError(editManualIssue);
          return;
        }
        newAdmissionNumber = cleanAdmissionNumber(editManualAdmission);
      } else {
        if (!editEffectiveSchool) {
          setEditError(
            'Configure the school name before generating an admission number automatically.',
          );
          return;
        }
        const gateway = signedIn && online ? createCollabGateway() : null;
        if (gateway) {
          setEditBusy(true);
          try {
            const resolved = await resolveGeneratedAdmissionNumbers(
              workspace,
              editEffectiveSchool,
              1,
              {
                signedIn: true,
                online: true,
                reserve: (prefix, dateKey, count) =>
                  gateway.reserveAdmissionNumbers(prefix, dateKey, count),
              },
            );
            if (!resolved.ok) {
              setEditError(resolved.error);
              setEditBusy(false);
              return;
            }
            newAdmissionNumber = resolved.admissionNumbers[0]!;
          } catch (caught) {
            setEditError(
              caught instanceof Error ? caught.message : 'Could not generate the number.',
            );
            setEditBusy(false);
            return;
          }
        } else {
          if (!editGeneratedPreview?.ok) {
            setEditError(
              editGeneratedPreview?.error ??
                'Could not preview a unique admission number. Check the school name and try again.',
            );
            return;
          }
          newAdmissionNumber = editGeneratedPreview.admissionNumber;
          if (editGeneratedPreview.provisional) {
            toast(
              `Assigned provisional admission number ${newAdmissionNumber}. It stays stable after reconnect.`,
              'warning',
            );
          }
        }
      }
    }
    try {
      store.update((current) => {
        let next = current;
        if (
          newAdmissionNumber &&
          editEffectiveSchool &&
          next.settings.schoolName !== editEffectiveSchool
        ) {
          next = updateSettings(next, { schoolName: editEffectiveSchool });
        }
        return updateLearner(next, editing.id, {
          fullName: editName,
          status: editStatus,
          gender: editGender,
          ...(newAdmissionNumber ? { admissionNumber: newAdmissionNumber } : {}),
        });
      });
      await store.flush();
      toast(
        newAdmissionNumber
          ? `Learner updated with admission number ${newAdmissionNumber}.`
          : 'Learner updated.',
        'success',
      );
      setEditBusy(false);
      setEditing(null);
    } catch (caught) {
      setEditError(caught instanceof Error ? caught.message : 'Could not update the learner.');
      setEditBusy(false);
    }
  };

  const exportRoster = () => {
    const csv = toCsv(
      [
        'Learner ID',
        'Full name',
        'Admission number',
        'Gender',
        'Status',
        'Overall average',
        'Provisional position',
      ],
      allLearners.map((learner) => {
        const position = positionById.get(learner.id);
        return [
          learner.id,
          learner.fullName,
          learner.admissionNumber ?? '',
          learner.gender === 'boy' || learner.gender === 'girl'
            ? learner.gender
            : 'needs-correction',
          learner.status,
          position?.average ?? '',
          position?.provisional ?? '',
        ];
      }),
    );
    downloadTextFile(`${safeFilename(`MaSBA roster ${className}`)}.csv`, csv);
  };

  return (
    <>
      <PageHeader
        title="Learners"
        subtitle={`${allLearners.length} learner record(s) in ${className}. Names are not identity: each learner keeps a permanent ID.`}
        actions={
          <>
            <button className="btn" onClick={exportRoster} type="button">
              <Download size={15} /> Export roster
            </button>
            <button className="btn" onClick={() => setUploadingRoster(true)} type="button">
              <Upload size={15} /> Upload roster
              <span className="small muted">(optional)</span>
            </button>
            <button
              className="btn btn-primary"
              data-tour="learners-actions"
              onClick={() => setAdding(true)}
              type="button"
            >
              <Plus size={15} /> Add learner
            </button>
          </>
        }
      />
      <Card data-tour="learners-register">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div className="row" style={{ flex: 1 }}>
            <div style={{ position: 'relative', flex: 1, maxWidth: 340 }}>
              <Search
                size={15}
                style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-faint)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search learners or admission number"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search learners"
              />
            </div>
            <select
              className="select"
              style={{ width: 140 }}
              value={status}
              onChange={(event) => setStatus(event.target.value as typeof status)}
              aria-label="Filter by status"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="transferred">Transferred</option>
              <option value="all">All statuses</option>
            </select>
            <select
              className="select"
              style={{ width: 150 }}
              value={genderFilter}
              onChange={(event) => setGenderFilter(event.target.value as GenderFilter)}
              aria-label="Filter by gender"
            >
              <option value="all">All learners</option>
              <option value="boy">Boys</option>
              <option value="girl">Girls</option>
              <option value="needs-correction">Need gender</option>
            </select>
            <select
              className="select"
              style={{ width: 150 }}
              value={sort}
              onChange={(event) => setSort(event.target.value as SortMode)}
              aria-label="Sort learners"
            >
              <option value="name-az">Name A–Z</option>
              <option value="name-za">Name Z–A</option>
              <option value="position">Overall position</option>
              <option value="roster">Original roster order</option>
            </select>
          </div>
          <span className="muted small">{filtered.length} shown</span>
        </div>
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Users size={22} />}
            title="No learners match"
            description="No learner matches the current search, status or gender filter. Change the filter, or add a learner."
          />
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Learner</th>
                  <th>Admission no.</th>
                  <th>Status</th>
                  <th>Gender</th>
                  <th className="num">Average</th>
                  <th className="num">Overall position</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((learner) => {
                  const position = positionById.get(learner.id);
                  return (
                    <tr key={learner.id}>
                      <td>
                        <div className="row">
                          <span
                            className="kpi-icon"
                            style={{ width: 30, height: 30, borderRadius: 9, fontSize: 11 }}
                            aria-hidden="true"
                          >
                            {initials(learner.fullName)}
                          </span>
                          <span>
                            <div className="name">{learner.fullName}</div>
                            <div className="faint small mono">{learner.id}</div>
                          </span>
                        </div>
                      </td>
                      <td>
                        {learner.admissionNumber ? (
                          <span className="mono small">{learner.admissionNumber}</span>
                        ) : (
                          <Badge tone="warning">Missing</Badge>
                        )}
                      </td>
                      <td>
                        <Badge
                          tone={
                            learner.status === 'active'
                              ? 'success'
                              : learner.status === 'transferred'
                                ? 'warning'
                                : 'default'
                          }
                        >
                          {learner.status}
                        </Badge>
                      </td>
                      <td>
                        {learner.gender === 'boy' || learner.gender === 'girl' ? (
                          <Badge tone="default">{learner.gender === 'boy' ? 'Boy' : 'Girl'}</Badge>
                        ) : (
                          <Badge tone="warning">Needs correction</Badge>
                        )}
                      </td>
                      <td className="num">{formatNumber(position?.average)}</td>
                      <td className="num">
                        {position ? (
                          <span
                            title={
                              position.complete
                                ? 'Final position'
                                : 'Provisional until all subjects are complete'
                            }
                          >
                            {positionLabel(
                              position.final ?? position.provisional,
                              position.final !== null,
                            )}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            className="icon-btn"
                            onClick={() => setViewing(learner)}
                            aria-label={`View details for ${learner.fullName}`}
                            title="View details"
                            type="button"
                          >
                            <Search size={14} />
                          </button>
                          <button
                            className="icon-btn"
                            onClick={() => openEdit(learner)}
                            aria-label={`Edit ${learner.fullName}`}
                            title="Edit learner"
                            type="button"
                          >
                            <Pencil size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <AddLearnerModal
        open={adding}
        classId={classId}
        className={className}
        onClose={() => setAdding(false)}
      />
      <RosterImportModal
        open={uploadingRoster}
        classId={classId}
        className={className}
        onClose={() => setUploadingRoster(false)}
      />
      <Modal
        open={editing !== null}
        title="Edit learner"
        onClose={() => setEditing(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setEditing(null)} type="button">
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={() => void saveEdit()}
              disabled={editBusy}
              type="button"
            >
              {editBusy ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        <Field label="Full name">
          <input
            className="input"
            value={editName}
            onChange={(event) => setEditName(event.target.value)}
          />
        </Field>
        <Field
          label="Status"
          hint="Inactive and transferred learners stay in history but are not ranked."
        >
          <select
            className="select"
            value={editStatus}
            onChange={(event) => setEditStatus(event.target.value as Learner['status'])}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="transferred">Transferred</option>
          </select>
        </Field>
        <Field
          label="Gender"
          hint="Set Boy or Girl when it is missing. There is no third gender category. Never inferred from a name."
        >
          <select
            className="select"
            value={editGender}
            onChange={(event) =>
              setEditGender(event.target.value as 'boy' | 'girl' | 'unspecified')
            }
          >
            <option value="unspecified">Not recorded — needs correction</option>
            <option value="boy">Boy</option>
            <option value="girl">Girl</option>
          </select>
        </Field>
        {editing ? (
          editing.admissionNumber ? (
            <div className="card flat" style={{ padding: 12 }}>
              <strong className="small">Admission number</strong>
              <p className="mono" style={{ margin: '4px 0 0' }}>
                {editing.admissionNumber}
              </p>
              <p className="hint">
                Admission numbers stay stable after creation and are not regenerated on edit.
              </p>
            </div>
          ) : (
            <div
              className="card flat"
              style={{ padding: 12 }}
              data-testid="assign-admission-section"
            >
              <strong className="small">Admission number missing</strong>
              <p className="hint">
                Assign one now. Existing learner records and historical marks are preserved.
              </p>
              <div className="stack-sm" role="radiogroup" aria-label="Assign admission number">
                <label className="row" style={{ gap: 8 }}>
                  <input
                    type="radio"
                    name="edit-admission-mode"
                    checked={editAdmissionMode === 'auto'}
                    onChange={() => setEditAdmissionMode('auto')}
                  />
                  <span>Generate automatically (recommended)</span>
                </label>
                <label className="row" style={{ gap: 8 }}>
                  <input
                    type="radio"
                    name="edit-admission-mode"
                    checked={editAdmissionMode === 'manual'}
                    onChange={() => setEditAdmissionMode('manual')}
                  />
                  <span>Enter manually</span>
                </label>
              </div>
              {editAdmissionMode === 'auto' ? (
                <div className="stack-sm" style={{ marginTop: 10 }}>
                  {!workspace.settings.schoolName && !editSchoolName.trim() ? (
                    <div className="attention-callout" role="status">
                      <div>
                        <strong>School name needed for automatic numbers.</strong>
                        <input
                          className="input mt-2"
                          placeholder="For example Kings College School"
                          aria-label="School name for admission number"
                          value={editSchoolName}
                          onChange={(event) => setEditSchoolName(event.target.value)}
                        />
                      </div>
                    </div>
                  ) : null}
                  {editGeneratedPreview ? (
                    editGeneratedPreview.ok ? (
                      <p className="small" data-testid="edit-generated-admission-preview">
                        Generated number: <strong>{editGeneratedPreview.admissionNumber}</strong>
                      </p>
                    ) : (
                      <p className="error-text small">{editGeneratedPreview.error}</p>
                    )
                  ) : (
                    <p className="hint">Enter the school name to preview the generated number.</p>
                  )}
                </div>
              ) : (
                <div style={{ marginTop: 10 }}>
                  <Field
                    label="Admission number"
                    error={editManualAdmission ? (editManualIssue ?? undefined) : undefined}
                  >
                    <input
                      className={`input ${editManualAdmission && editManualIssue ? 'invalid' : ''}`}
                      value={editManualAdmission}
                      onChange={(event) => setEditManualAdmission(event.target.value)}
                    />
                  </Field>
                </div>
              )}
            </div>
          )
        ) : null}
        {editError ? (
          <p className="error-text" role="alert">
            {editError}
          </p>
        ) : null}
      </Modal>
      <Modal
        open={viewing !== null}
        title={viewing ? viewing.fullName : 'Learner'}
        description={viewing ? `${className} · ${viewing.id}` : undefined}
        onClose={() => setViewing(null)}
        wide
      >
        {viewing ? <LearnerDetails learner={viewing} /> : null}
      </Modal>
    </>
  );
}

function LearnerDetails({ learner }: { learner: Learner }) {
  const { workspace } = useWorkspaceState();
  const subjects = subjectsForCurrentCurriculum(workspace, learner.classId);
  const overall = computeOverallResults(workspace, learner.classId);
  const learnerOverall = overall.results.find((r) => r.learnerId === learner.id);
  return (
    <div className="stack">
      <div className="row-between">
        <Badge>{learner.status}</Badge>
        <span className="small muted">
          Admission number: {learner.admissionNumber ?? 'missing'} · Overall average{' '}
          {formatNumber(learnerOverall?.average)} ·{' '}
          {positionLabel(
            learnerOverall?.finalPosition ?? learnerOverall?.provisionalPosition ?? null,
            learnerOverall?.finalPosition !== null && learnerOverall?.finalPosition !== undefined,
          )}
        </span>
      </div>
      <div className="table-wrap" tabIndex={0}>
        <table className="table">
          <thead>
            <tr>
              <th>Subject</th>
              <th className="num">CA</th>
              <th className="num">Exam</th>
              <th className="num">Total</th>
              <th className="num">Position</th>
            </tr>
          </thead>
          <tbody>
            {subjects.map((subject) => {
              const result = computeSubjectResults(workspace, subject.id).find(
                (r) => r.learnerId === learner.id,
              );
              return (
                <tr key={subject.id}>
                  <td className="name">{subject.name}</td>
                  <td className="num">{formatNumber(result?.caTotal)}</td>
                  <td className="num">{formatNumber(result?.examScaled)}</td>
                  <td className="num">{formatNumber(result?.total)}</td>
                  <td className="num">
                    {result?.complete ? (
                      positionLabel(result.finalPosition, true)
                    ) : (
                      <span className="muted">
                        {positionLabel(result?.provisionalPosition ?? null, false)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {learnerOverall && !learnerOverall.complete ? (
        <p className="hint">
          {learnerOverall.missingSubjectIds.length} subject result(s) incomplete. Overall position
          is provisional.
        </p>
      ) : null}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  Copy,
  FileSpreadsheet,
  GraduationCap,
  Plus,
  School,
  UserPlus,
  Users,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Field, Modal } from '../components/ui';
import { ClassSetupWizard } from '../components/ClassSetupWizard';
import { AddSubjectModal } from '../components/AddSubjectModal';
import { InviteTeachersModal } from '../components/InviteTeachersModal';
import {
  createAcademicYear,
  createClass,
  createTerm,
  reuseClassStructure,
  updateSubject,
} from '../data/actions';
import { formatDate } from '../lib/format';
import { useSharedClasses, useWorkspaceState, useWorkspaceStore, useSync } from '../app/hooks';
import { useToast } from '../app/hooks';
import { useActiveContext } from '../app/selectors';
import { subjectsForCurrentCurriculum } from '../domain/owop';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';
import type { ClassMember, ClassProgress, SharedClass } from '../cloud/collabGateway';
type ModalKind = 'year' | 'term' | 'class' | 'reuse' | null;
export function ClassesPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const { collab, collabState, engine } = useSync();
  const googleAuthStatus = useGoogleAuthStatus();
  const context = useActiveContext();
  const sharedClassesCtx = useSharedClasses();
  const sharedClasses: SharedClass[] = sharedClassesCtx.classes;
  const sharedRoles: Record<string, string> = Object.fromEntries(
    sharedClasses.map((row) => [row.clientId, row.role]),
  );
  const rolesLoaded =
    collabState.status === 'local-only' ||
    (!sharedClassesCtx.loading && sharedClassesCtx.status !== 'loading');
  const [cloudMembers, setCloudMembers] = useState<ClassMember[]>([]);
  const [cloudProgress, setCloudProgress] = useState<ClassProgress | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [assignChoice, setAssignChoice] = useState<Record<string, string>>({});
  const [newSubjectSchemeId, setNewSubjectSchemeId] = useState('');
  const [modal, setModal] = useState<ModalKind>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [addSubjectClassId, setAddSubjectClassId] = useState<string | null>(null);
  const [inviteClassId, setInviteClassId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [level, setLevel] = useState('');
  const [yearId, setYearId] = useState('');
  const [termId, setTermId] = useState('');
  const [reuseClassId, setReuseClassId] = useState('');
  const [subjectClassId, setSubjectClassId] = useState<string | null>(null);
  const [subjectDrafts, setSubjectDrafts] = useState<
    Record<string, { assignedToMe: boolean; includeInOverall: boolean; teacherLabel: string }>
  >({});
  const [newSubjectName, setNewSubjectName] = useState('');
  // Device-only records belong to this teacher. In cloud mode a class that is
  // shared with someone else is administered only by its Class Teacher. A class
  // with no membership row is local-only and stays with this teacher. The
  // backend enforces the same rule.
  const canAdminister = (classId: string | null | undefined) => {
    if (!classId) return false;
    if (collabState.status === 'local-only') return true;
    if (!rolesLoaded) return false;
    const role = sharedRoles[classId];
    return role === undefined || role === 'class_teacher';
  };
  const sharedClassFor = (classId: string | null | undefined) =>
    classId ? (sharedClasses.find((row) => row.clientId === classId) ?? null) : null;
  const subjectClassShared = sharedClassFor(subjectClassId);
  const refreshCloudClass = async (shared: SharedClass | null) => {
    if (!shared || googleAuthStatus !== 'signed-in') {
      setCloudMembers([]);
      setCloudProgress(null);
      return;
    }
    setCloudLoading(true);
    try {
      const [members, classProgress] = await Promise.all([
        collab.members(shared.classId),
        collab.progress(shared.classId),
      ]);
      setCloudMembers(members);
      setCloudProgress(classProgress);
    } catch {
      setCloudMembers([]);
      setCloudProgress(null);
    } finally {
      setCloudLoading(false);
    }
  };
  useEffect(() => {
    void refreshCloudClass(subjectClassShared);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectClassId, sharedClasses, googleAuthStatus, collab]);
  const refreshWorkspaceFromCloud = async () => {
    try {
      await engine.pullNow({ force: true, preserveLocalOnly: true });
    } catch {
      // Offline: the local copy remains the working copy.
    }
  };
  const assignVerifiedTeacher = async (subjectClientId: string, memberId: string) => {
    const shared = subjectClassShared;
    const cloudSubject = cloudProgress?.subjects.find((row) => row.clientId === subjectClientId);
    if (!shared || !cloudSubject || !memberId) return;
    setCloudBusy(true);
    try {
      await collab.assignTeacher(cloudSubject.subjectId, memberId, true, false);
      toast('Subject assigned to the verified class member.', 'success');
      await refreshCloudClass(shared);
      await refreshWorkspaceFromCloud();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not assign the teacher.', 'error');
    } finally {
      setCloudBusy(false);
    }
  };
  const removeVerifiedTeacher = async (subjectClientId: string, userId: string) => {
    const shared = subjectClassShared;
    const cloudSubject = cloudProgress?.subjects.find((row) => row.clientId === subjectClientId);
    if (!shared || !cloudSubject) return;
    setCloudBusy(true);
    try {
      await collab.assignTeacher(cloudSubject.subjectId, userId, false, false);
      toast('Subject assignment removed. The teacher can still view the class.', 'success');
      await refreshCloudClass(shared);
      await refreshWorkspaceFromCloud();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not remove the assignment.', 'error');
    } finally {
      setCloudBusy(false);
    }
  };
  const subjectClass = workspace.classes.find((cls) => cls.id === subjectClassId) ?? null;
  const subjectClassSubjects = subjectClass
    ? subjectsForCurrentCurriculum(workspace, subjectClass.id)
    : [];
  const subjectTerm = workspace.terms.find((term) => term.id === subjectClass?.termId);
  const subjectYear = workspace.academicYears.find(
    (year) => year.id === subjectTerm?.academicYearId,
  );
  const chosenScheme = workspace.schemes.find((scheme) => scheme.id === newSubjectSchemeId);
  const openSubjects = (classId: string) => {
    const subjects = workspace.subjects.filter((subject) => subject.classId === classId);
    setSubjectDrafts(
      Object.fromEntries(
        subjects.map((subject) => [
          subject.id,
          {
            assignedToMe: subject.assignedToMe !== false,
            includeInOverall: subject.includeInOverall,
            teacherLabel: subject.teacherLabel ?? '',
          },
        ]),
      ),
    );
    setNewSubjectName('');
    setNewSubjectSchemeId('');
    setSubjectClassId(classId);
  };
  const draftFor = (subjectId: string) => {
    const subject = workspace.subjects.find((item) => item.id === subjectId);
    return (
      subjectDrafts[subjectId] ?? {
        assignedToMe: subject?.assignedToMe !== false,
        includeInOverall: subject?.includeInOverall ?? true,
        teacherLabel: subject?.teacherLabel ?? '',
      }
    );
  };
  const saveSubjects = () => {
    if (!subjectClassId) return;
    if (!canAdminister(subjectClassId)) {
      toast('Only the Class Teacher can change subjects.', 'warning');
      return;
    }
    try {
      store.update((current) => {
        let next = current;
        for (const [subjectId, draft] of Object.entries(subjectDrafts)) {
          const subject = next.subjects.find((item) => item.id === subjectId);
          if (!subject) continue;
          const isShared = Boolean(sharedClassFor(subjectClassId));
          const assignedToMe = isShared ? subject.assignedToMe !== false : draft.assignedToMe;
          const changed =
            (subject.assignedToMe !== false) !== assignedToMe ||
            subject.includeInOverall !== draft.includeInOverall ||
            (subject.teacherLabel ?? '') !== draft.teacherLabel.trim();
          if (changed) {
            next = updateSubject(next, subjectId, { ...draft, assignedToMe });
          }
        }
        return next;
      });
      toast('Subject settings saved.', 'success');
      setSubjectClassId(null);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not save subject settings.', 'error');
    }
  };
  const open = (kind: ModalKind) => {
    setName('');
    setLevel('');
    setYearId(workspace.academicYears[0]?.id ?? '');
    setTermId(workspace.terms[0]?.id ?? '');
    setModal(kind);
  };
  const submit = () => {
    if (!name.trim()) {
      toast('Enter a name first.', 'warning');
      return;
    }
    try {
      if (modal === 'year') {
        store.update((current) => createAcademicYear(current, name.trim()));
      } else if (modal === 'term') {
        if (!yearId) throw new Error('Choose an academic year.');
        store.update((current) => createTerm(current, yearId, name.trim()));
      } else if (modal === 'class') {
        if (!termId) throw new Error('Choose a term.');
        store.update((current) =>
          createClass(current, termId, name.trim(), level.trim() || name.trim()),
        );
      } else if (modal === 'reuse') {
        if (!reuseClassId) throw new Error('Choose a class to reuse.');
        store.update((current) =>
          reuseClassStructure(current, reuseClassId, { termName: name.trim() }),
        );
      }
      toast('Saved.', 'success');
      setModal(null);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not save.', 'error');
    }
  };
  const setActive = (classId: string) => {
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
    toast('Active class changed.', 'success');
  };
  return (
    <>
      <PageHeader
        title="Classes"
        subtitle="Academic years, terms and classes. Previous terms stay intact when you start a new one."
        actions={
          <>
            <Link className="btn" to="/import">
              <FileSpreadsheet size={15} /> Import marks workbook
            </Link>
            {workspace.classes.length > 0 &&
            canAdminister(context.cls?.id ?? workspace.classes[0]?.id) ? (
              <button
                className="btn"
                data-tour="classes-add-subject"
                onClick={() => {
                  const targetId = context.cls?.id ?? workspace.classes[0]?.id;
                  if (targetId) setAddSubjectClassId(targetId);
                }}
                type="button"
              >
                <BookOpen size={15} /> Add subject
              </button>
            ) : null}
            <button className="btn" onClick={() => open('year')} type="button">
              <Plus size={15} /> New academic year
            </button>
            <button
              className="btn btn-primary"
              data-tour="classes-actions"
              onClick={() => setWizardOpen(true)}
              type="button"
            >
              <Plus size={15} /> Create class
            </button>
          </>
        }
      />
      {workspace.academicYears.length === 0 ? (
        <EmptyState
          icon={<School size={22} />}
          title="No academic year yet"
          description="Create an academic year, term and class together in one guided step. Marks workbooks never create classes; create each class manually first."
          action={
            <div className="row">
              <button className="btn btn-primary" onClick={() => setWizardOpen(true)} type="button">
                <Plus size={15} /> Create class
              </button>
              <button className="btn" onClick={() => open('year')} type="button">
                New academic year only
              </button>
            </div>
          }
        />
      ) : (
        <div className="stack">
          {workspace.academicYears.map((year) => {
            const terms = workspace.terms.filter((t) => t.academicYearId === year.id);
            return (
              <Card key={year.id}>
                <CardHead
                  title={
                    <span className="row">
                      <CalendarDays size={16} /> {year.name}
                      {workspace.settings.activeAcademicYearId === year.id ? (
                        <Badge tone="blue">Active</Badge>
                      ) : null}
                    </span>
                  }
                  subtitle={`Created ${formatDate(year.createdAt)} · ${terms.length} term(s)`}
                  actions={
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        setYearId(year.id);
                        setName('');
                        setModal('term');
                      }}
                      type="button"
                    >
                      <Plus size={13} /> Add term
                    </button>
                  }
                />
                {terms.length === 0 ? (
                  <p className="muted small">No terms in this year yet.</p>
                ) : (
                  <div className="grid grid-2">
                    {terms.map((term) => {
                      const classes = workspace.classes.filter((c) => c.termId === term.id);
                      return (
                        <div key={term.id} className="card flat">
                          <div className="row-between">
                            <strong style={{ fontSize: 13.5 }}>{term.name}</strong>
                            <button
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                setTermId(term.id);
                                setName('');
                                setLevel('');
                                setModal('class');
                              }}
                              type="button"
                            >
                              <Plus size={13} /> Class
                            </button>
                          </div>
                          <div className="stack-sm mt-2">
                            {classes.length === 0 ? (
                              <p className="muted small">No classes in this term.</p>
                            ) : (
                              classes.map((cls) => {
                                const learnerCount = workspace.learners.filter(
                                  (l) => l.classId === cls.id && l.status === 'active',
                                ).length;
                                const currentSubjects = subjectsForCurrentCurriculum(
                                  workspace,
                                  cls.id,
                                );
                                const subjectCount = currentSubjects.length;
                                const mySubjectCount = currentSubjects.filter(
                                  (s) => s.assignedToMe !== false,
                                ).length;
                                return (
                                  <div
                                    key={cls.id}
                                    className={`action-item ${workspace.settings.activeClassId === cls.id ? 'active' : ''}`}
                                  >
                                    <span className="action-icon">
                                      <GraduationCap size={14} />
                                    </span>
                                    <span style={{ flex: 1 }}>
                                      <div className="action-title">
                                        {cls.name}{' '}
                                        {workspace.settings.activeClassId === cls.id ? (
                                          <Badge tone="success">Active</Badge>
                                        ) : null}
                                      </div>
                                      <div className="action-sub">
                                        <Users size={11} /> {learnerCount} learners · {subjectCount}{' '}
                                        subjects · {mySubjectCount} yours
                                      </div>
                                    </span>
                                    <span className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                                      {workspace.settings.activeClassId !== cls.id ? (
                                        <button
                                          className="btn btn-sm"
                                          onClick={() => setActive(cls.id)}
                                          type="button"
                                        >
                                          Use
                                        </button>
                                      ) : null}
                                      {canAdminister(cls.id) ? (
                                        <>
                                          <button
                                            className="btn btn-sm"
                                            title="Add a subject to this class"
                                            aria-label={`Add subject to ${cls.name}`}
                                            onClick={() => setAddSubjectClassId(cls.id)}
                                            type="button"
                                          >
                                            <Plus size={12} /> Add subject
                                          </button>
                                          <button
                                            className="btn btn-sm"
                                            title="Invite teachers to this class"
                                            aria-label={`Invite teachers to ${cls.name}`}
                                            onClick={() => setInviteClassId(cls.id)}
                                            type="button"
                                          >
                                            <UserPlus size={12} /> Invite
                                          </button>
                                          <button
                                            className="icon-btn"
                                            title="Manage subjects and teacher access"
                                            aria-label={`Manage subjects for ${cls.name}`}
                                            onClick={() => openSubjects(cls.id)}
                                            type="button"
                                          >
                                            <BookOpen size={14} />
                                          </button>
                                        </>
                                      ) : null}
                                      <button
                                        className="icon-btn"
                                        title="Reuse roster in a new term"
                                        aria-label={`Reuse roster from ${cls.name}`}
                                        onClick={() => {
                                          setReuseClassId(cls.id);
                                          setName('');
                                          setModal('reuse');
                                        }}
                                        type="button"
                                      >
                                        <Copy size={14} />
                                      </button>
                                    </span>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
      <Modal
        open={modal !== null}
        title={
          modal === 'year'
            ? 'New academic year'
            : modal === 'term'
              ? 'New term'
              : modal === 'class'
                ? 'New class'
                : 'Reuse roster in a new term'
        }
        onClose={() => setModal(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setModal(null)} type="button">
              Cancel
            </button>
            <button className="btn btn-primary" onClick={submit} type="button">
              Save
            </button>
          </>
        }
      >
        {modal === 'term' ? (
          <Field label="Academic year">
            <select className="select" value={yearId} onChange={(e) => setYearId(e.target.value)}>
              {workspace.academicYears.map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        {modal === 'class' ? (
          <>
            <Field label="Term">
              <select className="select" value={termId} onChange={(e) => setTermId(e.target.value)}>
                {workspace.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Level or stream" hint="For example Basic One">
              <input className="input" value={level} onChange={(e) => setLevel(e.target.value)} />
            </Field>
          </>
        ) : null}
        {modal === 'reuse' ? (
          <>
            <Field label="Copy roster and subjects from">
              <select
                className="select"
                value={reuseClassId}
                onChange={(e) => setReuseClassId(e.target.value)}
              >
                {workspace.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <p className="hint">
              Learners and subjects are copied. Marks are not. The previous term stays unchanged.
            </p>
          </>
        ) : null}
        <Field
          label={
            modal === 'year'
              ? 'Year name'
              : modal === 'term'
                ? 'Term name'
                : modal === 'class'
                  ? 'Class name'
                  : 'New term name'
          }
          hint={
            modal === 'year'
              ? 'For example 2026/2027'
              : modal === 'term'
                ? 'For example First Term'
                : undefined
          }
        >
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
            }}
            autoFocus
          />
        </Field>
      </Modal>
      <Modal
        open={subjectClass !== null}
        title={`Subjects for ${subjectClass?.name ?? 'class'}`}
        description="Choose the subjects you handle. You do not need to enter marks for subjects you do not teach."
        onClose={() => setSubjectClassId(null)}
        wide
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setSubjectClassId(null)} type="button">
              Cancel
            </button>
            <button className="btn btn-primary" onClick={saveSubjects} type="button">
              Save changes
            </button>
          </>
        }
      >
        <div className="stack" data-tour="classes-subjects">
          {subjectClassShared ? (
            <p className="hint" data-testid="verified-access-note">
              {subjectClassShared.role === 'class_teacher'
                ? 'Teacher access for this shared class is granted only by assigning an active, verified class member below. A name typed in the display field is a label only and never gives access.'
                : 'Only the Class Teacher can assign teachers for this shared class. You can view the subject list but cannot change access.'}
            </p>
          ) : null}
          {subjectClassSubjects.length === 0 ? (
            <p className="muted small">
              No subjects yet. Add the subject you teach below. Overall class positions need at
              least two required subjects with complete results.
            </p>
          ) : (
            subjectClassSubjects.map((subject) => {
              const draft = draftFor(subject.id);
              return (
                <div className="subject-row card flat" key={subject.id}>
                  <div className="row-between">
                    <strong style={{ fontSize: 13.5 }}>{subject.name}</strong>
                    <span className="row">
                      {subjectClassShared ? (
                        <span className="small muted">
                          {subject.assignedToMe !== false
                            ? 'Assigned to you (verified)'
                            : 'Not assigned to you'}
                        </span>
                      ) : (
                        <label className="row small">
                          <input
                            className="checkbox"
                            type="checkbox"
                            checked={draft.assignedToMe}
                            onChange={(event) =>
                              setSubjectDrafts((current) => ({
                                ...current,
                                [subject.id]: { ...draft, assignedToMe: event.target.checked },
                              }))
                            }
                          />
                          I teach this
                        </label>
                      )}
                      <label className="row small">
                        <input
                          className="checkbox"
                          type="checkbox"
                          checked={draft.includeInOverall}
                          onChange={(event) =>
                            setSubjectDrafts((current) => ({
                              ...current,
                              [subject.id]: { ...draft, includeInOverall: event.target.checked },
                            }))
                          }
                        />
                        Counts towards overall
                      </label>
                    </span>
                  </div>
                  {subjectClassShared ? (
                    <VerifiedAssignmentRow
                      subjectName={subject.name}
                      subjectClientId={subject.id}
                      sharedRole={subjectClassShared.role}
                      cloudSubject={cloudProgress?.subjects.find(
                        (row) => row.clientId === subject.id,
                      )}
                      members={cloudMembers}
                      loading={cloudLoading}
                      busy={cloudBusy}
                      choice={assignChoice[subject.id] ?? ''}
                      onChoice={(value) =>
                        setAssignChoice((current) => ({ ...current, [subject.id]: value }))
                      }
                      onAssign={(memberId) => void assignVerifiedTeacher(subject.id, memberId)}
                      onRemove={(userId) => void removeVerifiedTeacher(subject.id, userId)}
                    />
                  ) : null}
                  <label className="small muted" style={{ display: 'block', marginTop: 8 }}>
                    Teacher name (display only — does not grant access)
                  </label>
                  <input
                    className="input mt-1"
                    placeholder="Optional label, for example the teacher's written name"
                    aria-label={`Teacher name label for ${subject.name} (display only)`}
                    value={draft.teacherLabel}
                    onChange={(event) =>
                      setSubjectDrafts((current) => ({
                        ...current,
                        [subject.id]: { ...draft, teacherLabel: event.target.value },
                      }))
                    }
                  />
                  {subjectClassShared &&
                  draft.teacherLabel.trim() &&
                  !cloudProgress?.subjects
                    .find((row) => row.clientId === subject.id)
                    ?.teachers.some((teacher) => teacher.canEnterMarks) ? (
                    <p className="hint" data-testid="legacy-teacher-label-warning">
                      “{draft.teacherLabel.trim()}” is only a written label. It is not matched to
                      any MaSBA account and gives no access. Choose a verified class member above to
                      grant access.
                    </p>
                  ) : null}
                </div>
              );
            })
          )}
          <div className="card flat" style={{ padding: 12 }} data-tour="classes-add-subject-form">
            <strong className="small">Add another subject</strong>
            <p className="muted small mt-2">
              Class: {subjectClass?.name ?? '—'} · Academic year: {subjectYear?.name ?? 'not set'} ·
              Term: {subjectTerm?.name ?? 'not set'}
            </p>
            <Field
              label="Assessment scheme"
              hint="Choose a valid existing scheme, or leave the default selected to copy it. You must configure components and weights; MaSBA never invents a grading scheme."
            >
              <select
                className="select"
                value={newSubjectSchemeId}
                onChange={(event) => setNewSubjectSchemeId(event.target.value)}
                aria-label="Assessment scheme for new subject"
              >
                <option value="">Copy the default scheme</option>
                {workspace.schemes.map((scheme) => (
                  <option key={scheme.id} value={scheme.id}>
                    {scheme.name} · {scheme.components.length} components
                  </option>
                ))}
              </select>
            </Field>
            <p className="hint mt-2">
              Review: {newSubjectName.trim() || 'new subject'} will be added to{' '}
              {subjectClass?.name ?? 'this class'} ({subjectTerm?.name ?? 'term not set'}) using{' '}
              {chosenScheme ? chosenScheme.name : 'the copied default scheme'}. Every existing
              learner gets blank marks, never zero. Existing subjects, marks, schemes and results
              are not changed. Overall results stay incomplete if any required subject has missing
              marks.
            </p>
          </div>
          <div className="row">
            <button
              className="btn btn-primary"
              onClick={() => {
                const targetId = subjectClassId;
                setSubjectClassId(null);
                if (targetId) setAddSubjectClassId(targetId);
              }}
              type="button"
            >
              <Plus size={14} /> Add subject with scheme and teacher
            </button>
          </div>
          <p className="hint">
            Overall positions stay unavailable or provisional until every required subject has
            complete results. A single subject never produces an overall class position. Combining
            results from other teachers requires an explicit sharing design; this workspace does not
            share or edit records with them.
          </p>
        </div>
      </Modal>
      <ClassSetupWizard open={wizardOpen} onClose={() => setWizardOpen(false)} />
      <AddSubjectModal
        open={addSubjectClassId !== null}
        classId={addSubjectClassId}
        className={
          workspace.classes.find((cls) => cls.id === addSubjectClassId)?.name ?? 'this class'
        }
        onClose={() => setAddSubjectClassId(null)}
        onCreated={() => {
          setAddSubjectClassId(null);
          if (subjectClassId && subjectClassId === addSubjectClassId) openSubjects(subjectClassId);
        }}
      />
      <InviteTeachersModal
        open={inviteClassId !== null}
        classId={inviteClassId}
        className={workspace.classes.find((cls) => cls.id === inviteClassId)?.name ?? 'this class'}
        onClose={() => setInviteClassId(null)}
      />
    </>
  );
}

function VerifiedAssignmentRow({
  subjectName,
  subjectClientId,
  sharedRole,
  cloudSubject,
  members,
  loading,
  busy,
  choice,
  onChoice,
  onAssign,
  onRemove,
}: {
  subjectName: string;
  subjectClientId: string;
  sharedRole: 'class_teacher' | 'subject_teacher' | 'viewer';
  cloudSubject: ClassProgress['subjects'][number] | undefined;
  members: ClassMember[];
  loading: boolean;
  busy: boolean;
  choice: string;
  onChoice: (value: string) => void;
  onAssign: (memberId: string) => void;
  onRemove: (userId: string) => void;
}) {
  if (loading) {
    return (
      <p className="hint" role="status">
        Loading verified teacher assignments for {subjectName}…
      </p>
    );
  }
  const assigned = (cloudSubject?.teachers ?? []).filter((teacher) => teacher.canEnterMarks);
  if (sharedRole !== 'class_teacher') {
    return (
      <p className="hint" data-testid={`verified-assignment-${subjectClientId}`}>
        Verified teachers:{' '}
        {assigned.length ? assigned.map((row) => row.name).join(', ') : 'none yet'}.
      </p>
    );
  }
  const candidates = members.filter(
    (member) => member.status === 'active' && member.role === 'subject_teacher',
  );
  return (
    <div className="stack-sm" data-testid={`verified-assignment-${subjectClientId}`}>
      <div className="row-between small">
        <span>
          Verified teachers:{' '}
          {assigned.length ? (
            assigned.map((teacher) => (
              <span key={teacher.userId} className="row" style={{ display: 'inline-flex', gap: 4 }}>
                <strong>{teacher.name}</strong>
                <button
                  className="btn btn-sm"
                  type="button"
                  disabled={busy}
                  onClick={() => onRemove(teacher.userId)}
                  aria-label={`Remove ${teacher.name} from ${subjectName}`}
                >
                  Remove
                </button>
              </span>
            ))
          ) : (
            <span className="muted">none yet</span>
          )}
        </span>
      </div>
      {candidates.length > 0 ? (
        <div className="row">
          <select
            className="select"
            style={{ maxWidth: 240 }}
            aria-label={`Verified teacher for ${subjectName}`}
            value={choice}
            onChange={(event) => onChoice(event.target.value)}
          >
            <option value="">Choose verified member</option>
            {candidates.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.name} ({member.email})
              </option>
            ))}
          </select>
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy || !choice}
            onClick={() => onAssign(choice)}
          >
            Assign verified teacher
          </button>
        </div>
      ) : (
        <p className="hint">
          Invite a teacher and wait until they accept. Only active, verified members appear here.
        </p>
      )}
    </div>
  );
}

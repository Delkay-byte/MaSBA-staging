import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Circle,
  FileSpreadsheet,
  GraduationCap,
  Plus,
  UserPlus,
  Users,
} from 'lucide-react';
import { Badge, Field, Modal } from './ui';
import { AddLearnerModal } from './AddLearnerModal';
import { AddSubjectModal } from './AddSubjectModal';
import { InviteTeachersModal } from './InviteTeachersModal';
import { RosterImportModal } from './RosterImportModal';
import { createClassSetup, updateSettings } from '../data/actions';
import { useSharedClasses, useToast, useWorkspaceState, useWorkspaceStore } from '../app/hooks';

export interface ClassSetupWizardProps {
  open: boolean;
  onClose: () => void;
  onClassCreated?: (classId: string) => void;
}

type Step = 'class' | 'setup';

/**
 * Single class-creation popup followed by a guided setup view. Manual actions
 * are primary; workbook uploads are optional alternatives.
 */
export function ClassSetupWizard({ open, onClose, onClassCreated }: ClassSetupWizardProps) {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const navigate = useNavigate();
  const sharedClasses = useSharedClasses();
  const [step, setStep] = useState<Step>('class');
  const [classId, setClassId] = useState<string | null>(null);
  const [yearChoice, setYearChoice] = useState('__new__');
  const [newYearName, setNewYearName] = useState('');
  const [termChoice, setTermChoice] = useState('__new__');
  const [newTermName, setNewTermName] = useState('');
  const [className, setClassName] = useState('');
  const [classLevel, setClassLevel] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [error, setError] = useState('');
  const [invitedCount, setInvitedCount] = useState(0);
  const [showAddLearner, setShowAddLearner] = useState(false);
  const [showAddSubject, setShowAddSubject] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showRoster, setShowRoster] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep('class');
    setClassId(null);
    setError('');
    setNewYearName('');
    setNewTermName('');
    setClassName('');
    setClassLevel('');
    setSchoolName(workspace.settings.schoolName);
    setInvitedCount(0);
    setShowAddLearner(false);
    setShowAddSubject(false);
    setShowInvite(false);
    setShowRoster(false);
    const initialYear =
      workspace.academicYears.find((year) => year.id === workspace.settings.activeAcademicYearId) ??
      workspace.academicYears[0];
    if (initialYear) {
      setYearChoice(initialYear.id);
      const initialTerm =
        workspace.terms.find(
          (term) =>
            term.id === workspace.settings.activeTermId && term.academicYearId === initialYear.id,
        ) ?? workspace.terms.find((term) => term.academicYearId === initialYear.id);
      setTermChoice(initialTerm?.id ?? '__new__');
    } else {
      setYearChoice('__new__');
      setTermChoice('__new__');
    }
    // Reset only when the wizard opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const termsForYear = useMemo(
    () =>
      yearChoice === '__new__'
        ? []
        : workspace.terms.filter((term) => term.academicYearId === yearChoice),
    [workspace.terms, yearChoice],
  );

  const createdClass = classId
    ? (workspace.classes.find((cls) => cls.id === classId) ?? null)
    : null;
  const learners = createdClass
    ? workspace.learners.filter(
        (learner) => learner.classId === createdClass.id && learner.status === 'active',
      )
    : [];
  const subjects = createdClass
    ? workspace.subjects.filter((subject) => subject.classId === createdClass.id)
    : [];
  const sharedClass = createdClass
    ? (sharedClasses.classes.find((row) => row.clientId === createdClass.id) ?? null)
    : null;

  const handleYearChange = (value: string) => {
    setYearChoice(value);
    if (value === '__new__') {
      setTermChoice('__new__');
      return;
    }
    const firstTerm = workspace.terms.find((term) => term.academicYearId === value);
    setTermChoice(firstTerm?.id ?? '__new__');
  };

  const submitClass = () => {
    setError('');
    if (!className.trim()) {
      setError('Enter a class name.');
      return;
    }
    if (yearChoice === '__new__' && !newYearName.trim()) {
      setError('Enter the new academic year name.');
      return;
    }
    if (termChoice === '__new__' && !newTermName.trim()) {
      setError('Enter the new term name.');
      return;
    }
    let createdId = '';
    try {
      store.update((current) => {
        let next = current;
        const trimmedSchool = schoolName.trim();
        if (trimmedSchool && trimmedSchool !== next.settings.schoolName) {
          next = updateSettings(next, { schoolName: trimmedSchool });
        }
        next = createClassSetup(next, {
          academicYearId: yearChoice === '__new__' ? undefined : yearChoice,
          newAcademicYearName: yearChoice === '__new__' ? newYearName : undefined,
          termId: termChoice === '__new__' ? undefined : termChoice,
          newTermName: termChoice === '__new__' ? newTermName : undefined,
          className,
          level: classLevel || className,
        });
        createdId = next.settings.activeClassId ?? '';
        return next;
      });
      setClassId(createdId);
      setStep('setup');
      toast('Class created. You are its first Class Teacher.', 'success');
      if (createdId) onClassCreated?.(createdId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create the class.');
    }
  };

  const progressItems = [
    { label: 'Class created', done: Boolean(createdClass) },
    { label: 'Learners added', done: learners.length > 0 },
    { label: 'Subjects configured', done: subjects.length > 0 },
    {
      label: 'Teachers invited or assigned',
      done: invitedCount > 0 || (sharedClass !== null && sharedClasses.invitations.length === 0),
      optional: invitedCount === 0 && !sharedClass,
    },
  ];
  const completedCount = progressItems.filter((item) => item.done).length;

  const finish = () => {
    onClose();
  };

  const openClassPage = () => {
    onClose();
    navigate('/classes');
  };

  return (
    <>
      <Modal
        open={open}
        title={step === 'class' ? 'Create class' : `Set up ${createdClass?.name ?? 'your class'}`}
        description={
          step === 'class'
            ? 'Enter the academic year, term, class name and level in one place.'
            : 'Continue setting up learners, subjects and teachers without leaving this guided setup.'
        }
        onClose={onClose}
        wide={step === 'setup'}
        footer={
          step === 'class' ? (
            <>
              <button className="btn btn-ghost" onClick={onClose} type="button">
                Cancel
              </button>
              <button className="btn btn-primary" onClick={submitClass} type="button">
                <GraduationCap size={15} /> Create class
              </button>
            </>
          ) : (
            <>
              <button className="btn" onClick={openClassPage} type="button">
                Open my class
              </button>
              <button className="btn btn-primary" onClick={finish} type="button">
                Finish setup
              </button>
            </>
          )
        }
      >
        {step === 'class' ? (
          <>
            <Field
              label="Academic year"
              hint="Create a new academic year here if it is not listed."
            >
              <select
                className="select"
                value={yearChoice}
                onChange={(event) => handleYearChange(event.target.value)}
                aria-label="Academic year"
              >
                {workspace.academicYears.map((year) => (
                  <option key={year.id} value={year.id}>
                    {year.name}
                  </option>
                ))}
                <option value="__new__">＋ Create a new academic year</option>
              </select>
            </Field>
            {yearChoice === '__new__' ? (
              <Field label="New academic year name">
                <input
                  className="input"
                  value={newYearName}
                  onChange={(event) => setNewYearName(event.target.value)}
                  placeholder="For example 2026/2027"
                />
              </Field>
            ) : null}
            <Field label="Term" hint="Create a new term for this academic year if needed.">
              <select
                className="select"
                value={termChoice}
                onChange={(event) => setTermChoice(event.target.value)}
                aria-label="Term"
              >
                {termsForYear.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.name}
                  </option>
                ))}
                <option value="__new__">＋ Create a new term</option>
              </select>
            </Field>
            {termChoice === '__new__' ? (
              <Field label="New term name">
                <input
                  className="input"
                  value={newTermName}
                  onChange={(event) => setNewTermName(event.target.value)}
                  placeholder="For example Term 1"
                />
              </Field>
            ) : null}
            <div className="grid grid-2">
              <Field label="Class name">
                <input
                  className="input"
                  value={className}
                  onChange={(event) => setClassName(event.target.value)}
                  placeholder="For example Basic 5"
                  autoFocus={yearChoice !== '__new__'}
                />
              </Field>
              <Field label="Class level" hint="For example Basic 5, Nursery or KG.">
                <input
                  className="input"
                  value={classLevel}
                  onChange={(event) => setClassLevel(event.target.value)}
                  placeholder="Basic 5"
                />
              </Field>
            </div>
            <Field
              label="School name"
              hint="Used for admission-number prefixes and exports. You can change it later in Settings."
            >
              <input
                className="input"
                value={schoolName}
                onChange={(event) => setSchoolName(event.target.value)}
                placeholder="For example Kings College School"
              />
            </Field>
            {error ? (
              <p className="error-text" role="alert">
                {error}
              </p>
            ) : null}
            <p className="hint">
              Creating the class makes you its first Class Teacher. Duplicate academic years, terms
              and classes are refused.
            </p>
          </>
        ) : (
          <>
            <div className="card flat" style={{ padding: 12 }} data-testid="setup-progress">
              <div className="row-between">
                <strong className="small">Class setup progress</strong>
                <Badge tone={completedCount >= 3 ? 'success' : 'warning'}>
                  {completedCount} of {progressItems.length} complete
                </Badge>
              </div>
              <div className="stack-sm mt-2">
                {progressItems.map((item) => (
                  <span className="row small" key={item.label} style={{ gap: 8 }}>
                    {item.done ? (
                      <CheckCircle2 size={15} color="var(--success)" />
                    ) : (
                      <Circle size={15} color="var(--text-faint)" />
                    )}
                    <span>{item.label}</span>
                    {item.optional ? <Badge>Optional</Badge> : null}
                    {item.label === 'Learners added' && learners.length > 0 ? (
                      <Badge>{learners.length}</Badge>
                    ) : null}
                    {item.label === 'Subjects configured' && subjects.length > 0 ? (
                      <Badge>{subjects.length}</Badge>
                    ) : null}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-2 mt-2">
              <div className="card flat" style={{ padding: 14 }}>
                <strong className="row" style={{ gap: 8 }}>
                  <Users size={16} /> Students
                </strong>
                <p className="hint">
                  {learners.length === 0
                    ? 'Add learners one at a time. This is the primary, manual way.'
                    : `${learners.length} learner(s) added. You can add more at any time.`}
                </p>
                <div className="stack-sm">
                  <button
                    className="btn btn-primary"
                    onClick={() => setShowAddLearner(true)}
                    type="button"
                  >
                    <Plus size={14} /> Add students
                  </button>
                  <button className="btn" onClick={() => setShowRoster(true)} type="button">
                    <FileSpreadsheet size={14} /> Upload student roster workbook
                    <span className="small muted">(optional)</span>
                  </button>
                </div>
                {learners.length > 0 ? (
                  <p className="hint mt-2">
                    Latest:{' '}
                    {learners
                      .slice(-3)
                      .map((learner) => learner.fullName)
                      .join(', ')}
                  </p>
                ) : null}
              </div>

              <div className="card flat" style={{ padding: 14 }}>
                <strong className="row" style={{ gap: 8 }}>
                  <BookOpen size={16} /> Subjects
                </strong>
                <p className="hint">
                  {subjects.length === 0
                    ? 'Add the subjects you teach manually. No workbook is needed.'
                    : `${subjects.length} subject(s) configured: ${subjects
                        .slice(0, 3)
                        .map((subject) => subject.name)
                        .join(', ')}${subjects.length > 3 ? '…' : ''}`}
                </p>
                <button
                  className="btn btn-primary"
                  onClick={() => setShowAddSubject(true)}
                  type="button"
                >
                  <Plus size={14} /> Add subject
                </button>
              </div>

              <div className="card flat span-2" style={{ padding: 14 }}>
                <strong className="row" style={{ gap: 8 }}>
                  <UserPlus size={16} /> Teachers
                </strong>
                <p className="hint">
                  Invite Subject Teachers or Viewers. They accept the invitation before you can
                  assign a subject to them.
                </p>
                <button
                  className="btn btn-primary"
                  onClick={() => setShowInvite(true)}
                  type="button"
                >
                  <UserPlus size={14} /> Invite teachers
                </button>
              </div>
            </div>
            <p className="hint">
              The teacher home page keeps these shortcuts after you finish. Manual entry stays
              primary; Excel uploads are optional alternatives.
            </p>
          </>
        )}
      </Modal>
      <AddLearnerModal
        open={open && step === 'setup' && showAddLearner}
        classId={classId}
        className={createdClass?.name}
        onClose={() => setShowAddLearner(false)}
      />
      <AddSubjectModal
        open={open && step === 'setup' && showAddSubject}
        classId={classId}
        className={createdClass?.name}
        onClose={() => setShowAddSubject(false)}
      />
      <InviteTeachersModal
        open={open && step === 'setup' && showInvite}
        classId={classId}
        className={createdClass?.name}
        onClose={() => setShowInvite(false)}
        onInvited={() => setInvitedCount((current) => current + 1)}
      />
      <RosterImportModal
        open={open && step === 'setup' && showRoster}
        classId={classId}
        className={createdClass?.name}
        onClose={() => setShowRoster(false)}
      />
    </>
  );
}

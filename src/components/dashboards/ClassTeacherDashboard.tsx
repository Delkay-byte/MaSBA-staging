import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Plus,
  Table2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { PageHeader } from '../PageHeader';
import { Badge, Card, CardHead, Progress, Skeleton } from '../ui';
import { SubjectCard } from '../SubjectCard';
import { SchoolRecordsNotice } from '../SchoolRecordsNotice';
import { ClassSetupWizard } from '../ClassSetupWizard';
import { AddLearnerModal } from '../AddLearnerModal';
import { AddSubjectModal } from '../AddSubjectModal';
import { InviteTeachersModal } from '../InviteTeachersModal';
import { RosterImportModal } from '../RosterImportModal';
import { useClassDashboard } from '../../app/useClassDashboard';
import { overallGateMessage } from '../../domain/subjectStatus';
import { formatPercent } from '../../lib/format';

export function ClassTeacherDashboard() {
  const {
    context,
    sharedClass,
    progress,
    progressLoading,
    sharedMode,
    overviews,
    actions,
    submissions,
    gate,
  } = useClassDashboard();
  const [createOpen, setCreateOpen] = useState(false);
  const [addLearnerOpen, setAddLearnerOpen] = useState(false);
  const [addSubjectOpen, setAddSubjectOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  if (!context.cls) return null;
  const classId = context.cls.id;
  const className = context.cls.name;
  const setupIncomplete = context.learners.length === 0 || context.subjects.length === 0;
  const personalSubjects = overviews.filter((item) => item.personal);
  const otherTeacherSubjects = overviews.filter((item) => item.assignedToOthers);
  const totalRequired = overviews.reduce((sum, item) => sum + item.requiredMarks, 0);
  const totalEntered = overviews.reduce((sum, item) => sum + item.enteredMarks, 0);
  const marksRate = totalRequired ? totalEntered / totalRequired : 0;
  const requiredSubjects = submissions.required;
  const submissionRate = requiredSubjects ? submissions.submitted / requiredSubjects : 0;
  const reportReady =
    requiredSubjects > 0 && submissions.finalized === requiredSubjects && !progressLoading;
  const statusLoading = sharedMode && (progressLoading || !progress);

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={`${context.cls.name} · ${context.term?.name ?? 'No term'} · ${context.year?.name ?? 'No academic year'}`}
        actions={
          <>
            <button className="btn" onClick={() => setCreateOpen(true)} type="button">
              <Plus size={15} /> Create class
            </button>
            <Link className="btn" to="/subjects">
              <BookIcon /> My subjects
            </Link>
            <Link className="btn" to="/import" aria-label="Upload workbook — Import workbook">
              <Upload size={15} /> Upload workbook
            </Link>
            <Link className="btn btn-primary" to="/marks">
              <Table2 size={15} /> Enter marks
            </Link>
          </>
        }
      />
      {sharedMode ? <SchoolRecordsNotice /> : null}
      <div className="dashboard-hero card" data-tour="overview-kpis">
        <div>
          <span className="badge badge-blue">Class Teacher</span>
          <h2 style={{ fontSize: 24, marginTop: 8 }}>{context.cls.name}</h2>
          <p className="muted" style={{ marginTop: 4 }}>
            {context.cls.level || 'Class'} · {context.term?.name ?? 'No term'} ·{' '}
            {context.year?.name ?? 'No academic year'}
          </p>
        </div>
        <div className="row dashboard-hero-actions">
          <Link className="btn" to="/classes">
            <GraduationCap size={15} /> Open my class
          </Link>
          <Link className="btn" to="/results">
            <ClipboardList size={15} /> Results
          </Link>
          <Link className="btn" to="/reports">
            <FileText size={15} /> Official reports
          </Link>
        </div>
      </div>

      <div className="grid grid-2 mt-4" data-testid="my-class">
        <Card data-testid="dashboard-shortcuts">
          <CardHead
            title="Class setup shortcuts"
            subtitle="Add learners, subjects and teachers directly. Excel uploads are optional alternatives."
            actions={setupIncomplete ? <Badge tone="warning">Setup to finish</Badge> : null}
          />
          <div className="stack-sm">
            <div className="row">
              <button
                className="btn btn-primary"
                onClick={() => setAddLearnerOpen(true)}
                type="button"
              >
                <Users size={15} /> Add students
              </button>
              <button
                className="btn btn-primary"
                onClick={() => setAddSubjectOpen(true)}
                type="button"
              >
                <BookOpen size={15} /> Add subject
              </button>
              <button className="btn btn-primary" onClick={() => setInviteOpen(true)} type="button">
                <UserPlus size={15} /> Invite teachers
              </button>
            </div>
            <div className="row">
              <button className="btn" onClick={() => setRosterOpen(true)} type="button">
                <FileSpreadsheet size={15} /> Upload student roster
                <span className="small muted">(optional)</span>
              </button>
              <Link className="btn" to="/import">
                <Upload size={15} /> Upload SBA workbook
                <span className="small muted">(optional)</span>
              </Link>
            </div>
            <p className="hint">
              Manual entry is the primary route. No workbook is needed to create learners or
              subjects. Shortcuts stay here after setup.
            </p>
          </div>
        </Card>
        <Card>
          <CardHead
            title="My class"
            subtitle="The class, its learners and the work still in progress."
            actions={
              reportReady ? (
                <Badge tone="success">Report ready</Badge>
              ) : (
                <Badge tone="warning">Not ready yet</Badge>
              )
            }
          />
          <div className="subject-card-stats">
            <span>
              <strong>{context.learners.length}</strong> learners
            </span>
            <span>
              <strong>{context.subjects.length}</strong> subjects
            </span>
            <span>
              <strong>
                {totalEntered}/{totalRequired}
              </strong>{' '}
              marks entered
            </span>
            <span>
              <strong>
                {submissions.submitted}/{submissions.required}
              </strong>{' '}
              subjects submitted
            </span>
          </div>
          <div className="stack-sm mt-3">
            <div className="row-between small">
              <span className="muted">Marks entry progress</span>
              <span>{formatPercent(marksRate)}</span>
            </div>
            <Progress value={marksRate} label="Marks entry progress" />
            <div className="row-between small">
              <span className="muted">
                Subject submission progress{statusLoading ? ' (loading school records…)' : ''}
              </span>
              <span>
                {statusLoading ? 'Loading…' : `${submissions.submitted} of ${submissions.required}`}
              </span>
            </div>
            <Progress
              value={statusLoading ? 0 : submissionRate}
              label="Subject submission progress"
            />
            <div className="row-between small">
              <span className="muted">Report readiness</span>
              <span>
                {statusLoading
                  ? 'Loading…'
                  : reportReady
                    ? 'All required subjects finalized'
                    : `${submissions.finalized} of ${submissions.required} subjects finalized`}
              </span>
            </div>
          </div>
        </Card>
        <Card>
          <CardHead
            title="Overall class performance"
            subtitle="Available when every required subject has submitted results."
          />
          <p className="hint">{overallGateMessage(gate)}</p>
          <div className="row mt-3">
            {gate.available ? (
              <Link className="btn btn-primary" to="/overall-performance">
                <BarChart3 size={15} /> Open overall class performance
              </Link>
            ) : (
              <button className="btn" type="button" disabled>
                <BarChart3 size={15} /> Overall class performance
              </button>
            )}
          </div>
          {submissions.waitingForSubmission.length > 0 ? (
            <p className="hint mt-2">Waiting for: {submissions.waitingForSubmission.join(', ')}.</p>
          ) : null}
        </Card>
      </div>

      <Card className="mt-4" data-testid="my-teaching-responsibilities">
        <CardHead
          title="My teaching responsibilities"
          subtitle="Subjects you must enter, submit and check yourself."
          actions={<Badge>{personalSubjects.length}</Badge>}
        />
        {statusLoading ? (
          <Skeleton lines={4} />
        ) : personalSubjects.length === 0 ? (
          <p className="hint">No subjects are assigned to you personally in this class.</p>
        ) : (
          <div className="stack">
            {personalSubjects.map((item) => {
              const needsResults =
                item.state === 'not_started' ||
                item.state === 'marks_in_progress' ||
                (item.state === 'marks_complete' && item.shared);
              return (
                <div className="stack-sm" key={item.subject.id}>
                  {needsResults ? (
                    <div className="attention-callout" role="status">
                      <div>
                        <strong>
                          YOUR RESULTS FOR {item.subject.name.toUpperCase()} ARE STILL NEEDED.
                        </strong>
                        <p className="small">
                          {item.outstandingMarks > 0
                            ? `${item.outstandingMarks} mark${item.outstandingMarks === 1 ? '' : 's'} still outstanding.`
                            : 'All marks are entered. Submit the subject when you are ready.'}
                        </p>
                      </div>
                      <div className="row">
                        <Link
                          className="btn btn-sm btn-primary"
                          to={`/marks?subject=${encodeURIComponent(item.subject.id)}`}
                        >
                          <Table2 size={13} /> Enter marks
                        </Link>
                        <Link className="btn btn-sm" to="/import">
                          <FileSpreadsheet size={13} /> Upload workbook
                        </Link>
                      </div>
                    </div>
                  ) : null}
                  <SubjectCard
                    overview={item}
                    sharedClass={sharedClass}
                    progress={progress}
                    role="class_teacher"
                    showTeacher={false}
                  />
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="mt-4" data-testid="subject-teachers-progress">
        <CardHead
          title="Subject Teachers' progress"
          subtitle="Subjects assigned to other teachers. You can upload a workbook on their behalf when they prepared it."
          actions={<Badge>{otherTeacherSubjects.length}</Badge>}
        />
        {statusLoading ? (
          <Skeleton lines={3} />
        ) : otherTeacherSubjects.length === 0 ? (
          <p className="hint">No other teachers are assigned to subjects in this class.</p>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Teacher</th>
                  <th>Subject</th>
                  <th>Results</th>
                  <th>Submitted</th>
                  <th>Next step</th>
                </tr>
              </thead>
              <tbody>
                {otherTeacherSubjects.map((item) => {
                  const teacher = item.teacherNames.length
                    ? item.teacherNames.join(', ')
                    : 'No teacher assigned';
                  const submitted = item.state === 'submitted' || item.state === 'finalized';
                  return (
                    <tr key={item.subject.id}>
                      <td className="name">{teacher}</td>
                      <td>{item.subject.name}</td>
                      <td>
                        <Badge tone={item.tone}>{item.statusLabel}</Badge>
                      </td>
                      <td>
                        {submitted
                          ? item.submittedByName
                            ? `Yes · ${item.submittedByName}`
                            : 'Yes'
                          : 'No'}
                      </td>
                      <td>
                        {item.state === 'finalized' ? (
                          <span className="muted small">Finalized</span>
                        ) : item.state === 'submitted' ? (
                          <Link className="btn btn-sm btn-primary" to="/results">
                            Review results
                          </Link>
                        ) : item.state === 'needs_correction' ? (
                          <Badge tone="danger">Needs correction</Badge>
                        ) : (
                          <span className="row">
                            <span className="muted small">Waiting for {teacher}</span>
                            <Link className="btn btn-sm" to="/import">
                              Upload on behalf
                            </Link>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="mt-4" data-testid="attention-items">
        <CardHead
          title="What needs your attention"
          subtitle="Only unresolved tasks that you can act on now."
          actions={<Badge tone={actions.length ? 'warning' : 'success'}>{actions.length}</Badge>}
        />
        {statusLoading ? (
          <Skeleton lines={3} />
        ) : actions.length === 0 ? (
          <div className="attention-success" role="status">
            <CheckCircle2 size={18} />
            <div>
              <strong>Nothing needs your attention right now.</strong>
              <p className="small">Completed, submitted and finalized work is not shown here.</p>
            </div>
          </div>
        ) : (
          <div className="action-list">
            {actions.map((item) => (
              <Link className="action-item" to={item.to} key={item.id}>
                <span className="action-icon">
                  {item.tone === 'danger' ? (
                    <AlertTriangle size={14} />
                  ) : (
                    <ClipboardList size={14} />
                  )}
                </span>
                <span style={{ flex: 1 }}>
                  <div className="action-title">{item.title}</div>
                  <div className="action-sub">{item.sub}</div>
                </span>
              </Link>
            ))}
          </div>
        )}
      </Card>

      <ClassSetupWizard open={createOpen} onClose={() => setCreateOpen(false)} />
      <AddLearnerModal
        open={addLearnerOpen}
        classId={classId}
        className={className}
        onClose={() => setAddLearnerOpen(false)}
      />
      <AddSubjectModal
        open={addSubjectOpen}
        classId={classId}
        className={className}
        onClose={() => setAddSubjectOpen(false)}
      />
      <InviteTeachersModal
        open={inviteOpen}
        classId={classId}
        className={className}
        onClose={() => setInviteOpen(false)}
      />
      <RosterImportModal
        open={rosterOpen}
        classId={classId}
        className={className}
        onClose={() => setRosterOpen(false)}
      />
    </>
  );
}

function BookIcon() {
  return <BookOpen size={15} aria-hidden="true" />;
}

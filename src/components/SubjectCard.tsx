import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Progress } from './ui';
import type { SubjectOverview, DashboardRole } from '../domain/dashboard';
import type { ClassProgress, SharedClass } from '../cloud/collabGateway';
import { useSharedClasses, useSync, useToast } from '../app/hooks';
import { useGoogleAuthStatus } from '../cloud/useGoogleAuthStatus';

export function SubjectCard({
  overview,
  sharedClass,
  progress,
  role,
  showTeacher = true,
}: {
  overview: SubjectOverview;
  sharedClass: SharedClass | null;
  progress: ClassProgress | null;
  role: DashboardRole;
  showTeacher?: boolean;
}) {
  const { collab, collabState } = useSync();
  const sharedClasses = useSharedClasses();
  const toast = useToast();
  const googleAuthStatus = useGoogleAuthStatus();
  const [busy, setBusy] = useState(false);
  const progressSubject =
    progress?.subjects.find((row) => row.clientId === overview.subject.id) ?? null;
  const serverComplete =
    Boolean(progressSubject) &&
    progressSubject!.learnerCount > 0 &&
    progressSubject!.completedLearners >= progressSubject!.learnerCount;
  const canSubmit =
    overview.shared &&
    overview.nextAction === 'submit_subject' &&
    Boolean(sharedClass) &&
    Boolean(progressSubject) &&
    (progressSubject!.state === 'draft' || progressSubject!.state === 'reviewed') &&
    serverComplete &&
    googleAuthStatus === 'signed-in';
  const editable = overview.canEdit && role !== 'viewer';
  const submit = async () => {
    if (!sharedClass || !progressSubject || !canSubmit) return;
    setBusy(true);
    try {
      await collab.submitSubject({
        classId: sharedClass.clientId,
        subjectClientId: overview.subject.id,
        action: 'submit',
        baseState: progressSubject.state,
      });
      toast(`${overview.subject.name} submitted.`, 'success');
      await sharedClasses.refresh({ force: true });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not submit the subject.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const enterLabel = overview.finalized ? 'View marks' : 'Enter marks';
  return (
    <article className="card flat subject-card" data-testid={`subject-card-${overview.subject.id}`}>
      <div className="row-between" style={{ alignItems: 'flex-start', gap: 12 }}>
        <div>
          <h3 style={{ fontSize: 16 }}>{overview.subject.name}</h3>
          {showTeacher ? (
            <p className="small muted" style={{ marginTop: 3 }}>
              {overview.personal
                ? role === 'class_teacher'
                  ? 'Your subject'
                  : 'Assigned to you'
                : overview.teacherNames.length
                  ? `Teacher: ${overview.teacherNames.join(', ')}`
                  : 'No teacher assigned yet'}
            </p>
          ) : null}
        </div>
        <Badge tone={overview.tone}>{overview.statusLabel}</Badge>
      </div>
      <div className="subject-card-stats">
        <span>
          <strong>{overview.learnerCount}</strong> learners
        </span>
        <span>
          <strong>
            {overview.enteredMarks}/{overview.requiredMarks}
          </strong>{' '}
          marks entered
        </span>
        <span>
          <strong>{overview.outstandingMarks}</strong> outstanding
        </span>
        <span>
          <strong>
            {overview.completeLearners}/{overview.learnerCount}
          </strong>{' '}
          learners complete
        </span>
      </div>
      <Progress value={overview.completionRate} label={`${overview.subject.name} completion`} />
      {overview.statusDescription ? (
        <p className="hint mt-2">{overview.statusDescription}</p>
      ) : null}
      {!overview.shared && overview.state === 'marks_complete' ? (
        <p className="hint mt-2">All marks are entered on this device.</p>
      ) : null}
      {overview.personal && overview.state === 'needs_correction' && !overview.finalized ? (
        <p className="hint mt-2">
          Results were reopened or returned. Correct the marks before submitting again.
        </p>
      ) : null}
      <div className="row subject-card-actions">
        <Link
          className={`btn btn-sm ${overview.outstandingMarks > 0 ? 'btn-primary' : ''}`}
          to={`/marks?subject=${encodeURIComponent(overview.subject.id)}`}
          aria-label={`${enterLabel} for ${overview.subject.name}`}
        >
          {enterLabel}
        </Link>
        {editable ? (
          <Link
            className="btn btn-sm"
            to="/import"
            aria-label={`Upload workbook for ${overview.subject.name}${
              role === 'class_teacher' && overview.assignedToOthers
                ? ' on behalf of the assigned teacher'
                : ''
            }`}
          >
            {role === 'class_teacher' && overview.assignedToOthers
              ? 'Upload on behalf'
              : 'Upload workbook'}
          </Link>
        ) : null}
        {canSubmit ? (
          <button
            className="btn btn-sm btn-primary"
            onClick={() => void submit()}
            disabled={busy}
            type="button"
          >
            {busy ? 'Submitting…' : 'Submit subject'}
          </button>
        ) : null}
        {overview.nextAction === 'review_subject' ? (
          <Link className="btn btn-sm btn-primary" to="/results">
            Review results
          </Link>
        ) : null}
        {overview.nextAction === 'submit_subject' && !canSubmit && sharedClass ? (
          <span className="hint">
            {collabState.status === 'syncing'
              ? 'Sending queued marks before submission…'
              : googleAuthStatus !== 'signed-in'
                ? 'Sign in to submit.'
                : 'Open marks to finish and submit.'}
          </span>
        ) : null}
        {role === 'viewer' ? <Badge>Read-only</Badge> : null}
      </div>
    </article>
  );
}

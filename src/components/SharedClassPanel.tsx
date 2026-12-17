import { useState } from 'react';
import { Cloud, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { Badge } from './ui';
import { SchoolRecordsNotice } from './SchoolRecordsNotice';
import { useClassAccess } from '../app/access';
import { useSharedClasses, useSync, useToast } from '../app/hooks';

const STATE_TONE = {
  draft: 'default',
  reviewed: 'blue',
  submitted: 'warning',
  finalized: 'success',
} as const;

function displayState(
  state: 'draft' | 'reviewed' | 'submitted' | 'finalized',
  finalized: boolean,
  role: 'class_teacher' | 'subject_teacher' | 'viewer' | null,
) {
  if (finalized || state === 'finalized') return { label: 'Finalized', tone: 'success' as const };
  if (state === 'submitted') {
    return role === 'class_teacher'
      ? { label: 'Awaiting review', tone: 'warning' as const }
      : { label: 'Submitted', tone: 'warning' as const };
  }
  if (state === 'reviewed') return { label: 'Reviewed, not submitted', tone: 'blue' as const };
  return { label: 'Marks saved, not submitted', tone: 'default' as const };
}

/**
 * Submission and consolidation panel for a shared class. It reads the
 * authoritative progress loaded by SharedClassesProvider and never treats
 * complete marks as submitted work.
 */
export function SharedClassPanel({
  classId,
  subjectId,
}: {
  classId: string;
  subjectId: string | null;
}) {
  const { collab, collabState } = useSync();
  const sharedClasses = useSharedClasses();
  const access = useClassAccess(classId);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (collabState.status === 'local-only') return null;
  const progress = sharedClasses.progressByClassId[classId] ?? null;
  const subject = progress?.subjects.find((row) => row.clientId === subjectId) ?? null;
  const state = subject?.state ?? 'draft';
  const complete =
    Boolean(subject) &&
    subject!.learnerCount > 0 &&
    subject!.completedLearners >= subject!.learnerCount;
  const myId = sharedClasses.me?.userId ?? null;
  const canSubmit =
    Boolean(subject) &&
    (access.role === 'class_teacher' ||
      (access.role === 'subject_teacher' &&
        subject!.teachers.some((teacher) => teacher.userId === myId && teacher.canEnterMarks)));
  const canFinalize = access.role === 'class_teacher';
  const submit = async () => {
    if (!subject || !canSubmit) return;
    setBusy(true);
    try {
      await collab.submitSubject({
        classId,
        subjectClientId: subject.clientId,
        action: 'submit',
        baseState: state,
      });
      toast(`${subject.name} submitted for review.`, 'success');
      await sharedClasses.refresh({ force: true });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not submit the subject.', 'error');
    } finally {
      setBusy(false);
    }
  };
  const finalize = async () => {
    if (!subject || !canFinalize) return;
    setBusy(true);
    try {
      await collab.finalizeSubject(subject.subjectId);
      toast(`${subject.name} finalized.`, 'success');
      await sharedClasses.refresh({ force: true });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not finalize the subject.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card flat" data-tour="marks-submission" style={{ marginBottom: 12 }}>
      <div className="row-between">
        <span className="row small">
          <ShieldCheck size={15} /> School records ·{' '}
          {subject ? (
            <Badge tone={displayState(state, subject.finalized, access.role).tone}>
              {displayState(state, subject.finalized, access.role).label}
            </Badge>
          ) : (
            <Badge>Not linked</Badge>
          )}
          {subject ? (
            <span className="muted">
              {subject.completedLearners}/{subject.learnerCount} learners complete
            </span>
          ) : null}
        </span>
        <span className="row">
          <button
            className="btn btn-sm"
            onClick={() => void sharedClasses.refresh({ force: true })}
            type="button"
          >
            <RefreshCw size={13} /> Refresh
          </button>
          {subject && !subject.finalized && state !== 'finalized' && canSubmit ? (
            <button
              className="btn btn-sm btn-primary"
              onClick={() => void submit()}
              disabled={busy || !complete || (state !== 'draft' && state !== 'reviewed')}
              title={complete ? undefined : 'All marks must be complete before submitting.'}
              type="button"
            >
              <Send size={13} /> Submit subject
            </button>
          ) : null}
          {subject && state === 'submitted' && !subject.finalized && canFinalize ? (
            <button
              className="btn btn-sm btn-primary"
              onClick={() => void finalize()}
              disabled={busy}
              type="button"
            >
              Finalize subject
            </button>
          ) : null}
        </span>
      </div>
      {progress ? (
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="table">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Teachers</th>
                <th>Completion</th>
                <th>State</th>
                <th>Submitted</th>
                <th>Last update</th>
              </tr>
            </thead>
            <tbody>
              {progress.subjects.map((row) => {
                const label = displayState(row.state, row.finalized, access.role);
                return (
                  <tr key={row.subjectId}>
                    <td>{row.name}</td>
                    <td className="muted small">
                      {row.teachers.map((teacher) => teacher.name).join(', ') || 'Unassigned'}
                    </td>
                    <td>
                      {row.completedLearners}/{row.learnerCount} learners ·{' '}
                      {row.completionPercentage}%
                    </td>
                    <td>
                      <Badge tone={STATE_TONE[row.state] ?? label.tone}>{label.label}</Badge>
                    </td>
                    <td className="muted small">
                      {row.submittedAt
                        ? row.submittedByName
                          ? `${row.submittedByName}`
                          : 'Yes'
                        : 'No'}
                    </td>
                    <td className="muted small">{row.lastUpdate || 'No marks yet'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ marginTop: 10 }}>
          <SchoolRecordsNotice compact />
          <p className="hint row mt-2">
            <Cloud size={13} /> Submission status is shown when school records are available.
          </p>
        </div>
      )}
    </div>
  );
}

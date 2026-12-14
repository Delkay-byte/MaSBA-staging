import { useCallback, useEffect, useState } from 'react';
import { Cloud, RefreshCw, Send, ShieldCheck } from 'lucide-react';
import type { ClassProgress } from '../cloud/collabGateway';
import { Badge } from './ui';
import { useSync } from '../app/hooks';
import { useToast } from '../app/hooks';
const STATE_TONE = {
  draft: 'default',
  reviewed: 'blue',
  submitted: 'warning',
  finalized: 'success',
} as const;
/**
 * Submission and consolidation panel for a shared class. It only shows server
 * state; local marks remain the source for provisional calculations.
 */
export function SharedClassPanel({
  classId,
  subjectId,
}: {
  classId: string;
  subjectId: string | null;
}) {
  const { collab, collabState } = useSync();
  const toast = useToast();
  const [progress, setProgress] = useState<ClassProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (collabState.status === 'local-only') return;
    try {
      setProgress(await collab.progress(classId));
    } catch {
      setProgress(null);
    }
  }, [classId, collab, collabState.status]);
  useEffect(() => {
    void load();
  }, [load]);
  if (collabState.status === 'local-only') return null;
  const subject = progress?.subjects.find((row) => row.clientId === subjectId) ?? null;
  const state = subject?.state ?? 'draft';
  const act = async (action: 'review' | 'submit') => {
    setBusy(true);
    try {
      await collab.submitSubject({
        classId,
        subjectClientId: subject?.clientId ?? '',
        action,
        baseState: state,
        ...(action === 'review' ? { note: 'Reviewed in MaSBA.' } : {}),
      });
      toast(action === 'submit' ? 'Subject submitted.' : 'Subject marked reviewed.', 'success');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not update the subject.', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card flat" data-tour="marks-submission" style={{ marginBottom: 12 }}>
      <div className="row-between">
        <span className="row small">
          <ShieldCheck size={15} /> School records · <Badge tone={STATE_TONE[state]}>{state}</Badge>
          {subject ? (
            <span className="muted">
              {subject.completedLearners}/{subject.learnerCount} learners complete
            </span>
          ) : null}
        </span>
        <span className="row">
          <button className="btn btn-sm" onClick={() => void load()} type="button">
            <RefreshCw size={13} /> Refresh
          </button>
          <button
            className="btn btn-sm"
            onClick={() => void act('review')}
            disabled={busy || !subject || state !== 'draft'}
            type="button"
          >
            Review
          </button>
          <button
            className="btn btn-sm btn-primary"
            onClick={() => void act('submit')}
            disabled={busy || !subject || (state !== 'reviewed' && state !== 'draft')}
            type="button"
          >
            <Send size={13} /> Submit subject
          </button>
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
                <th>Last update</th>
              </tr>
            </thead>
            <tbody>
              {progress.subjects.map((row) => (
                <tr key={row.subjectId}>
                  <td>{row.name}</td>
                  <td className="muted small">
                    {row.teachers.map((teacher) => teacher.name).join(', ') || 'Unassigned'}
                  </td>
                  <td>{row.completionPercentage}%</td>
                  <td>
                    <Badge tone={STATE_TONE[row.state]}>{row.state}</Badge>
                  </td>
                  <td className="muted small">{row.lastUpdate || 'No marks yet'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="hint row">
          <Cloud size={13} /> Sign in to Google to see school submission status.
        </p>
      )}
    </div>
  );
}

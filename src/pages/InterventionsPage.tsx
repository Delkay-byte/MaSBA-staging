import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, HeartHandshake, MessageSquarePlus, Plus } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Field, Modal } from '../components/ui';
import { useActiveContext } from '../app/selectors';
import { addObservation, createIntervention, updateIntervention } from '../data/actions';
import { formatDate, formatNumber } from '../lib/format';
import { useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useToast } from '../app/hooks';
type Filter = 'pending' | 'overdue' | 'completed' | 'all';
export function InterventionsPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const context = useActiveContext();
  const [filter, setFilter] = useState<Filter>('pending');
  const [adding, setAdding] = useState(false);
  const [outcomeId, setOutcomeId] = useState<string | null>(null);
  const [noteLearnerId, setNoteLearnerId] = useState('');
  const [note, setNote] = useState('');
  const [form, setForm] = useState({
    learnerId: '',
    groupLabel: '',
    subjectId: '',
    topic: '',
    observedDifficulty: '',
    suggestedIntervention: '',
    actionTaken: '',
    startedAt: new Date().toISOString().slice(0, 10),
    followUpAt: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    teacherNotes: '',
  });
  const [outcome, setOutcome] = useState({
    improvementStatus: 'pending' as 'pending' | 'improved' | 'not-improved' | 'continued-support',
    subsequentPerformance: '',
    evidence: '',
    teacherNotes: '',
  });
  if (!context.cls) {
    return (
      <>
        <PageHeader title="Interventions" subtitle="Support actions and follow-up for learners." />
        <EmptyState
          icon={<HeartHandshake size={22} />}
          title="No class selected"
          description="Select a class before recording an intervention."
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
  const learners = context.learners;
  const subjects = context.subjects;
  const today = new Date().toISOString().slice(0, 10);
  const rows = workspace.interventions
    .filter((row) => row.classId === classId)
    .map((row) => ({
      ...row,
      overdue: row.followUpAt.slice(0, 10) < today && row.status !== 'completed',
    }))
    .filter((row) =>
      filter === 'all'
        ? true
        : filter === 'overdue'
          ? row.overdue
          : filter === 'completed'
            ? row.status === 'completed'
            : row.status === 'planned' || row.status === 'in-progress',
    )
    .sort((a, b) => a.followUpAt.localeCompare(b.followUpAt));
  const learnerName = (id?: string) =>
    learners.find((learner) => learner.id === id)?.fullName ?? 'Learner';
  const subjectName = (id?: string) => subjects.find((subject) => subject.id === id)?.name ?? '';
  const summary = {
    pending: workspace.interventions.filter(
      (row) =>
        row.classId === classId && (row.status === 'planned' || row.status === 'in-progress'),
    ).length,
    overdue: workspace.interventions.filter(
      (row) =>
        row.classId === classId &&
        row.followUpAt.slice(0, 10) < today &&
        row.status !== 'completed',
    ).length,
    completed: workspace.interventions.filter(
      (row) => row.classId === classId && row.status === 'completed',
    ).length,
    improved: workspace.interventions.filter(
      (row) => row.classId === classId && row.improvementStatus === 'improved',
    ).length,
    continued: workspace.interventions.filter(
      (row) => row.classId === classId && row.improvementStatus === 'continued-support',
    ).length,
  };
  const selectedOutcome = workspace.interventions.find((row) => row.id === outcomeId);
  return (
    <>
      <PageHeader
        title="Interventions"
        subtitle={`${context.cls.name}. Record support actions, follow-ups and later evidence.`}
        actions={
          <>
            <Link className="btn" to="/intelligence">
              <CalendarClock size={15} /> Intelligence
            </Link>
            <button className="btn btn-primary" onClick={() => setAdding(true)} type="button">
              <Plus size={15} /> Record intervention
            </button>
          </>
        }
      />
      <div className="kpi-grid">
        {[
          ['Pending', summary.pending],
          ['Overdue follow-up', summary.overdue],
          ['Completed', summary.completed],
          ['Improved with evidence', summary.improved],
          ['Continued support', summary.continued],
        ].map(([label, value]) => (
          <div className="kpi" key={String(label)}>
            <div>
              <div className="kpi-value">{value}</div>
              <div className="kpi-label">{label}</div>
            </div>
          </div>
        ))}
      </div>
      <Card className="mt-4" data-tour="interventions-register">
        <CardHead
          title="Support register"
          subtitle="Improved is only counted when later performance evidence is recorded."
          actions={
            <div className="segmented" role="tablist" aria-label="Intervention filter">
              {(['pending', 'overdue', 'completed', 'all'] as Filter[]).map((value) => (
                <button
                  key={value}
                  className={filter === value ? 'active' : ''}
                  onClick={() => setFilter(value)}
                  role="tab"
                  aria-selected={filter === value}
                  type="button"
                >
                  {value}
                </button>
              ))}
            </div>
          }
        />
        {rows.length === 0 ? (
          <EmptyState
            icon={<HeartHandshake size={22} />}
            title="Nothing in this list"
            description="Record an intervention when a learner needs support."
          />
        ) : (
          <div className="stack">
            {rows.map((row) => (
              <div className="card flat" key={row.id}>
                <div className="row-between">
                  <div>
                    <strong style={{ fontSize: 14 }}>{row.topic}</strong>
                    <p className="small muted">
                      {row.learnerId ? learnerName(row.learnerId) : row.groupLabel} ·{' '}
                      {subjectName(row.subjectId) || 'General'} · follow-up{' '}
                      {formatDate(row.followUpAt)}
                    </p>
                  </div>
                  <div className="row">
                    <Badge
                      tone={
                        row.status === 'completed' ? 'success' : row.overdue ? 'danger' : 'warning'
                      }
                    >
                      {row.overdue ? 'overdue' : row.status}
                    </Badge>
                    <Badge
                      tone={
                        row.improvementStatus === 'improved'
                          ? 'success'
                          : row.improvementStatus === 'continued-support'
                            ? 'warning'
                            : 'default'
                      }
                    >
                      {row.improvementStatus}
                    </Badge>
                  </div>
                </div>
                <div className="grid grid-2 mt-2 small">
                  <div>
                    <span className="faint">Observed difficulty</span>
                    <p>{row.observedDifficulty}</p>
                  </div>
                  <div>
                    <span className="faint">Action taken</span>
                    <p>{row.actionTaken || 'Not recorded yet.'}</p>
                  </div>
                </div>
                <div className="row mt-2">
                  {row.status !== 'completed' ? (
                    <>
                      {row.status === 'planned' ? (
                        <button
                          className="btn btn-sm"
                          onClick={() => {
                            store.update((current) =>
                              updateIntervention(current, row.id, { status: 'in-progress' }),
                            );
                            toast('Intervention started.', 'success');
                          }}
                          type="button"
                        >
                          Start
                        </button>
                      ) : null}
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          store.update((current) =>
                            updateIntervention(current, row.id, { status: 'completed' }),
                          );
                          toast('Intervention marked completed.', 'success');
                        }}
                        type="button"
                      >
                        Mark completed
                      </button>
                    </>
                  ) : null}
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      setOutcomeId(row.id);
                      setOutcome({
                        improvementStatus: row.improvementStatus,
                        subsequentPerformance: row.subsequentPerformance?.toString() ?? '',
                        evidence: row.evidence,
                        teacherNotes: row.teacherNotes,
                      });
                    }}
                    type="button"
                  >
                    Record outcome
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card className="mt-4">
        <CardHead
          title="Teacher observation note"
          subtitle="Short factual notes help later comparisons. No diagnosis is implied."
          actions={<MessageSquarePlus size={16} />}
        />
        <div className="row">
          <select
            className="select"
            style={{ maxWidth: 240 }}
            value={noteLearnerId}
            onChange={(event) => setNoteLearnerId(event.target.value)}
            aria-label="Learner for the observation"
          >
            <option value="">Select learner</option>
            {learners.map((learner) => (
              <option key={learner.id} value={learner.id}>
                {learner.fullName}
              </option>
            ))}
          </select>
          <input
            className="input"
            style={{ flex: 1 }}
            placeholder="What did you observe?"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            aria-label="Observation note"
          />
          <button
            className="btn"
            onClick={() => {
              if (!noteLearnerId) {
                toast('Choose a learner first.', 'warning');
                return;
              }
              try {
                store.update((current) =>
                  addObservation(current, { classId, learnerId: noteLearnerId, note }),
                );
                setNote('');
                toast('Observation saved.', 'success');
              } catch (error) {
                toast(error instanceof Error ? error.message : 'Could not save.', 'error');
              }
            }}
            type="button"
          >
            Add note
          </button>
        </div>
      </Card>
      <Modal
        open={adding}
        title="Record an intervention"
        description="For one learner or a small group."
        onClose={() => setAdding(false)}
        wide
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setAdding(false)} type="button">
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                try {
                  store.update((current) =>
                    createIntervention(current, {
                      classId,
                      learnerId: form.learnerId || undefined,
                      groupLabel: form.groupLabel,
                      subjectId: form.subjectId || undefined,
                      topic: form.topic,
                      observedDifficulty: form.observedDifficulty,
                      suggestedIntervention: form.suggestedIntervention,
                      actionTaken: form.actionTaken,
                      startedAt: form.startedAt,
                      followUpAt: form.followUpAt,
                      teacherNotes: form.teacherNotes,
                    }),
                  );
                  setAdding(false);
                  setForm((current) => ({
                    ...current,
                    learnerId: '',
                    groupLabel: '',
                    topic: '',
                    observedDifficulty: '',
                    suggestedIntervention: '',
                    actionTaken: '',
                    teacherNotes: '',
                  }));
                  toast('Intervention recorded.', 'success');
                } catch (error) {
                  toast(error instanceof Error ? error.message : 'Could not save.', 'error');
                }
              }}
              type="button"
            >
              Save intervention
            </button>
          </>
        }
      >
        <div className="grid grid-2">
          <Field label="Learner" hint="Leave blank for a group.">
            <select
              className="select"
              value={form.learnerId}
              onChange={(event) => setForm({ ...form, learnerId: event.target.value })}
            >
              <option value="">No individual learner</option>
              {learners.map((learner) => (
                <option key={learner.id} value={learner.id}>
                  {learner.fullName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Group name" hint="Used when no learner is chosen.">
            <input
              className="input"
              value={form.groupLabel}
              onChange={(event) => setForm({ ...form, groupLabel: event.target.value })}
            />
          </Field>
          <Field label="Subject">
            <select
              className="select"
              value={form.subjectId}
              onChange={(event) => setForm({ ...form, subjectId: event.target.value })}
            >
              <option value="">General</option>
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Topic or skill">
            <input
              className="input"
              value={form.topic}
              onChange={(event) => setForm({ ...form, topic: event.target.value })}
            />
          </Field>
          <Field label="Started">
            <input
              className="input"
              type="date"
              value={form.startedAt}
              onChange={(event) => setForm({ ...form, startedAt: event.target.value })}
            />
          </Field>
          <Field label="Follow-up">
            <input
              className="input"
              type="date"
              value={form.followUpAt}
              onChange={(event) => setForm({ ...form, followUpAt: event.target.value })}
            />
          </Field>
        </div>
        <Field label="Observed difficulty">
          <textarea
            className="textarea"
            rows={2}
            value={form.observedDifficulty}
            onChange={(event) => setForm({ ...form, observedDifficulty: event.target.value })}
          />
        </Field>
        <Field label="Suggested teaching intervention">
          <textarea
            className="textarea"
            rows={2}
            value={form.suggestedIntervention}
            onChange={(event) => setForm({ ...form, suggestedIntervention: event.target.value })}
          />
        </Field>
        <Field label="Action taken">
          <textarea
            className="textarea"
            rows={2}
            value={form.actionTaken}
            onChange={(event) => setForm({ ...form, actionTaken: event.target.value })}
          />
        </Field>
        <Field label="Teacher notes">
          <textarea
            className="textarea"
            rows={2}
            value={form.teacherNotes}
            onChange={(event) => setForm({ ...form, teacherNotes: event.target.value })}
          />
        </Field>
      </Modal>
      <Modal
        open={outcomeId !== null}
        title="Record outcome"
        description={`${selectedOutcome?.topic ?? 'Intervention'}. Improvement needs later evidence.`}
        onClose={() => setOutcomeId(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setOutcomeId(null)} type="button">
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                if (!outcomeId) return;
                try {
                  store.update((current) =>
                    updateIntervention(current, outcomeId, {
                      improvementStatus: outcome.improvementStatus,
                      subsequentPerformance:
                        outcome.subsequentPerformance === ''
                          ? null
                          : Number(outcome.subsequentPerformance),
                      evidence: outcome.evidence,
                      teacherNotes: outcome.teacherNotes,
                    }),
                  );
                  setOutcomeId(null);
                  toast('Outcome saved.', 'success');
                } catch (error) {
                  toast(error instanceof Error ? error.message : 'Could not save.', 'error');
                }
              }}
              type="button"
            >
              Save outcome
            </button>
          </>
        }
      >
        <Field label="Improvement status">
          <select
            className="select"
            value={outcome.improvementStatus}
            onChange={(event) =>
              setOutcome({
                ...outcome,
                improvementStatus: event.target.value as typeof outcome.improvementStatus,
              })
            }
          >
            <option value="pending">Pending</option>
            <option value="improved">Improved</option>
            <option value="not-improved">Not improved</option>
            <option value="continued-support">Continued support</option>
          </select>
        </Field>
        <Field label="Later performance" hint="A percentage or mark from a later check.">
          <input
            className="input"
            type="number"
            value={outcome.subsequentPerformance}
            onChange={(event) =>
              setOutcome({ ...outcome, subsequentPerformance: event.target.value })
            }
          />
        </Field>
        <Field label="Evidence" hint="Required before an intervention can be marked improved.">
          <textarea
            className="textarea"
            rows={3}
            value={outcome.evidence}
            onChange={(event) => setOutcome({ ...outcome, evidence: event.target.value })}
          />
        </Field>
        <Field label="Teacher notes">
          <textarea
            className="textarea"
            rows={2}
            value={outcome.teacherNotes}
            onChange={(event) => setOutcome({ ...outcome, teacherNotes: event.target.value })}
          />
        </Field>
        <p className="hint">
          Improvement is not claimed from attendance or effort alone. Record a later score or
          observed work sample. Difference: {formatNumber(selectedOutcome?.subsequentPerformance)}.
        </p>
      </Modal>
    </>
  );
}

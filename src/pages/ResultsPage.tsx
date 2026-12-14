import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ClipboardList, Download, Lock, Printer, Unlock } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Field, Modal, Progress } from '../components/ui';
import { useWorkspaceState, useWorkspaceStore } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastProvider';
import { useActiveContext } from '../app/selectors';
import {
  computeOverallResults,
  computeSubjectResults,
  computeSubjectSummary,
} from '../domain/assessment';
import { finalizeResults, reopenResults } from '../data/actions';
import { formatNumber, positionLabel } from '../lib/format';
import { downloadTextFile, safeFilename, toCsv } from '../domain/csv';

type View = 'class' | 'learner' | 'subject' | 'finalize';

export function ResultsPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const context = useActiveContext();
  const [view, setView] = useState<View>('class');
  const [learnerId, setLearnerId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [reopenTarget, setReopenTarget] = useState<{ id: string; label: string } | null>(null);
  const [reopenNote, setReopenNote] = useState('');

  const classId = context.cls?.id ?? null;
  const subjects = context.subjects;

  const overall = useMemo(
    () => (classId ? computeOverallResults(workspace, classId) : null),
    [workspace, classId],
  );
  const resultsBySubject = useMemo(
    () =>
      new Map(
        subjects.map((subject) => [subject.id, computeSubjectResults(workspace, subject.id)]),
      ),
    [workspace, subjects],
  );

  if (!context.cls) {
    return (
      <>
        <PageHeader title="Results" subtitle="Consolidated results, positions and finalization." />
        <EmptyState
          icon={<ClipboardList size={22} />}
          title="No class selected"
          description="Select or create a class before reviewing results."
          action={
            <Link className="btn btn-primary" to="/classes">
              Set up a class
            </Link>
          }
        />
      </>
    );
  }

  const learners = context.learners;
  const selectedLearner = learners.find((l) => l.id === learnerId) ?? learners[0] ?? null;
  const selectedSubject = subjects.find((s) => s.id === subjectId) ?? subjects[0] ?? null;
  const overallById = new Map((overall?.results ?? []).map((r) => [r.learnerId, r]));

  const sortedOverall = [...(overall?.results ?? [])].sort((a, b) => {
    const pa = a.finalPosition ?? a.provisionalPosition ?? Number.MAX_SAFE_INTEGER;
    const pb = b.finalPosition ?? b.provisionalPosition ?? Number.MAX_SAFE_INTEGER;
    return pa - pb;
  });

  const exportClass = () => {
    const csv = toCsv(
      [
        'Learner ID',
        'Student name',
        ...subjects.map((s) => s.name),
        'Overall average',
        'Overall position',
        'Position status',
      ],
      sortedOverall.map((result) => {
        const learner = learners.find((l) => l.id === result.learnerId);
        return [
          result.learnerId,
          learner?.fullName ?? '',
          ...subjects.map(
            (subject) =>
              resultsBySubject.get(subject.id)?.find((r) => r.learnerId === result.learnerId)
                ?.total ?? '',
          ),
          result.average ?? '',
          result.finalPosition ?? result.provisionalPosition ?? '',
          result.finalPosition !== null ? 'final' : 'provisional',
        ];
      }),
    );
    downloadTextFile(`${safeFilename(`MaSBA class results ${context.cls!.name}`)}.csv`, csv);
  };

  const exportLearner = () => {
    if (!selectedLearner) return;
    const overallResult = overallById.get(selectedLearner.id);
    const csv = toCsv(
      [
        'Subject',
        'CA total',
        'Exam raw',
        'Exam scaled',
        'Total',
        'Subject position',
        'Overall position',
      ],
      subjects.map((subject) => {
        const result = resultsBySubject
          .get(subject.id)
          ?.find((r) => r.learnerId === selectedLearner.id);
        return [
          subject.name,
          result?.caTotal ?? '',
          result?.examRaw ?? '',
          result?.examScaled ?? '',
          result?.total ?? '',
          result?.finalPosition ?? result?.provisionalPosition ?? '',
          overallResult?.finalPosition ?? overallResult?.provisionalPosition ?? '',
        ];
      }),
    );
    downloadTextFile(`${safeFilename(`MaSBA ${selectedLearner.fullName} results`)}.csv`, csv);
  };

  const confirmReopen = () => {
    if (!reopenTarget) return;
    if (!reopenNote.trim()) {
      toast('Write a short note explaining why you are reopening the results.', 'warning');
      return;
    }
    store.update((current) => reopenResults(current, reopenTarget.id, reopenNote.trim()));
    toast('Results reopened. The action is recorded in the audit trail.', 'success');
    setReopenTarget(null);
    setReopenNote('');
  };

  return (
    <>
      <PageHeader
        title="Results"
        subtitle={`${context.cls.name}. Subject positions rank each subject separately; overall positions average the required subjects.`}
        actions={
          <>
            <button className="btn" onClick={() => window.print()} type="button">
              <Printer size={15} /> Print
            </button>
            <button className="btn btn-primary" onClick={exportClass} type="button">
              <Download size={15} /> Export class CSV
            </button>
          </>
        }
      />

      <div
        className="segmented"
        role="tablist"
        aria-label="Results view"
        style={{ marginBottom: 16 }}
      >
        {(
          [
            ['class', 'Class results'],
            ['learner', 'Learner results'],
            ['subject', 'Subject results'],
            ['finalize', 'Finalization'],
          ] as [View, string][]
        ).map(([value, label]) => (
          <button
            key={value}
            className={view === value ? 'active' : ''}
            onClick={() => setView(value)}
            role="tab"
            aria-selected={view === value}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'class' ? (
        <Card>
          <CardHead
            title="Consolidated class results"
            subtitle="One row per learner. Subject totals use each subject's own configuration."
            actions={
              <Badge
                tone={
                  overall?.finalReady
                    ? 'success'
                    : overall?.blockingReason === 'fewer-than-two-subjects'
                      ? 'danger'
                      : 'warning'
                }
              >
                {overall?.finalReady
                  ? 'Overall positions final'
                  : overall?.blockingReason === 'fewer-than-two-subjects'
                    ? 'Overall unavailable'
                    : 'Provisional positions'}
              </Badge>
            }
          />
          {overall?.blockingReason === 'fewer-than-two-subjects' ? (
            <div className="sync-banner warning" role="status">
              <div>
                <strong>Overall class positions are unavailable.</strong> Results from other
                required subjects have not been supplied. Subject positions are still shown and are
                valid on their own.
              </div>
              <Link className="btn btn-sm" to="/classes">
                Set up subjects
              </Link>
            </div>
          ) : null}
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th className="num">Pos</th>
                  <th>Learner</th>
                  {subjects.map((subject) => (
                    <th key={subject.id} className="num">
                      {subject.name}
                    </th>
                  ))}
                  <th className="num">Average</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {sortedOverall.map((result) => {
                  const learner = learners.find((l) => l.id === result.learnerId);
                  return (
                    <tr key={result.learnerId}>
                      <td className="num">
                        {result.finalPosition ?? result.provisionalPosition ?? '—'}
                      </td>
                      <td className="name">{learner?.fullName ?? 'Unknown learner'}</td>
                      {subjects.map((subject) => {
                        const subjectResult = resultsBySubject
                          .get(subject.id)
                          ?.find((r) => r.learnerId === result.learnerId);
                        return (
                          <td className="num" key={subject.id}>
                            {subjectResult?.total === null || subjectResult?.total === undefined
                              ? '–'
                              : `${formatNumber(subjectResult.total)}${subjectResult.complete ? '' : '*'}`}
                          </td>
                        );
                      })}
                      <td className="num">{formatNumber(result.average)}</td>
                      <td>
                        {result.complete ? (
                          <Badge tone="success">Complete</Badge>
                        ) : (
                          <Badge tone="warning">{result.missingSubjectIds.length} missing</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="hint mt-2">
            * Subject total is provisional because at least one mark is missing.
          </p>
        </Card>
      ) : null}

      {view === 'learner' ? (
        <div className="print-area">
          <Card>
            <CardHead
              title="Learner results"
              subtitle="Everything needed for one report card, in one place."
              actions={
                <div className="row">
                  <select
                    className="select"
                    style={{ width: 230 }}
                    value={selectedLearner?.id ?? ''}
                    onChange={(event) => setLearnerId(event.target.value)}
                    aria-label="Choose learner"
                  >
                    {learners.map((learner) => (
                      <option key={learner.id} value={learner.id}>
                        {learner.fullName}
                      </option>
                    ))}
                  </select>
                  <button className="btn" onClick={exportLearner} type="button">
                    <Download size={14} /> CSV
                  </button>
                </div>
              }
            />
            {selectedLearner ? (
              <>
                <div className="row-between" style={{ marginBottom: 14 }}>
                  <div>
                    <h3 style={{ fontSize: 20 }}>{selectedLearner.fullName}</h3>
                    <p className="muted small">
                      {context.cls.name} · {context.term?.name ?? 'No term'} · Learner ID{' '}
                      {selectedLearner.id}
                    </p>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="kpi-value">
                      {positionLabel(
                        overallById.get(selectedLearner.id)?.finalPosition ??
                          overallById.get(selectedLearner.id)?.provisionalPosition ??
                          null,
                        overallById.get(selectedLearner.id)?.finalPosition !== null &&
                          overallById.get(selectedLearner.id)?.finalPosition !== undefined,
                      )}
                    </div>
                    <div className="kpi-label">Overall position</div>
                    <div className="kpi-note">
                      Average {formatNumber(overallById.get(selectedLearner.id)?.average)}
                    </div>
                  </div>
                </div>
                <div className="table-wrap" tabIndex={0}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Subject</th>
                        <th className="num">CA total</th>
                        <th className="num">Exam raw</th>
                        <th className="num">Exam scaled</th>
                        <th className="num">Final total</th>
                        <th className="num">Subject position</th>
                      </tr>
                    </thead>
                    <tbody>
                      {subjects.map((subject) => {
                        const result = resultsBySubject
                          .get(subject.id)
                          ?.find((r) => r.learnerId === selectedLearner.id);
                        return (
                          <tr key={subject.id}>
                            <td className="name">{subject.name}</td>
                            <td className="num">{formatNumber(result?.caTotal)}</td>
                            <td className="num">{formatNumber(result?.examRaw)}</td>
                            <td className="num">{formatNumber(result?.examScaled)}</td>
                            <td className="num">
                              <strong>{formatNumber(result?.total)}</strong>
                            </td>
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
                <p className="hint mt-2">
                  Prepared for manual transfer into the school report card. MaSBA does not replace
                  the school's report-card system.
                </p>
              </>
            ) : (
              <p className="muted">No learners in this class.</p>
            )}
          </Card>
        </div>
      ) : null}

      {view === 'subject' ? (
        <Card>
          <CardHead
            title="Subject results"
            subtitle="Positions are independent for each subject."
            actions={
              <select
                className="select"
                style={{ width: 230 }}
                value={selectedSubject?.id ?? ''}
                onChange={(event) => setSubjectId(event.target.value)}
                aria-label="Choose subject"
              >
                {subjects.map((subject) => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}
                  </option>
                ))}
              </select>
            }
          />
          {selectedSubject ? (
            <SubjectResultsTable subjectId={selectedSubject.id} />
          ) : (
            <p className="muted">No subjects in this class.</p>
          )}
        </Card>
      ) : null}

      {view === 'finalize' ? (
        <div className="grid grid-2">
          <Card>
            <CardHead
              title="Subject finalization"
              subtitle="Finalizing locks marks until an explicit, audited reopen."
            />
            <div className="stack">
              {subjects.map((subject) => {
                const results = resultsBySubject.get(subject.id) ?? [];
                const complete = results.length > 0 && results.every((r) => r.complete);
                const finalization = workspace.finalizations[`final_subject_${subject.id}`];
                const locked = finalization && !finalization.reopenedAt;
                const summary = computeSubjectSummary(workspace, subject.id);
                return (
                  <div className="action-item" key={subject.id}>
                    <span className="action-icon">
                      {locked ? <Lock size={14} /> : <ClipboardList size={14} />}
                    </span>
                    <span style={{ flex: 1 }}>
                      <div className="action-title">
                        {subject.name}{' '}
                        {locked ? (
                          <Badge tone="success">Finalized</Badge>
                        ) : complete ? (
                          <Badge tone="blue">Ready</Badge>
                        ) : (
                          <Badge tone="warning">Incomplete</Badge>
                        )}
                      </div>
                      <div className="action-sub">
                        {summary.completeCount}/{summary.learnerCount} complete · average{' '}
                        {formatNumber(summary.average)}
                      </div>
                    </span>
                    {locked ? (
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          setReopenTarget({ id: finalization.id, label: subject.name });
                          setReopenNote('');
                        }}
                        type="button"
                      >
                        <Unlock size={13} /> Reopen
                      </button>
                    ) : (
                      <button
                        className="btn btn-sm btn-primary"
                        disabled={!complete}
                        onClick={() => {
                          store.update((current) =>
                            finalizeResults(current, 'subject', context.cls!.id, subject.id),
                          );
                          toast(`${subject.name} results finalized.`, 'success');
                        }}
                        type="button"
                      >
                        <CheckCircle2 size={13} /> Finalize
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          <Card>
            <CardHead
              title="Overall finalization"
              subtitle="Overall positions become final only when every learner has every required subject result."
            />
            <div className="stack">
              <div className="row-between">
                <span className="small muted">Learners complete</span>
                <strong>
                  {overall?.results.filter((r) => r.complete).length ?? 0}/
                  {overall?.results.length ?? 0}
                </strong>
              </div>
              <Progress
                value={
                  overall && overall.results.length
                    ? overall.results.filter((r) => r.complete).length / overall.results.length
                    : 0
                }
                label="Overall completion"
              />
              {overall?.finalReady ? (
                <Badge tone="success">All required subject results are complete</Badge>
              ) : (
                <div className="stack-sm">
                  <Badge
                    tone={
                      overall?.blockingReason === 'fewer-than-two-subjects' ? 'danger' : 'warning'
                    }
                  >
                    {overall?.blockingReason === 'fewer-than-two-subjects'
                      ? 'Overall positions unavailable'
                      : 'Overall positions are provisional'}
                  </Badge>
                  <p className="hint">
                    {overall?.blockingReason === 'fewer-than-two-subjects'
                      ? 'At least two required subjects with complete results are needed. Other teachers’ results have not been supplied.'
                      : `${overall?.results.filter((r) => !r.complete).length ?? 0} learner(s) still have missing marks. Complete them in Marks Entry before finalizing overall results.`}
                  </p>
                </div>
              )}
              {(() => {
                const finalization = workspace.finalizations[`final_overall_${context.cls.id}`];
                const locked = finalization && !finalization.reopenedAt;
                return locked ? (
                  <>
                    <Badge tone="success">
                      <Lock size={12} /> Overall results finalized
                    </Badge>
                    <button
                      className="btn"
                      onClick={() => {
                        setReopenTarget({ id: finalization.id, label: 'Overall class results' });
                        setReopenNote('');
                      }}
                      type="button"
                    >
                      <Unlock size={14} /> Reopen overall results
                    </button>
                  </>
                ) : (
                  <button
                    className="btn btn-primary"
                    disabled={!overall?.finalReady}
                    onClick={() => {
                      store.update((current) =>
                        finalizeResults(current, 'overall', context.cls!.id),
                      );
                      toast('Overall class results finalized.', 'success');
                    }}
                    type="button"
                  >
                    <CheckCircle2 size={14} /> Finalize overall results
                  </button>
                );
              })()}
            </div>
          </Card>

          <Card className="span-2">
            <CardHead
              title="Incomplete results"
              subtitle="A blank mark is never treated as zero."
            />
            <div className="table-wrap" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Learner</th>
                    <th>Missing subjects</th>
                    <th className="num">Overall position</th>
                  </tr>
                </thead>
                <tbody>
                  {(overall?.results ?? [])
                    .filter((result) => !result.complete)
                    .map((result) => {
                      const learner = learners.find((l) => l.id === result.learnerId);
                      return (
                        <tr key={result.learnerId}>
                          <td className="name">{learner?.fullName}</td>
                          <td>
                            {result.missingSubjectIds
                              .map((id) => subjects.find((s) => s.id === id)?.name ?? id)
                              .join(', ')}
                          </td>
                          <td className="num">
                            {result.finalPosition ??
                              positionLabel(result.provisionalPosition, false)}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      <Modal
        open={reopenTarget !== null}
        title={`Reopen ${reopenTarget?.label ?? 'results'}`}
        description="Reopening unlocks marks. The reason is stored in the audit trail."
        onClose={() => setReopenTarget(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setReopenTarget(null)} type="button">
              Cancel
            </button>
            <button className="btn btn-danger" onClick={confirmReopen} type="button">
              <Unlock size={14} /> Reopen results
            </button>
          </>
        }
      >
        <Field
          label="Reason for reopening"
          hint="For example: corrected examination mark after remarking."
        >
          <textarea
            className="textarea"
            rows={3}
            value={reopenNote}
            onChange={(event) => setReopenNote(event.target.value)}
            autoFocus
          />
        </Field>
      </Modal>
    </>
  );
}

function SubjectResultsTable({ subjectId }: { subjectId: string }) {
  const { workspace } = useWorkspaceState();
  const results = computeSubjectResults(workspace, subjectId);
  const summary = computeSubjectSummary(workspace, subjectId);
  const learners = workspace.learners.filter((l) => results.some((r) => r.learnerId === l.id));
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <Badge tone="blue">Average {formatNumber(summary.average)}</Badge>
        <Badge>Median {formatNumber(summary.median)}</Badge>
        <Badge>Highest {formatNumber(summary.highest)}</Badge>
        <Badge>Lowest {formatNumber(summary.lowest)}</Badge>
      </div>
      <div className="table-wrap" tabIndex={0}>
        <table className="table">
          <thead>
            <tr>
              <th className="num">Pos</th>
              <th>Learner</th>
              <th className="num">CA</th>
              <th className="num">Exam raw</th>
              <th className="num">Exam scaled</th>
              <th className="num">Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {[...results]
              .sort(
                (a, b) =>
                  (a.finalPosition ?? a.provisionalPosition ?? 999) -
                  (b.finalPosition ?? b.provisionalPosition ?? 999),
              )
              .map((result) => {
                const learner = learners.find((l) => l.id === result.learnerId);
                return (
                  <tr key={result.learnerId}>
                    <td className="num">
                      {result.finalPosition ?? result.provisionalPosition ?? '—'}
                    </td>
                    <td className="name">{learner?.fullName}</td>
                    <td className="num">{formatNumber(result.caTotal)}</td>
                    <td className="num">{formatNumber(result.examRaw)}</td>
                    <td className="num">{formatNumber(result.examScaled)}</td>
                    <td className="num">{formatNumber(result.total)}</td>
                    <td>
                      {result.complete ? (
                        <Badge tone="success">Complete</Badge>
                      ) : (
                        <Badge tone="warning">{result.missingComponentIds.length} missing</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </>
  );
}

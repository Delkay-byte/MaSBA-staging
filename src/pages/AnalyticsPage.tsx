import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, TrendingUp, Users } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Progress } from '../components/ui';
import { BarChart, DistributionChart, Donut } from '../components/charts';
import { useActiveContext } from '../app/selectors';
import {
  computeClassSummary,
  computeOverallResults,
  computeSubjectResults,
  computeSubjectSummary,
  isAssignedToMe,
  scoreDistribution,
  subjectCompletion,
} from '../domain/assessment';
import { formatNumber, formatPercent } from '../lib/format';
import { useWorkspaceState, useWorkspaceStore } from '../app/hooks';
export function AnalyticsPage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const context = useActiveContext();
  const [learnerId, setLearnerId] = useState('');
  const [onlyMine, setOnlyMine] = useState(true);
  if (!context.cls) {
    return (
      <>
        <PageHeader title="Analytics" subtitle="Real performance analysis from your own records." />
        <EmptyState
          icon={<BarChart3 size={22} />}
          title="No class selected"
          description="Select a class to see its performance, completion and learner breakdown."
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
  const subjects = context.subjects;
  const visibleSubjects = onlyMine ? subjects.filter(isAssignedToMe) : subjects;
  const learners = context.learners;
  const overall = computeOverallResults(workspace, classId);
  const classSummary = computeClassSummary(workspace, classId);
  const subjectData = visibleSubjects.map((subject) => ({
    subject,
    results: computeSubjectResults(workspace, subject.id),
    summary: computeSubjectSummary(workspace, subject.id),
    completion: subjectCompletion(workspace, subject.id),
    finalized: Boolean(
      workspace.finalizations[`final_subject_${subject.id}`] &&
      !workspace.finalizations[`final_subject_${subject.id}`].reopenedAt,
    ),
  }));
  const averages = overall.results
    .map((result) => result.average)
    .filter((value): value is number => value !== null);
  const distribution = scoreDistribution(averages);
  const bestSubject = [...subjectData].sort(
    (a, b) => (b.summary.average ?? -1) - (a.summary.average ?? -1),
  )[0];
  const weakestSubject = [...subjectData].sort(
    (a, b) => (a.summary.average ?? 999) - (b.summary.average ?? 999),
  )[0];
  const overallById = new Map(overall.results.map((result) => [result.learnerId, result]));
  const learnerRows = learners
    .map((learner) => {
      const result = overallById.get(learner.id);
      const subjectPercentages = visibleSubjects.map((subject) => {
        const subjectResult = computeSubjectResults(workspace, subject.id).find(
          (r) => r.learnerId === learner.id,
        );
        return { subject, percentage: subjectResult?.percentage ?? null };
      });
      const present = subjectPercentages.filter(
        (item): item is { subject: (typeof subjects)[number]; percentage: number } =>
          item.percentage !== null,
      );
      const strongest = [...present].sort((a, b) => b.percentage - a.percentage)[0] ?? null;
      const weakest = [...present].sort((a, b) => a.percentage - b.percentage)[0] ?? null;
      return { learner, result, strongest, weakest };
    })
    .sort(
      (a, b) =>
        (a.result?.finalPosition ?? a.result?.provisionalPosition ?? 999) -
        (b.result?.finalPosition ?? b.result?.provisionalPosition ?? 999),
    );
  const threshold = workspace.settings.passThreshold;
  const supportLearners =
    threshold !== null
      ? learnerRows.filter(
          (row) =>
            row.result?.average !== null &&
            row.result?.average !== undefined &&
            row.result.average < threshold,
        )
      : learnerRows
          .slice(-Math.max(1, Math.ceil(learnerRows.length * 0.25)))
          .filter((row) => row.result?.average !== null);
  const selectedLearner =
    learnerRows.find((row) => row.learner.id === learnerId) ?? learnerRows[0] ?? null;
  const selectedSubjectBreakdown = selectedLearner
    ? visibleSubjects.map((subject) => {
        const result = computeSubjectResults(workspace, subject.id).find(
          (r) => r.learnerId === selectedLearner.learner.id,
        );
        return {
          label: subject.name,
          value: result?.percentage ?? 0,
          complete: result?.complete ?? false,
        };
      })
    : [];
  const historical = workspace.classes
    .map((cls) => {
      const term = workspace.terms.find((t) => t.id === cls.termId);
      const results = computeOverallResults(workspace, cls.id)
        .results.map((r) => r.average)
        .filter((value): value is number => value !== null);
      return {
        label: `${term?.name ?? 'Term'} · ${cls.name}`,
        value: results.length ? results.reduce((a, b) => a + b, 0) / results.length : null,
      };
    })
    .filter((item): item is { label: string; value: number } => item.value !== null);
  const totalRequired = subjectData.reduce((sum, item) => sum + item.completion.required, 0);
  const totalEntered = subjectData.reduce((sum, item) => sum + item.completion.entered, 0);
  return (
    <>
      <PageHeader
        title="Analytics"
        subtitle={`${context.cls.name} · ${context.term?.name ?? 'No term'} · ${context.year?.name ?? 'No year'}`}
        actions={
          <div className="row">
            <div
              className="segmented"
              data-tour="analytics-tabs"
              role="tablist"
              aria-label="Subject scope"
            >
              <button
                className={onlyMine ? 'active' : ''}
                onClick={() => setOnlyMine(true)}
                role="tab"
                aria-selected={onlyMine}
                type="button"
              >
                My subjects
              </button>
              <button
                className={!onlyMine ? 'active' : ''}
                onClick={() => setOnlyMine(false)}
                role="tab"
                aria-selected={!onlyMine}
                type="button"
              >
                All subjects
              </button>
            </div>
            <select
              className="select"
              style={{ width: 190 }}
              value={workspace.settings.activeTermId ?? ''}
              onChange={(event) => {
                const termId = event.target.value || null;
                const cls = workspace.classes.find((c) => c.termId === termId);
                store.update((current) => ({
                  ...current,
                  settings: {
                    ...current.settings,
                    activeTermId: termId,
                    activeClassId: cls?.id ?? null,
                  },
                }));
              }}
              aria-label="Filter by term"
            >
              <option value="">All terms</option>
              {workspace.terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 190 }}
              value={context.cls.id}
              onChange={(event) =>
                store.update((current) => ({
                  ...current,
                  settings: { ...current.settings, activeClassId: event.target.value },
                }))
              }
              aria-label="Filter by class"
            >
              {workspace.classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </select>
          </div>
        }
      />
      <div className="kpi-grid">
        <div className="kpi">
          <span className="kpi-icon">
            <TrendingUp size={18} />
          </span>
          <div>
            <div className="kpi-value">{formatNumber(classSummary.average)}</div>
            <div className="kpi-label">Class average</div>
            <div className="kpi-note">
              {overall.blockingReason === 'fewer-than-two-subjects'
                ? 'Overall unavailable: other subject results not supplied'
                : 'Across available subject results'}
            </div>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon">
            <BarChart3 size={18} />
          </span>
          <div>
            <div className="kpi-value">{formatNumber(classSummary.median)}</div>
            <div className="kpi-label">Median</div>
            <div className="kpi-note">Half above, half below</div>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon">
            <TrendingUp size={18} />
          </span>
          <div>
            <div className="kpi-value">{formatNumber(classSummary.highest)}</div>
            <div className="kpi-label">Highest average</div>
            <div className="kpi-note">Lowest {formatNumber(classSummary.lowest)}</div>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon">
            <Users size={18} />
          </span>
          <div>
            <div className="kpi-value">
              {classSummary.completeLearners}/{learners.length}
            </div>
            <div className="kpi-label">Learners complete</div>
            <div className="kpi-note">{classSummary.incompleteLearners} incomplete</div>
          </div>
        </div>
        <div className="kpi">
          <span className="kpi-icon">
            <BarChart3 size={18} />
          </span>
          <div>
            <div className="kpi-value">
              {threshold === null ? 'Not set' : formatPercent(classSummary.passRate)}
            </div>
            <div className="kpi-label">Pass rate</div>
            <div className="kpi-note">
              {threshold === null
                ? 'Configure a pass threshold in Settings'
                : `Pass mark ${threshold}`}
            </div>
          </div>
        </div>
      </div>
      <div className="grid grid-2 mt-4">
        <Card>
          <CardHead title="Score distribution" subtitle="Overall averages in 20-point bands." />
          <DistributionChart
            data={distribution.map((bucket) => ({ label: bucket.label, value: bucket.count }))}
            format={(value) => String(value)}
          />
        </Card>
        <Card>
          <CardHead
            title="Assessment completion"
            subtitle="Entered marks against required marks."
          />
          <div className="row" style={{ justifyContent: 'space-around' }}>
            <Donut value={totalEntered} total={Math.max(totalRequired, 1)} label="Marks entered" />
            <Donut
              value={subjectData.filter((item) => item.finalized).length}
              total={Math.max(subjectData.length, 1)}
              label="Subjects finalized"
            />
          </div>
          <div className="stack-sm mt-4">
            {subjectData.map((item) => (
              <div key={item.subject.id}>
                <div className="row-between small">
                  <span>{item.subject.name}</span>
                  <span className="muted">{formatPercent(item.completion.rate)}</span>
                </div>
                <Progress value={item.completion.rate} label={`${item.subject.name} completion`} />
              </div>
            ))}
          </div>
        </Card>
      </div>
      <div className="grid grid-2 mt-4">
        <Card>
          <CardHead
            title="Subject comparison"
            subtitle="Average final total per subject."
            actions={
              bestSubject && weakestSubject ? (
                <Badge tone="blue">
                  Best {bestSubject.subject.name} · Lowest {weakestSubject.subject.name}
                </Badge>
              ) : null
            }
          />
          <BarChart
            data={subjectData.map((item) => ({
              label: item.subject.name,
              value: item.summary.average ?? 0,
            }))}
            max={100}
            format={(value) => formatNumber(value)}
          />
        </Card>
        <Card>
          <CardHead title="Subject detail" subtitle="Completion and rank spread." />
          <div className="table-wrap" tabIndex={0} style={{ maxHeight: 340 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th className="num">Avg</th>
                  <th className="num">High</th>
                  <th className="num">Low</th>
                  <th className="num">Done</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {subjectData.map((item) => (
                  <tr key={item.subject.id}>
                    <td className="name">{item.subject.name}</td>
                    <td className="num">{formatNumber(item.summary.average)}</td>
                    <td className="num">{formatNumber(item.summary.highest)}</td>
                    <td className="num">{formatNumber(item.summary.lowest)}</td>
                    <td className="num">
                      {item.summary.completeCount}/{item.summary.learnerCount}
                    </td>
                    <td>
                      {item.finalized ? (
                        <Badge tone="success">Final</Badge>
                      ) : item.summary.completeCount === item.summary.learnerCount &&
                        item.summary.learnerCount > 0 ? (
                        <Badge tone="blue">Ready</Badge>
                      ) : (
                        <Badge tone="warning">Incomplete</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <div className="grid grid-3 mt-4">
        <Card>
          <CardHead title="Top learners" subtitle="By overall position." />
          <div className="stack-sm">
            {learnerRows.slice(0, 5).map((row) => (
              <div className="row-between" key={row.learner.id}>
                <span className="small">{row.learner.fullName}</span>
                <Badge tone="blue">
                  #{row.result?.finalPosition ?? row.result?.provisionalPosition ?? '—'} ·{' '}
                  {formatNumber(row.result?.average)}
                </Badge>
              </div>
            ))}
            {learnerRows.length === 0 ? <p className="muted small">No learners yet.</p> : null}
          </div>
        </Card>
        <Card>
          <CardHead
            title={threshold === null ? 'Learners needing attention' : 'Below the pass threshold'}
            subtitle={
              threshold === null
                ? 'Lowest averages. No diagnosis is implied.'
                : `Average below ${threshold}.`
            }
          />
          <div className="stack-sm">
            {supportLearners.length === 0 ? (
              <p className="muted small">No learner is below the configured threshold.</p>
            ) : (
              supportLearners.map((row) => (
                <div className="row-between" key={row.learner.id}>
                  <span className="small">{row.learner.fullName}</span>
                  <span className="muted small">{formatNumber(row.result?.average)}</span>
                </div>
              ))
            )}
          </div>
        </Card>
        <Card>
          <CardHead title="Historical comparison" subtitle="Only real, available term data." />
          {historical.length >= 2 ? (
            <BarChart
              data={historical.map((item) => ({ label: item.label, value: item.value }))}
              max={100}
              format={(value) => formatNumber(value)}
            />
          ) : (
            <p className="muted small">
              Not enough historical results to compare terms. Create or import another term first;
              MaSBA will not invent a time series.
            </p>
          )}
        </Card>
      </div>
      <Card className="mt-4">
        <CardHead
          title="Learner performance"
          subtitle="Positions, strongest and weakest subject, and individual breakdown."
          actions={
            <select
              className="select"
              style={{ width: 230 }}
              value={selectedLearner?.learner.id ?? ''}
              onChange={(event) => setLearnerId(event.target.value)}
              aria-label="Choose a learner for the breakdown"
            >
              {learnerRows.map((row) => (
                <option key={row.learner.id} value={row.learner.id}>
                  {row.learner.fullName}
                </option>
              ))}
            </select>
          }
        />
        <div className="grid grid-2">
          <div className="table-wrap" tabIndex={0} style={{ maxHeight: 360 }}>
            <table className="table">
              <thead>
                <tr>
                  <th className="num">Pos</th>
                  <th>Learner</th>
                  <th className="num">Avg</th>
                  <th>Strongest</th>
                  <th>Weakest</th>
                </tr>
              </thead>
              <tbody>
                {learnerRows.map((row) => (
                  <tr key={row.learner.id}>
                    <td className="num">
                      {row.result?.finalPosition ?? row.result?.provisionalPosition ?? '—'}
                    </td>
                    <td className="name">{row.learner.fullName}</td>
                    <td className="num">{formatNumber(row.result?.average)}</td>
                    <td className="small">
                      {row.strongest
                        ? `${row.strongest.subject.name} (${formatNumber(row.strongest.percentage)}%)`
                        : '—'}
                    </td>
                    <td className="small">
                      {row.weakest
                        ? `${row.weakest.subject.name} (${formatNumber(row.weakest.percentage)}%)`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h3 style={{ fontSize: 14, marginBottom: 10 }}>
              {selectedLearner?.learner.fullName ?? 'Choose a learner'}
            </h3>
            <BarChart
              data={selectedSubjectBreakdown.map((item) => ({
                label: item.label,
                value: item.value,
              }))}
              max={100}
              format={(value) => `${formatNumber(value)}%`}
            />
            {selectedLearner?.result && !selectedLearner.result.complete ? (
              <p className="hint mt-3">
                This learner has {selectedLearner.result.missingSubjectIds.length} incomplete
                subject result(s). Their overall position is provisional.
              </p>
            ) : null}
          </div>
        </div>
      </Card>
    </>
  );
}

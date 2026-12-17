import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Lock } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead } from '../components/ui';
import { useClassDashboard } from '../app/useClassDashboard';
import { computeOverallResults, computeSubjectResults } from '../domain/assessment';
import { overallGateMessage } from '../domain/subjectStatus';
import { mean } from '../domain/ranking';
import { formatPercent } from '../lib/format';

export function OverallPerformancePage() {
  const { state, context, overviews, gate } = useClassDashboard();
  const { workspace } = state;
  const classId = context.cls?.id ?? '';
  const overall = useMemo(
    () => (classId ? computeOverallResults(workspace, classId) : null),
    [workspace, classId],
  );
  const subjectStats = useMemo(
    () =>
      overviews.map((item) => {
        const results = computeSubjectResults(workspace, item.subject.id);
        const percentages = results
          .map((result) => result.percentage)
          .filter((value): value is number => value !== null);
        return {
          overview: item,
          average: mean(percentages),
          completeLearners: results.filter((result) => result.complete).length,
          learners: results.length,
        };
      }),
    [overviews, workspace],
  );
  if (!context.cls) return null;
  const finalization = workspace.finalizations[`final_overall_${context.cls.id}`];
  const isFinal = Boolean(finalization && !finalization.reopenedAt);

  if (!gate.available) {
    return (
      <>
        <PageHeader
          title="Overall class performance"
          subtitle={`${context.cls.name} · ${context.term?.name ?? 'No term'}`}
          actions={
            <Link className="btn" to="/subjects">
              Back to My subjects
            </Link>
          }
        />
        <Card>
          <CardHead
            title="Not available yet"
            subtitle="Every required subject must submit its results first."
            actions={<Badge tone="warning">Waiting</Badge>}
          />
          <div className="attention-callout" role="status">
            <div>
              <strong>
                <Lock size={14} /> {overallGateMessage(gate)}
              </strong>
              {gate.waitingFor.length > 0 ? (
                <p className="small">Waiting for: {gate.waitingFor.join(', ')}.</p>
              ) : null}
              {overviews.some((item) =>
                ['not_started', 'marks_in_progress', 'needs_correction'].includes(item.state),
              ) ? (
                <p className="small">
                  Marks still needed in:{' '}
                  {overviews
                    .filter((item) =>
                      ['not_started', 'marks_in_progress', 'needs_correction'].includes(item.state),
                    )
                    .map((item) => item.subject.name)
                    .join(', ')}
                  .
                </p>
              ) : null}
            </div>
          </div>
          <p className="hint mt-3">
            Marks being complete is not enough on its own. Each subject teacher, or the Class
            Teacher uploading on their behalf, must submit the subject results.
          </p>
        </Card>
      </>
    );
  }

  const learnerById = new Map(context.learners.map((learner) => [learner.id, learner]));
  const ranked = [...(overall?.results ?? [])].sort(
    (a, b) =>
      (a.finalPosition ?? a.provisionalPosition ?? Number.MAX_SAFE_INTEGER) -
        (b.finalPosition ?? b.provisionalPosition ?? Number.MAX_SAFE_INTEGER) ||
      (b.average ?? -1) - (a.average ?? -1),
  );
  const averages = ranked
    .map((result) => result.average)
    .filter((value): value is number => value !== null);
  const classAverage = mean(averages);
  const bands = [
    { label: '80–100%', test: (value: number) => value >= 80 },
    { label: '60–79%', test: (value: number) => value >= 60 && value < 80 },
    { label: '40–59%', test: (value: number) => value >= 40 && value < 60 },
    { label: 'Below 40%', test: (value: number) => value < 40 },
  ].map((band) => ({
    ...band,
    count: averages.filter((value) => band.test(value)).length,
  }));

  return (
    <>
      <PageHeader
        title="Overall class performance"
        subtitle={`${context.cls.name} · all ${overviews.length} required subjects have submitted results`}
        actions={
          <Link className="btn" to="/subjects">
            Back to My subjects
          </Link>
        }
      />
      <div className="sync-banner warning" role="status">
        <div>
          <BarChart3 size={15} />{' '}
          {isFinal ? (
            <>
              <strong>Final overall positions.</strong> An authoritative overall finalization record
              confirms these positions are final.
            </>
          ) : (
            <>
              <strong>Provisional overall positions.</strong> All required subjects are submitted,
              so you can view consolidated performance. Positions become final only after the Class
              Teacher finalizes overall results.
            </>
          )}
        </div>
        <Badge tone={isFinal ? 'success' : 'warning'}>
          {isFinal ? 'Final overall positions' : 'Provisional positions'}
        </Badge>
      </div>

      <div className="kpi-grid mt-4">
        <div className="kpi">
          <div className="kpi-label">Required subjects</div>
          <div className="kpi-value">{overviews.length}</div>
          <div className="kpi-note">All submitted</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Learners</div>
          <div className="kpi-value">{context.learners.length}</div>
          <div className="kpi-note">Active learners</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Class average</div>
          <div className="kpi-value">
            {classAverage === null ? '—' : formatPercent(classAverage / 100)}
          </div>
          <div className="kpi-note">
            {overviews.length} subject{overviews.length === 1 ? '' : 's'} included
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Positions</div>
          <div className="kpi-value">{isFinal ? 'Final' : 'Provisional'}</div>
          <div className="kpi-note">Overall positions</div>
        </div>
      </div>

      <div className="grid grid-2 mt-4">
        <Card>
          <CardHead
            title="Learner positions"
            subtitle="Read-only consolidated view. Final only when overall finalization confirms it."
          />
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th className="num">Pos</th>
                  <th>Learner</th>
                  <th className="num">Average</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((result) => {
                  const learner = learnerById.get(result.learnerId);
                  return (
                    <tr key={result.learnerId}>
                      <td className="num">
                        {isFinal
                          ? (result.finalPosition ?? '—')
                          : (result.provisionalPosition ?? '—')}
                      </td>
                      <td className="name">{learner?.fullName ?? 'Unknown learner'}</td>
                      <td className="num">
                        {result.average === null ? '—' : `${result.average.toFixed(1)}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="stack">
          <Card>
            <CardHead
              title="Subject comparison"
              subtitle="Average percentage per subject and submission status."
            />
            <div className="table-wrap" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Teacher</th>
                    <th className="num">Average</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {subjectStats.map((stat) => (
                    <tr key={stat.overview.subject.id}>
                      <td className="name">{stat.overview.subject.name}</td>
                      <td>
                        {stat.overview.teacherNames.length
                          ? stat.overview.teacherNames.join(', ')
                          : '—'}
                      </td>
                      <td className="num">
                        {stat.average === null ? '—' : `${stat.average.toFixed(1)}%`}
                      </td>
                      <td>
                        <Badge tone={stat.overview.tone}>{stat.overview.statusLabel}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card>
            <CardHead
              title="Score distribution"
              subtitle="Based on each learner's overall average. These bands are informational, not pass or fail grades."
            />
            <div className="stack-sm">
              {bands.map((band) => (
                <div className="row-between" key={band.label}>
                  <span>{band.label}</span>
                  <span>
                    <strong>{band.count}</strong> learner{band.count === 1 ? '' : 's'}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

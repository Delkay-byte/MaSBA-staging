import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Brain, HeartHandshake, TrendingDown, TrendingUp, Users } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Progress } from '../components/ui';
import { BarChart, DistributionChart, Donut } from '../components/charts';
import { useActiveContext } from '../app/selectors';
import {
  assessmentQuality,
  atRiskLearners,
  classSubjectAnalysis,
  genderAnalysis,
  learnerProfile,
  performanceTrends,
} from '../domain/advancedAnalytics';
import { computeClassSummary } from '../domain/assessment';
import { acknowledgeRiskIndicator } from '../data/actions';
import { formatNumber, formatPercent } from '../lib/format';
import { useWorkspaceState, useWorkspaceStore } from '../app/hooks';
import { useToast } from '../app/hooks';
type View =
  | 'overview'
  | 'gender'
  | 'subjects'
  | 'learners'
  | 'strengths'
  | 'at-risk'
  | 'interventions'
  | 'trends'
  | 'quality';
const VIEWS: [View, string][] = [
  ['overview', 'Class overview'],
  ['gender', 'Gender analysis'],
  ['subjects', 'Subject performance'],
  ['learners', 'Learner performance'],
  ['strengths', 'Strengths & weaknesses'],
  ['at-risk', 'At-risk learners'],
  ['interventions', 'Interventions'],
  ['trends', 'Performance trends'],
  ['quality', 'Assessment quality'],
];
export function IntelligencePage() {
  const { workspace } = useWorkspaceState();
  const store = useWorkspaceStore();
  const toast = useToast();
  const context = useActiveContext();
  const [view, setView] = useState<View>('overview');
  const [learnerId, setLearnerId] = useState('');
  const [genderFilter, setGenderFilter] = useState<'all' | 'boy' | 'girl' | 'unspecified'>('all');
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | 'strength' | 'developing' | 'support' | 'incomplete'
  >('all');
  const [riskNotes, setRiskNotes] = useState<Record<string, string>>({});
  const classId = context.cls?.id ?? null;
  const gender = useMemo(
    () => (classId ? genderAnalysis(workspace, classId) : null),
    [workspace, classId],
  );
  const subjects = useMemo(
    () => (classId ? classSubjectAnalysis(workspace, classId) : null),
    [workspace, classId],
  );
  const trends = useMemo(
    () => (classId ? performanceTrends(workspace, classId) : null),
    [workspace, classId],
  );
  const atRisk = useMemo(
    () => (classId ? atRiskLearners(workspace, classId) : null),
    [workspace, classId],
  );
  const quality = useMemo(
    () => (classId ? assessmentQuality(workspace, classId) : null),
    [workspace, classId],
  );
  const summary = useMemo(
    () => (classId ? computeClassSummary(workspace, classId) : null),
    [workspace, classId],
  );
  const selectedLearnerId = learnerId || context.learners[0]?.id || '';
  const profile = useMemo(
    () =>
      classId && selectedLearnerId ? learnerProfile(workspace, classId, selectedLearnerId) : null,
    [workspace, classId, selectedLearnerId],
  );
  if (!context.cls || !classId) {
    return (
      <>
        <PageHeader title="Intelligence" subtitle="Academic analysis from your own records." />
        <EmptyState
          icon={<Brain size={22} />}
          title="No class selected"
          description="Select a class to see gender analysis, learner profiles, trends and assessment quality."
          action={
            <Link className="btn btn-primary" to="/classes">
              Set up a class
            </Link>
          }
        />
      </>
    );
  }
  const filteredLearners = context.learners.filter(
    (learner) =>
      genderFilter === 'all' ||
      (genderFilter === 'unspecified'
        ? !learner.gender || learner.gender === 'unspecified'
        : learner.gender === genderFilter),
  );
  return (
    <>
      <PageHeader
        title="Intelligence"
        subtitle={`${context.cls.name} · ${context.term?.name ?? 'No term'}. Every number comes from recorded results.`}
        actions={
          <>
            <Link className="btn" to="/interventions">
              <HeartHandshake size={15} /> Interventions
            </Link>
            <Link className="btn" to="/analytics">
              <TrendingUp size={15} /> Basic analytics
            </Link>
          </>
        }
      />
      <div
        data-tour="intelligence-tabs"
        className="segmented"
        role="tablist"
        aria-label="Intelligence view"
        style={{ marginBottom: 16 }}
      >
        {VIEWS.map(([value, label]) => (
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
      <div className="row" style={{ marginBottom: 16 }}>
        <select
          className="select"
          style={{ width: 190 }}
          value={genderFilter}
          onChange={(event) => setGenderFilter(event.target.value as typeof genderFilter)}
          aria-label="Filter learners by gender"
        >
          <option value="all">All genders</option>
          <option value="boy">Boys</option>
          <option value="girl">Girls</option>
          <option value="unspecified">Not recorded</option>
        </select>
        <select
          className="select"
          style={{ width: 210 }}
          value={categoryFilter}
          onChange={(event) => setCategoryFilter(event.target.value as typeof categoryFilter)}
          aria-label="Filter by performance category"
        >
          <option value="all">All performance categories</option>
          <option value="strength">Strength</option>
          <option value="developing">Developing</option>
          <option value="support">Needs support</option>
          <option value="incomplete">Incomplete</option>
        </select>
        <span className="hint">
          Filters apply to the learner and strength lists. Gender is never inferred.
        </span>
      </div>
      {view === 'overview' && summary && subjects ? (
        <>
          <div className="kpi-grid">
            <div className="kpi">
              <span className="kpi-icon">
                <Brain size={18} />
              </span>
              <div>
                <div className="kpi-value">{formatNumber(summary.average)}</div>
                <div className="kpi-label">Class average</div>
                <div className="kpi-note">Overall average of available results</div>
              </div>
            </div>
            <div className="kpi">
              <span className="kpi-icon">
                <Users size={18} />
              </span>
              <div>
                <div className="kpi-value">
                  {summary.completeLearners}/{summary.learnerCount}
                </div>
                <div className="kpi-label">Learners complete</div>
                <div className="kpi-note">{summary.incompleteLearners} incomplete</div>
              </div>
            </div>
            <div className="kpi">
              <span className="kpi-icon">
                <TrendingUp size={18} />
              </span>
              <div>
                <div className="kpi-value" style={{ fontSize: 18 }}>
                  {subjects.strongest?.subjectName ?? '—'}
                </div>
                <div className="kpi-label">Strongest subject</div>
                <div className="kpi-note">Average {formatNumber(subjects.strongest?.average)}</div>
              </div>
            </div>
            <div className="kpi">
              <span className="kpi-icon">
                <TrendingDown size={18} />
              </span>
              <div>
                <div className="kpi-value" style={{ fontSize: 18 }}>
                  {subjects.weakest?.subjectName ?? '—'}
                </div>
                <div className="kpi-label">Subject needing most support</div>
                <div className="kpi-note">Average {formatNumber(subjects.weakest?.average)}</div>
              </div>
            </div>
            <div className="kpi">
              <span className="kpi-icon">
                <HeartHandshake size={18} />
              </span>
              <div>
                <div className="kpi-value">{atRisk?.learners.length ?? 0}</div>
                <div className="kpi-label">Learners with indicators</div>
                <div className="kpi-note">Rule-based, not diagnoses</div>
              </div>
            </div>
          </div>
          <div className="grid grid-2 mt-4">
            <Card>
              <CardHead title="Subject averages" subtitle="Complete results, normalized to 100." />
              <BarChart
                data={subjects.subjects
                  .filter((row) => row.average !== null)
                  .map((row) => ({
                    label: row.subjectName,
                    value: row.average ?? 0,
                  }))}
                max={100}
                format={(value) => formatNumber(value)}
              />
            </Card>
            <Card>
              <CardHead title="Completion" subtitle="Marks entered against required marks." />
              <div className="row" style={{ justifyContent: 'space-around' }}>
                <Donut
                  value={summary.completeLearners}
                  total={Math.max(summary.learnerCount, 1)}
                  label="Learners complete"
                />
                <Donut
                  value={summary.learnerCount - summary.incompleteLearners}
                  total={Math.max(summary.learnerCount, 1)}
                  label="Overall ready"
                />
              </div>
              <div className="stack-sm mt-4">
                <div className="row-between small">
                  <span className="muted">Pass rate</span>
                  <span>
                    {workspace.settings.passThreshold === null
                      ? 'Not configured'
                      : formatPercent(summary.passRate)}
                  </span>
                </div>
                <Progress
                  value={summary.learnerCount ? summary.completeLearners / summary.learnerCount : 0}
                  label="Completion"
                />
              </div>
            </Card>
          </div>
        </>
      ) : null}
      {view === 'gender' && gender ? (
        <div className="grid grid-2">
          <Card>
            <CardHead title="Boys vs girls" subtitle="Descriptive comparison with sample sizes." />
            <div className="table-wrap" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Group</th>
                    <th className="num">Learners</th>
                    <th className="num">With results</th>
                    <th className="num">Average</th>
                    <th className="num">Highest</th>
                    <th className="num">Lowest</th>
                    <th className="num">Support</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['Boys', gender.boys],
                      ['Girls', gender.girls],
                    ] as const
                  ).map(([label, group]) => (
                    <tr key={label}>
                      <td className="name">{label}</td>
                      <td className="num">{group.count}</td>
                      <td className="num">{group.withResults}</td>
                      <td className="num">{formatNumber(group.average)}</td>
                      <td className="num">{formatNumber(group.highest)}</td>
                      <td className="num">{formatNumber(group.lowest)}</td>
                      <td className="num">{group.needingSupport}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {gender.boys.withResults < 3 || gender.girls.withResults < 3 ? (
              <p className="hint mt-2">
                One or both groups have fewer than 3 learners with results. Treat these averages as
                descriptive only.
              </p>
            ) : null}
            {gender.unspecified.count > 0 ? (
              <p className="hint mt-2">
                {gender.unspecified.count} learner(s) need correction:{' '}
                {gender.unspecified.learners.map((item) => item.fullName).join(', ')}.{' '}
                {gender.unspecified.note}
              </p>
            ) : null}
            <p className="hint">{gender.note}</p>
          </Card>
          <Card>
            <CardHead title="Score distribution" subtitle="Overall averages by group." />
            <div className="stack">
              <div>
                <strong className="small">Boys</strong>
                <DistributionChart
                  data={gender.boys.distribution.map((row) => ({
                    label: row.label,
                    value: row.count,
                  }))}
                  format={(value) => String(value)}
                />
              </div>
              <div>
                <strong className="small">Girls</strong>
                <DistributionChart
                  data={gender.girls.distribution.map((row) => ({
                    label: row.label,
                    value: row.count,
                  }))}
                  format={(value) => String(value)}
                />
              </div>
            </div>
          </Card>
          <Card className="span-2">
            <CardHead
              title="Subject comparison"
              subtitle="Average percentage with the number of learners in each group."
            />
            <div className="table-wrap" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th className="num">Boys average</th>
                    <th className="num">Boys n</th>
                    <th className="num">Girls average</th>
                    <th className="num">Girls n</th>
                    <th className="num">Difference</th>
                  </tr>
                </thead>
                <tbody>
                  {gender.subjectComparisons.map((row) => (
                    <tr key={row.subjectId}>
                      <td className="name">{row.subjectName}</td>
                      <td className="num">{formatNumber(row.boys.average)}</td>
                      <td className="num">{row.boys.count}</td>
                      <td className="num">{formatNumber(row.girls.average)}</td>
                      <td className="num">{row.girls.count}</td>
                      <td className="num">
                        {row.boys.count >= 3 && row.girls.count >= 3
                          ? formatNumber((row.boys.average ?? 0) - (row.girls.average ?? 0))
                          : 'Small sample'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint mt-2">
              Differences are shown only when each group has at least 3 learners with complete
              results. Small groups can still vary by chance. No causal conclusion is drawn.
            </p>
          </Card>
          <Card className="span-2">
            <CardHead title="Across terms" subtitle="Only real term snapshots are compared." />
            {'insufficient' in gender.termComparison ? (
              <p className="muted small">{gender.termComparison.reason}</p>
            ) : (
              <div className="table-wrap" tabIndex={0}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Term</th>
                      <th>Class</th>
                      <th className="num">Boys average</th>
                      <th className="num">Boys n</th>
                      <th className="num">Girls average</th>
                      <th className="num">Girls n</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gender.termComparison.map((row) => (
                      <tr key={`${row.termId}-${row.className}`}>
                        <td>{row.termName}</td>
                        <td>{row.className}</td>
                        <td className="num">{formatNumber(row.boysAverage)}</td>
                        <td className="num">{row.boysCount}</td>
                        <td className="num">{formatNumber(row.girlsAverage)}</td>
                        <td className="num">{row.girlsCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}
      {view === 'subjects' && subjects ? (
        <Card>
          <CardHead
            title="Subject performance"
            subtitle="Averages, spread, support and completion per subject."
            actions={
              <Badge tone="blue">
                Strongest {subjects.strongest?.subjectName ?? '—'} · Weakest{' '}
                {subjects.weakest?.subjectName ?? '—'}
              </Badge>
            }
          />
          <BarChart
            data={subjects.subjects
              .filter((row) => row.average !== null)
              .map((row) => ({
                label: row.subjectName,
                value: row.average ?? 0,
              }))}
            max={100}
            format={(value) => formatNumber(value)}
          />
          <div className="table-wrap mt-4" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th className="num">Average</th>
                  <th className="num">Median</th>
                  <th className="num">High</th>
                  <th className="num">Low</th>
                  <th className="num">Support</th>
                  <th className="num">Excelling</th>
                  <th className="num">Complete</th>
                </tr>
              </thead>
              <tbody>
                {subjects.subjects.map((row) => (
                  <tr key={row.subjectId}>
                    <td className="name">{row.subjectName}</td>
                    <td className="num">{formatNumber(row.average)}</td>
                    <td className="num">{formatNumber(row.median)}</td>
                    <td className="num">{formatNumber(row.highest)}</td>
                    <td className="num">{formatNumber(row.lowest)}</td>
                    <td className="num">{row.needingSupport}</td>
                    <td className="num">{row.excelling}</td>
                    <td className="num">
                      {row.completeCount}/{row.learnerCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint mt-2">{subjects.note}</p>
        </Card>
      ) : null}
      {view === 'learners' ? (
        <Card>
          <CardHead
            title="Learner performance profile"
            subtitle="Strengths, support needs, history and teacher notes."
            actions={
              <select
                className="select"
                style={{ width: 240 }}
                value={selectedLearnerId}
                onChange={(event) => setLearnerId(event.target.value)}
                aria-label="Choose learner"
              >
                {filteredLearners.map((learner) => (
                  <option key={learner.id} value={learner.id}>
                    {learner.fullName}
                  </option>
                ))}
              </select>
            }
          />
          {profile ? (
            <div className="stack">
              <div className="row-between">
                <div>
                  <h3 style={{ fontSize: 20 }}>{profile.learner.fullName}</h3>
                  <p className="muted small">
                    Overall average {formatNumber(profile.overall?.average)} · Position{' '}
                    {profile.overall?.finalPosition ?? profile.overall?.provisionalPosition ?? '—'}
                    {profile.overallPositionAvailable ? '' : ' (provisional or unavailable)'} ·{' '}
                    {profile.missingMarks} missing mark(s)
                  </p>
                </div>
                {profile.changeFromPrevious !== null ? (
                  <Badge tone={profile.changeFromPrevious >= 0 ? 'success' : 'warning'}>
                    {profile.changeFromPrevious >= 0 ? '+' : ''}
                    {formatNumber(profile.changeFromPrevious)} vs previous term
                  </Badge>
                ) : null}
              </div>
              <div className="grid grid-2">
                <div>
                  <strong className="small">Strengths</strong>
                  <div className="stack-sm mt-2">
                    {profile.strengths.length === 0 ? (
                      <p className="muted small">No subject is above the strength threshold.</p>
                    ) : (
                      profile.strengths.map((row) => (
                        <div key={row.subjectId}>
                          <div className="row-between small">
                            <span>{row.subjectName}</span>
                            <span>{formatNumber(row.percentage)}%</span>
                          </div>
                          <p className="hint">{row.reason}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div>
                  <strong className="small">Areas needing support</strong>
                  <div className="stack-sm mt-2">
                    {profile.support.length === 0 ? (
                      <p className="muted small">No subject is below the support threshold.</p>
                    ) : (
                      profile.support.map((row) => (
                        <div key={row.subjectId}>
                          <div className="row-between small">
                            <span>{row.subjectName}</span>
                            <span>{formatNumber(row.percentage)}%</span>
                          </div>
                          <p className="hint">{row.reason}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
              <div className="table-wrap" tabIndex={0}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th className="num">Score</th>
                      <th className="num">Class avg</th>
                      <th className="num">Difference</th>
                      <th className="num">Position</th>
                      <th>Classification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.subjects.map((row) => (
                      <tr key={row.subjectId}>
                        <td className="name">{row.subjectName}</td>
                        <td className="num">{formatNumber(row.percentage)}</td>
                        <td className="num">{formatNumber(row.classAverage)}</td>
                        <td className="num">{formatNumber(row.differenceFromClass)}</td>
                        <td className="num">{row.position ?? '—'}</td>
                        <td>
                          <Badge
                            tone={
                              row.classification === 'strength'
                                ? 'success'
                                : row.classification === 'support'
                                  ? 'warning'
                                  : row.classification === 'incomplete'
                                    ? 'danger'
                                    : 'default'
                            }
                          >
                            {row.classification}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {'insufficient' in profile.history ? (
                <p className="muted small">{profile.history.reason}</p>
              ) : (
                <div>
                  <strong className="small">Term history</strong>
                  <div className="stack-sm mt-2">
                    {profile.history.map((row) => (
                      <div className="row-between small" key={`${row.classId}-${row.termId}`}>
                        <span>
                          {row.termName} · {row.className}
                        </span>
                        <span>
                          {formatNumber(row.average)}% · position {row.position ?? '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="grid grid-2">
                <div>
                  <strong className="small">Observations</strong>
                  {profile.observations.length === 0 ? (
                    <p className="muted small mt-2">No observations recorded.</p>
                  ) : (
                    profile.observations.map((row) => (
                      <p className="small" key={row.id}>
                        {row.note}
                      </p>
                    ))
                  )}
                </div>
                <div>
                  <strong className="small">Interventions</strong>
                  {profile.interventions.length === 0 ? (
                    <p className="muted small mt-2">No interventions recorded.</p>
                  ) : (
                    profile.interventions.map((row) => (
                      <p className="small" key={row.id}>
                        {row.topic} · {row.status} · {row.improvementStatus}
                      </p>
                    ))
                  )}
                  <Link className="btn btn-sm mt-2" to="/interventions">
                    Open intervention register
                  </Link>
                </div>
              </div>
              <p className="hint">{profile.note}</p>
            </div>
          ) : (
            <p className="muted">Choose a learner.</p>
          )}
        </Card>
      ) : null}
      {view === 'strengths' ? (
        <Card>
          <CardHead
            title="Strengths and weaknesses"
            subtitle="Classifications use configured thresholds, not fixed ability labels."
          />
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Learner</th>
                  <th className="num">Strengths</th>
                  <th className="num">Developing</th>
                  <th className="num">Support</th>
                  <th className="num">Incomplete</th>
                </tr>
              </thead>
              <tbody>
                {filteredLearners.map((learner) => {
                  const row = learnerProfile(workspace, classId, learner.id);
                  if (!row) return null;
                  const counts = {
                    strength: row.subjects.filter((item) => item.classification === 'strength')
                      .length,
                    developing: row.subjects.filter((item) => item.classification === 'developing')
                      .length,
                    support: row.subjects.filter((item) => item.classification === 'support')
                      .length,
                    incomplete: row.subjects.filter((item) => item.classification === 'incomplete')
                      .length,
                  };
                  const selectedCount = categoryFilter === 'all' ? 1 : counts[categoryFilter];
                  if (selectedCount === 0) return null;
                  return (
                    <tr key={learner.id}>
                      <td className="name">{learner.fullName}</td>
                      <td className="num">{counts.strength}</td>
                      <td className="num">{counts.developing}</td>
                      <td className="num">{counts.support}</td>
                      <td className="num">{counts.incomplete}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
      {view === 'at-risk' && atRisk ? (
        <Card>
          <CardHead
            title="At-risk learners"
            subtitle="Each indicator shows the exact evidence that triggered it."
            actions={<Badge tone="warning">{atRisk.learners.length}</Badge>}
          />
          {atRisk.learners.length === 0 ? (
            <p className="muted small">No learner currently triggers an indicator.</p>
          ) : (
            <div className="stack">
              {atRisk.learners.map((row) => (
                <div className="card flat" key={row.learnerId}>
                  <div className="row-between">
                    <strong>{row.learnerName}</strong>
                    <span className="muted small">Average {formatNumber(row.average)}</span>
                  </div>
                  <div className="stack-sm mt-2">
                    {row.indicators.map((indicator) => {
                      const key = `${row.learnerId}:${indicator.key}`;
                      return (
                        <div key={indicator.key}>
                          <div className="row-between small">
                            <span>
                              <strong>{indicator.label}</strong> · {indicator.evidence}
                            </span>
                            <Badge
                              tone={
                                indicator.acknowledgement === 'acknowledged'
                                  ? 'success'
                                  : indicator.acknowledgement === 'follow-up'
                                    ? 'blue'
                                    : indicator.acknowledgement === 'dismissed'
                                      ? 'default'
                                      : 'warning'
                              }
                            >
                              {indicator.acknowledgement}
                            </Badge>
                          </div>
                          <div className="row mt-2">
                            <input
                              className="input"
                              placeholder="Note (optional)"
                              value={riskNotes[key] ?? indicator.note}
                              onChange={(event) =>
                                setRiskNotes((current) => ({
                                  ...current,
                                  [key]: event.target.value,
                                }))
                              }
                              aria-label={`Note for ${indicator.label}`}
                            />
                            {(['acknowledged', 'follow-up', 'dismissed'] as const).map((status) => (
                              <button
                                key={status}
                                className="btn btn-sm"
                                onClick={() => {
                                  store.update((current) =>
                                    acknowledgeRiskIndicator(current, {
                                      classId,
                                      learnerId: row.learnerId,
                                      indicatorKey: indicator.key,
                                      status,
                                      note: riskNotes[key] ?? indicator.note,
                                    }),
                                  );
                                  toast(`Indicator ${status}.`, 'success');
                                }}
                                type="button"
                              >
                                {status}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="hint mt-2">{atRisk.note}</p>
        </Card>
      ) : null}
      {view === 'interventions' ? (
        <Card>
          <CardHead
            title="Intervention register"
            subtitle="Pending, overdue and completed support actions."
            actions={
              <Link className="btn btn-sm" to="/interventions">
                Open register
              </Link>
            }
          />
          <div className="row" style={{ marginBottom: 12 }}>
            {[
              [
                'Pending',
                workspace.interventions.filter(
                  (row) =>
                    row.classId === classId &&
                    (row.status === 'planned' || row.status === 'in-progress'),
                ).length,
              ],
              [
                'Overdue',
                workspace.interventions.filter(
                  (row) =>
                    row.classId === classId &&
                    row.followUpAt.slice(0, 10) < new Date().toISOString().slice(0, 10) &&
                    row.status !== 'completed',
                ).length,
              ],
              [
                'Completed',
                workspace.interventions.filter(
                  (row) => row.classId === classId && row.status === 'completed',
                ).length,
              ],
              [
                'Improved',
                workspace.interventions.filter(
                  (row) => row.classId === classId && row.improvementStatus === 'improved',
                ).length,
              ],
            ].map(([label, value]) => (
              <Badge key={String(label)} tone="blue">
                {label}: {value}
              </Badge>
            ))}
          </div>
          {workspace.interventions.filter((row) => row.classId === classId).length === 0 ? (
            <p className="muted small">No interventions recorded yet.</p>
          ) : (
            <div className="stack-sm">
              {workspace.interventions
                .filter((row) => row.classId === classId)
                .sort((a, b) => a.followUpAt.localeCompare(b.followUpAt))
                .map((row) => (
                  <div className="row-between small" key={row.id}>
                    <span>
                      {row.topic} ·{' '}
                      {context.learners.find((learner) => learner.id === row.learnerId)?.fullName ??
                        row.groupLabel ??
                        'Learner'}
                    </span>
                    <span className="muted">
                      {row.status} · follow-up {row.followUpAt}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </Card>
      ) : null}
      {view === 'trends' && trends ? (
        <Card>
          <CardHead
            title="Performance trends"
            subtitle="Actual score changes across terms, alongside position changes."
          />
          {trends.insufficient ? (
            <EmptyState
              icon={<TrendingUp size={22} />}
              title="Not enough history yet"
              description={trends.reason}
            />
          ) : (
            <div className="grid grid-2">
              <div>
                <strong className="small">Improving</strong>
                <div className="stack-sm mt-2">
                  {trends.improving.length === 0 ? (
                    <p className="muted small">No improving learner with comparable results.</p>
                  ) : (
                    trends.improving.map((row) => (
                      <div className="row-between small" key={row.learnerId}>
                        <span>{row.learnerName}</span>
                        <span>
                          +{formatNumber(row.scoreChange)} points · position{' '}
                          {row.positionChange === null
                            ? 'not comparable'
                            : row.positionChange > 0
                              ? `up ${row.positionChange}`
                              : `down ${Math.abs(row.positionChange)}`}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <div>
                <strong className="small">Declining</strong>
                <div className="stack-sm mt-2">
                  {trends.declining.length === 0 ? (
                    <p className="muted small">No declining learner with comparable results.</p>
                  ) : (
                    trends.declining.map((row) => (
                      <div className="row-between small" key={row.learnerId}>
                        <span>{row.learnerName}</span>
                        <span>
                          {formatNumber(row.scoreChange)} points · position{' '}
                          {row.positionChange === null
                            ? 'not comparable'
                            : row.positionChange > 0
                              ? `up ${row.positionChange}`
                              : `down ${Math.abs(row.positionChange)}`}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <p className="hint span-2">{trends.note}</p>
            </div>
          )}
        </Card>
      ) : null}
      {view === 'quality' && quality ? (
        <div className="grid grid-2">
          {quality.subjects.map((row) => (
            <Card key={row.subjectId}>
              <CardHead
                title={row.subjectName}
                subtitle={`${row.completeCount}/${row.learnerCount} complete · average ${formatNumber(row.average)} · median ${formatNumber(row.median)}`}
                actions={
                  row.unusuallyDifficult ? <Badge tone="warning">Unusually difficult</Badge> : null
                }
              />
              <DistributionChart
                data={row.distribution.map((bucket) => ({
                  label: bucket.label,
                  value: bucket.count,
                }))}
                format={(value) => String(value)}
              />
              <div className="row small" style={{ marginTop: 8 }}>
                <Badge>Below support: {formatPercent(row.belowThreshold)}</Badge>
                <Badge>Achieving target: {formatPercent(row.achievingTarget)}</Badge>
                <Badge>CA avg {formatNumber(row.caAverage)}</Badge>
                <Badge>Exam avg {formatNumber(row.examAverage)}</Badge>
                <Badge>CA − exam {formatNumber(row.caExamDifference)}</Badge>
              </div>
              <div className="stack-sm mt-3">
                {row.componentAnalysis.map((component) => (
                  <div key={component.componentId}>
                    <div className="row-between small">
                      <span>
                        {component.name} <span className="faint">/{component.max}</span>
                      </span>
                      <span>{formatNumber(component.averagePercentage)}%</span>
                    </div>
                    {component.averagePercentage !== null ? (
                      <Progress
                        value={component.averagePercentage / 100}
                        label={`${component.name} average`}
                      />
                    ) : (
                      <span className="faint small">No entered marks</span>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          ))}
          <Card className="span-2">
            <p className="hint">{quality.note}</p>
          </Card>
        </div>
      ) : null}
    </>
  );
}

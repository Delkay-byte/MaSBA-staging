import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Cloud,
  FileSpreadsheet,
  GraduationCap,
  Plus,
  Table2,
  Users,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, EmptyState, Progress } from '../components/ui';
import { BarChart, Donut } from '../components/charts';
import { useActiveContext } from '../app/selectors';
import { useWorkspaceState } from '../app/WorkspaceContext';
import {
  computeOverallResults,
  computeSubjectResults,
  computeSubjectSummary,
  subjectCompletion,
} from '../domain/assessment';
import { formatDateTime, formatNumber, formatPercent } from '../lib/format';
import { scoreDistribution } from '../domain/assessment';

export function OverviewPage() {
  const state = useWorkspaceState();
  const { workspace } = state;
  const context = useActiveContext();

  if (!context.cls) {
    return (
      <>
        <PageHeader
          title="Overview"
          subtitle="Set up your first class, or bring in your existing Excel workbook."
        />
        <EmptyState
          icon={<GraduationCap size={22} />}
          title="No class yet"
          description="Create an academic year, term and class, or import your existing workbook to build them automatically."
          action={
            <div className="row">
              <Link className="btn btn-primary" to="/classes">
                <Plus size={15} /> Set up a class
              </Link>
              <Link className="btn" to="/import">
                <FileSpreadsheet size={15} /> Import workbook
              </Link>
            </div>
          }
        />
      </>
    );
  }

  const classId = context.cls.id;
  const overall = computeOverallResults(workspace, classId);
  const subjectSummaries = context.subjects.map((subject) => ({
    subject,
    summary: computeSubjectSummary(workspace, subject.id),
    completion: subjectCompletion(workspace, subject.id),
    results: computeSubjectResults(workspace, subject.id),
  }));

  const totalRequired = subjectSummaries.reduce((sum, item) => sum + item.completion.required, 0);
  const totalEntered = subjectSummaries.reduce((sum, item) => sum + item.completion.entered, 0);
  const outstanding = subjectSummaries.reduce((sum, item) => sum + item.completion.outstanding, 0);

  const awaitingReview = subjectSummaries.filter(
    (item) =>
      item.results.length > 0 &&
      item.results.every((result) => result.complete) &&
      !workspace.finalizations[`final_subject_${item.subject.id}`],
  );

  const actionItems: {
    title: string;
    sub: string;
    to: string;
    tone: 'warning' | 'blue' | 'danger';
  }[] = [];
  const incompleteSubjects = subjectSummaries.filter((item) => item.completion.outstanding > 0);
  for (const item of incompleteSubjects.slice(0, 3)) {
    actionItems.push({
      title: `${item.completion.outstanding} mark${item.completion.outstanding === 1 ? '' : 's'} outstanding in ${item.subject.name}`,
      sub: `${item.completion.entered} of ${item.completion.required} entries complete.`,
      to: '/marks',
      tone: 'warning',
    });
  }
  for (const item of awaitingReview.slice(0, 2)) {
    actionItems.push({
      title: `Review and finalize ${item.subject.name}`,
      sub: 'All marks are complete for this subject.',
      to: '/results',
      tone: 'blue',
    });
  }
  if (!overall.finalReady) {
    const blocked = overall.blockingReason === 'fewer-than-two-subjects';
    actionItems.push({
      title: blocked ? 'Overall positions unavailable' : 'Overall positions are provisional',
      sub: blocked
        ? 'Results from other required subjects have not been supplied.'
        : `${overall.results.filter((r) => !r.complete).length} learner result(s) still incomplete.`,
      to: '/results',
      tone: 'warning',
    });
  }
  if (actionItems.length === 0) {
    actionItems.push({
      title: 'Everything reviewed',
      sub: 'No outstanding work for this class.',
      to: '/results',
      tone: 'blue',
    });
  }

  const overallAverages = overall.results
    .map((r) => r.average)
    .filter((value): value is number => value !== null);

  const kpis = [
    {
      label: 'Learners',
      value: String(context.learners.length),
      note: context.cls.name,
      icon: <Users size={18} />,
    },
    {
      label: 'Subjects',
      value: String(context.subjects.length),
      note: 'In this class',
      icon: <GraduationCap size={18} />,
    },
    {
      label: 'Marks entered',
      value: `${totalEntered}/${totalRequired}`,
      note: formatPercent(totalRequired ? totalEntered / totalRequired : 0),
      icon: <Table2 size={18} />,
    },
    {
      label: 'Outstanding marks',
      value: String(outstanding),
      note: outstanding ? 'Needs attention' : 'All entered',
      icon: <AlertTriangle size={18} />,
    },
    {
      label: 'Awaiting review',
      value: String(awaitingReview.length),
      note: 'Complete subjects',
      icon: <ClipboardList size={18} />,
    },
    {
      label: 'Storage',
      value: state.mode === 'google' ? 'Google Drive' : 'This device',
      note: state.lastSavedAt ? `Last save ${formatDateTime(state.lastSavedAt)}` : 'No save yet',
      icon: <Cloud size={18} />,
    },
  ];

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle={`${context.cls.name} · ${context.term?.name ?? 'No term'} · ${context.learners.length} learners`}
        actions={
          <>
            <Link className="btn" to="/import">
              <FileSpreadsheet size={15} /> Import
            </Link>
            <Link className="btn btn-primary" to="/marks">
              <Table2 size={15} /> Enter marks
            </Link>
          </>
        }
      />

      <div className="kpi-grid">
        {kpis.map((kpi) => (
          <div className="kpi" key={kpi.label}>
            <span className="kpi-icon">{kpi.icon}</span>
            <div>
              <div className="kpi-value">{kpi.value}</div>
              <div className="kpi-label">{kpi.label}</div>
              <div className="kpi-note">{kpi.note}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-3 mt-4">
        <Card className="span-2">
          <CardHead
            title="Action items"
            subtitle="What needs attention in this class right now."
            actions={
              <Badge tone={actionItems.length > 1 ? 'warning' : 'success'}>
                {actionItems.length}
              </Badge>
            }
          />
          <div className="action-list">
            {actionItems.map((item) => (
              <Link className="action-item" to={item.to} key={item.title}>
                <span className="action-icon">
                  {item.tone === 'warning' ? (
                    <AlertTriangle size={14} />
                  ) : (
                    <CheckCircle2 size={14} />
                  )}
                </span>
                <span style={{ flex: 1 }}>
                  <div className="action-title">{item.title}</div>
                  <div className="action-sub">{item.sub}</div>
                </span>
              </Link>
            ))}
          </div>
        </Card>

        <Card>
          <CardHead title="Quick actions" />
          <div className="quick-grid">
            <Link className="quick-action" to="/marks">
              <Table2 size={15} /> Enter marks
            </Link>
            <Link className="quick-action" to="/learners">
              <Users size={15} /> Manage learners
            </Link>
            <Link className="quick-action" to="/results">
              <ClipboardList size={15} /> View results
            </Link>
            <Link className="quick-action" to="/analytics">
              <BarChart3 size={15} /> Analytics
            </Link>
            <Link className="quick-action" to="/archives">
              <Cloud size={15} /> Backups
            </Link>
            <Link className="quick-action" to="/classes">
              <GraduationCap size={15} /> Academic terms
            </Link>
          </div>
        </Card>
      </div>

      <div className="grid grid-2 mt-4">
        <Card>
          <CardHead
            title="Class performance"
            subtitle="Average score per subject, available results only."
          />
          <BarChart
            data={subjectSummaries.map((item) => ({
              label: item.subject.name,
              value: item.summary.average ?? 0,
            }))}
            max={100}
            format={(value) => formatNumber(value)}
          />
          <div className="row-between mt-4">
            <span className="small muted">Overall average</span>
            <strong>
              {formatNumber(
                overallAverages.length
                  ? overallAverages.reduce((a, b) => a + b, 0) / overallAverages.length
                  : null,
              )}
            </strong>
          </div>
        </Card>

        <Card>
          <CardHead title="Completion" subtitle="Marks entered against required marks." />
          <div className="row" style={{ justifyContent: 'space-around' }}>
            <Donut value={totalEntered} total={totalRequired} label="Marks entered" />
            <Donut
              value={overall.results.filter((r) => r.complete).length}
              total={Math.max(overall.results.length, 1)}
              label="Learners complete"
            />
          </div>
          <div className="stack-sm mt-4">
            <div className="row-between small">
              <span className="muted">Completion rate</span>
              <span>{formatPercent(totalRequired ? totalEntered / totalRequired : 0)}</span>
            </div>
            <Progress
              value={totalRequired ? totalEntered / totalRequired : 0}
              label="Marks completion"
            />
          </div>
        </Card>
      </div>

      <div className="grid grid-2 mt-4">
        <Card>
          <CardHead title="Score distribution" subtitle="Overall averages across all learners." />
          <BarChartScoreDistribution scores={overallAverages} />
        </Card>

        <Card>
          <CardHead title="Subject performance" subtitle="Completion, average and highest score." />
          <div className="table-wrap" tabIndex={0} style={{ maxHeight: 320 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th className="num">Avg</th>
                  <th className="num">High</th>
                  <th className="num">Done</th>
                </tr>
              </thead>
              <tbody>
                {subjectSummaries.map((item) => (
                  <tr key={item.subject.id}>
                    <td className="name">{item.subject.name}</td>
                    <td className="num">{formatNumber(item.summary.average)}</td>
                    <td className="num">{formatNumber(item.summary.highest)}</td>
                    <td className="num">
                      {item.summary.completeCount}/{item.summary.learnerCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid grid-2 mt-4">
        <Card>
          <CardHead title="Recent activity" />
          <div className="stack-sm">
            {workspace.audits.length === 0 ? (
              <p className="muted small">No activity recorded yet.</p>
            ) : (
              workspace.audits.slice(0, 6).map((entry) => (
                <div className="row-between small" key={entry.id}>
                  <span className="muted">{entry.summary}</span>
                  <span className="faint nowrap">{formatDateTime(entry.at)}</span>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card>
          <CardHead title="Outstanding work" />
          <div className="stack-sm">
            {incompleteSubjects.length === 0 ? (
              <p className="muted small">No outstanding marks in this class.</p>
            ) : (
              incompleteSubjects.map((item) => (
                <div key={item.subject.id}>
                  <div className="row-between small">
                    <span>{item.subject.name}</span>
                    <span className="muted">{item.completion.outstanding} left</span>
                  </div>
                  <Progress
                    value={item.completion.rate}
                    label={`${item.subject.name} completion`}
                  />
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </>
  );
}

function BarChartScoreDistribution({ scores }: { scores: number[] }) {
  const distribution = scoreDistribution(scores);
  return (
    <BarChart
      data={distribution.map((bucket) => ({ label: bucket.label, value: bucket.count }))}
      format={(value) => String(value)}
    />
  );
}

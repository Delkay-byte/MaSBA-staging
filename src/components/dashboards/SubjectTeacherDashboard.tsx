import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Eye,
  FileText,
  HelpCircle,
  MessageSquare,
  Table2,
} from 'lucide-react';
import { PageHeader } from '../PageHeader';
import { Badge, Card, CardHead, Progress, Skeleton } from '../ui';
import { SubjectCard } from '../SubjectCard';
import { SchoolRecordsNotice } from '../SchoolRecordsNotice';
import { useClassDashboard } from '../../app/useClassDashboard';
import { overallGateMessage } from '../../domain/subjectStatus';
import { formatPercent } from '../../lib/format';

export function SubjectTeacherDashboard({ readOnly = false }: { readOnly?: boolean }) {
  const {
    context,
    sharedClass,
    progress,
    progressLoading,
    sharedMode,
    role,
    overviews,
    actions,
    gate,
  } = useClassDashboard();
  if (!context.cls) return null;
  const assigned = readOnly ? [] : overviews.filter((item) => item.personal);
  const statusLoading = sharedMode && (progressLoading || !progress);
  const totalRequired = overviews.reduce((sum, item) => sum + item.requiredMarks, 0);
  const totalEntered = overviews.reduce((sum, item) => sum + item.enteredMarks, 0);
  return (
    <>
      <PageHeader
        title={readOnly ? 'Read-only dashboard' : 'Dashboard'}
        subtitle={`${context.cls.name} · ${context.term?.name ?? 'No term'} · ${context.learners.length} learners`}
      />
      {sharedMode ? <SchoolRecordsNotice /> : null}
      <div
        className="dashboard-hero card"
        data-tour="overview-kpis"
        data-testid="subject-teacher-welcome"
      >
        <div>
          <span className="badge badge-blue">
            {readOnly ? 'Read-only access' : 'Subject Teacher'}
          </span>
          <h2 style={{ fontSize: 24, marginTop: 8 }}>Welcome</h2>
          <p className="muted" style={{ marginTop: 4 }}>
            {context.cls.name}
            {context.cls.level ? ` · ${context.cls.level}` : ''} · {context.term?.name ?? 'No term'}{' '}
            · {context.learners.length} learners
          </p>
          <p className="small muted" style={{ marginTop: 6 }}>
            {readOnly
              ? 'You can view class results and subject progress. Marks cannot be changed.'
              : 'Enter your subject results, upload your workbook and submit when they are complete.'}
          </p>
        </div>
        <div className="row dashboard-hero-actions">
          {!readOnly ? (
            <Link className="btn btn-primary btn-lg" to="/subjects" aria-label="Open My subjects">
              <ClipboardList size={17} /> My subjects
            </Link>
          ) : null}
          <Link className="btn" to="/reports">
            <FileText size={15} /> {readOnly ? 'View official reports' : 'Official reports'}
          </Link>
        </div>
      </div>

      <div className="grid grid-2 mt-4">
        <Card>
          <CardHead
            title={readOnly ? 'Class summary' : 'My subjects'}
            subtitle={
              readOnly
                ? 'Subjects and completion in this class.'
                : 'The subjects assigned to you in this class.'
            }
            actions={<Badge>{readOnly ? overviews.length : assigned.length}</Badge>}
          />
          {statusLoading ? (
            <Skeleton lines={4} />
          ) : assigned.length === 0 && !readOnly ? (
            <div className="attention-callout" role="status">
              <div>
                <strong>No subjects are assigned to you yet.</strong>
                <p className="small">
                  Ask the Class Teacher to assign your subject. You can still view the class below.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="row-between small">
                <span className="muted">Marks entered</span>
                <span>
                  {totalEntered}/{totalRequired} ·{' '}
                  {formatPercent(totalRequired ? totalEntered / totalRequired : 0)}
                </span>
              </div>
              <Progress
                value={totalRequired ? totalEntered / totalRequired : 0}
                label="Marks entered in this class"
              />
              <div className="stack mt-3">
                {(readOnly ? overviews : assigned).map((item) => (
                  <SubjectCard
                    key={item.subject.id}
                    overview={item}
                    sharedClass={sharedClass}
                    progress={progress}
                    role={role}
                    showTeacher={!item.personal || readOnly}
                  />
                ))}
              </div>
            </>
          )}
        </Card>

        <div className="stack">
          <Card>
            <CardHead
              title="Overall class performance"
              subtitle="Available after every required subject has submitted results."
            />
            <p className="hint" id="overall-gate-reason">
              {overallGateMessage(gate)}
            </p>
            <div className="row mt-3">
              {gate.available ? (
                <Link className="btn btn-primary" to="/overall-performance">
                  <BarChart3 size={15} /> Overall class performance
                </Link>
              ) : (
                <button
                  className="btn"
                  type="button"
                  disabled
                  aria-describedby="overall-gate-reason"
                >
                  <BarChart3 size={15} /> Overall class performance
                </button>
              )}
              <Link className="btn" to="/other-subjects">
                <Eye size={15} /> View other subjects
              </Link>
            </div>
          </Card>

          <Card>
            <CardHead
              title={readOnly ? 'Read-only access' : 'What needs your attention'}
              subtitle="Only unresolved tasks for your own subjects."
              actions={
                <Badge tone={actions.length ? 'warning' : 'success'}>{actions.length}</Badge>
              }
            />
            {statusLoading ? (
              <Skeleton lines={2} />
            ) : actions.length === 0 ? (
              <div className="attention-success" role="status">
                <CheckCircle2 size={18} />
                <div>
                  <strong>
                    {readOnly
                      ? 'No editing actions are available.'
                      : 'Nothing needs your attention.'}
                  </strong>
                  <p className="small">
                    {readOnly
                      ? 'This account can view results but cannot change marks.'
                      : 'Submitted and finalized subjects are not shown as tasks.'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="action-list">
                {actions.map((item) => (
                  <Link className="action-item" to={item.to} key={item.id}>
                    <span className="action-icon">
                      {item.tone === 'danger' ? <AlertTriangle size={14} /> : <Table2 size={14} />}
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

          <Card>
            <CardHead
              title="Help and messages"
              subtitle="Get help or talk to the class teachers."
            />
            <div className="row">
              <Link className="btn" to="/messages">
                <MessageSquare size={15} /> Messages
              </Link>
              <Link className="btn" to="/help">
                <HelpCircle size={15} /> Help
              </Link>
              <Link className="btn" to="/settings">
                Settings
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

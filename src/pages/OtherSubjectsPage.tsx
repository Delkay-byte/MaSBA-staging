import { Link } from 'react-router-dom';
import { Badge, Card, CardHead, Progress, Skeleton } from '../components/ui';
import { PageHeader } from '../components/PageHeader';
import { SchoolRecordsNotice } from '../components/SchoolRecordsNotice';
import { useClassDashboard } from '../app/useClassDashboard';
import { formatPercent } from '../lib/format';

export function OtherSubjectsPage() {
  const { context, progressLoading, sharedMode, overviews } = useClassDashboard();
  if (!context.cls) return null;
  const statusLoading = sharedMode && (progressLoading || overviews.length === 0);
  const others = overviews.filter((item) => !item.personal);
  return (
    <>
      <PageHeader
        title="View other subjects"
        subtitle={`${context.cls.name} · read-only subject progress and results`}
        actions={
          <Link className="btn" to="/subjects">
            Back to My subjects
          </Link>
        }
      />
      {sharedMode ? <SchoolRecordsNotice /> : null}
      <Card>
        <CardHead
          title="Other subjects in this class"
          subtitle="You can see progress and completion. Only the assigned teacher or Class Teacher can change marks and upload workbooks."
          actions={<Badge>Read-only</Badge>}
        />
        {statusLoading ? (
          <Skeleton lines={4} />
        ) : others.length === 0 ? (
          <p className="hint">There are no other subjects in this class.</p>
        ) : (
          <div className="stack">
            {others.map((item) => (
              <article className="card flat subject-card" key={item.subject.id}>
                <div className="row-between" style={{ alignItems: 'flex-start', gap: 12 }}>
                  <div>
                    <h3 style={{ fontSize: 16 }}>{item.subject.name}</h3>
                    <p className="small muted" style={{ marginTop: 3 }}>
                      {item.teacherNames.length
                        ? `Teacher: ${item.teacherNames.join(', ')}`
                        : 'No teacher assigned yet'}
                    </p>
                  </div>
                  <div className="row">
                    <Badge>Read-only</Badge>
                    <Badge tone={item.tone}>{item.statusLabel}</Badge>
                  </div>
                </div>
                <div className="subject-card-stats">
                  <span>
                    <strong>{item.learnerCount}</strong> learners
                  </span>
                  <span>
                    <strong>
                      {item.enteredMarks}/{item.requiredMarks}
                    </strong>{' '}
                    marks entered
                  </span>
                  <span>
                    <strong>{item.outstandingMarks}</strong> outstanding
                  </span>
                  <span>
                    <strong>{formatPercent(item.completionRate)}</strong> complete
                  </span>
                </div>
                <Progress value={item.completionRate} label={`${item.subject.name} completion`} />
                <p className="hint mt-2">{item.statusDescription}</p>
                <div className="row subject-card-actions">
                  <Link className="btn btn-sm" to="/results">
                    View results
                  </Link>
                  <span className="hint">Editing is not available for this subject.</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

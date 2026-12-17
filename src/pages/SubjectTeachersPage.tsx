import { Link } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, Skeleton } from '../components/ui';
import { SchoolRecordsNotice } from '../components/SchoolRecordsNotice';
import { useClassDashboard } from '../app/useClassDashboard';

export function SubjectTeachersPage() {
  const { context, progress, progressLoading, sharedMode, overviews } = useClassDashboard();
  if (!context.cls) return null;
  const statusLoading = sharedMode && (progressLoading || !progress);
  const others = overviews.filter((item) => item.assignedToOthers);
  return (
    <>
      <PageHeader
        title="Subject Teachers"
        subtitle={`${context.cls.name} · subjects assigned to other teachers`}
        actions={
          <Link className="btn" to="/import">
            Upload workbook on behalf
          </Link>
        }
      />
      {sharedMode ? <SchoolRecordsNotice /> : null}
      <Card>
        <CardHead
          title="Subject Teachers' progress"
          subtitle="Check who is responsible for each subject and whether their results have been submitted."
          actions={<Badge>{others.length}</Badge>}
        />
        {statusLoading ? (
          <Skeleton lines={4} />
        ) : others.length === 0 ? (
          <p className="hint">No subjects in this class are assigned to other teachers.</p>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Teacher</th>
                  <th>Subject</th>
                  <th>Results</th>
                  <th>Marks</th>
                  <th>Submitted</th>
                  <th>Next step</th>
                </tr>
              </thead>
              <tbody>
                {others.map((item) => {
                  const teacher = item.teacherNames.length
                    ? item.teacherNames.join(', ')
                    : 'No teacher assigned';
                  const submitted = item.state === 'submitted' || item.state === 'finalized';
                  return (
                    <tr key={item.subject.id}>
                      <td className="name">{teacher}</td>
                      <td>{item.subject.name}</td>
                      <td>
                        <Badge tone={item.tone}>{item.statusLabel}</Badge>
                      </td>
                      <td>
                        {item.enteredMarks}/{item.requiredMarks}
                      </td>
                      <td>
                        {submitted
                          ? item.submittedByName
                            ? `Yes · ${item.submittedByName}`
                            : 'Yes'
                          : 'No'}
                      </td>
                      <td>
                        {item.state === 'finalized' ? (
                          <span className="muted small">Finalized</span>
                        ) : item.state === 'submitted' ? (
                          <Link className="btn btn-sm btn-primary" to="/results">
                            Review results
                          </Link>
                        ) : (
                          <Link className="btn btn-sm" to="/import">
                            Upload on behalf
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

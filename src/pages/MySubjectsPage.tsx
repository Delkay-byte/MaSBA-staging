import { Link } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Badge, Card, CardHead, Skeleton } from '../components/ui';
import { SubjectCard } from '../components/SubjectCard';
import { SchoolRecordsNotice } from '../components/SchoolRecordsNotice';
import { useClassDashboard } from '../app/useClassDashboard';

export function MySubjectsPage() {
  const { context, access, sharedClass, progress, progressLoading, sharedMode, role, overviews } =
    useClassDashboard();
  if (!context.cls) return null;
  const statusLoading = sharedMode && (progressLoading || !progress);
  const personal = overviews.filter((item) => item.personal);
  const others = overviews.filter((item) => item.assignedToOthers);
  const classTeacher = access.role === 'class_teacher' || !sharedMode;
  return (
    <>
      <PageHeader
        title="My subjects"
        subtitle={`${context.cls.name} · ${context.term?.name ?? 'No term'} · ${context.learners.length} learners`}
        actions={
          <Link className="btn btn-primary" to="/import">
            <Upload size={15} /> Upload SBA workbook
          </Link>
        }
      />
      {sharedMode ? <SchoolRecordsNotice /> : null}
      {access.loading ? (
        <Card>
          <Skeleton lines={5} />
        </Card>
      ) : (
        <div className="stack">
          <Card data-testid="my-subjects-list">
            <CardHead
              title={classTeacher ? 'My teaching responsibilities' : 'Assigned to me'}
              subtitle={
                classTeacher
                  ? 'Subjects you must enter, submit and check yourself.'
                  : 'Each subject shows marks entry, outstanding work and submission status.'
              }
              actions={<Badge>{personal.length}</Badge>}
            />
            {statusLoading ? (
              <Skeleton lines={5} />
            ) : personal.length === 0 ? (
              <div className="attention-callout" role="status">
                <div>
                  <strong>No subjects are assigned to you yet.</strong>
                  <p className="small">
                    Ask the Class Teacher to assign your subject. When they do, it appears here
                    automatically.
                  </p>
                </div>
              </div>
            ) : (
              <div className="stack">
                {personal.map((item) => (
                  <SubjectCard
                    key={item.subject.id}
                    overview={item}
                    sharedClass={sharedClass}
                    progress={progress}
                    role={role}
                    showTeacher={!classTeacher}
                  />
                ))}
              </div>
            )}
          </Card>
          {classTeacher && others.length > 0 ? (
            <Card data-testid="other-teacher-subjects">
              <CardHead
                title="Subject Teachers' subjects"
                subtitle="You can view progress and upload a prepared workbook on the assigned teacher's behalf."
                actions={<Badge>{others.length}</Badge>}
              />
              {statusLoading ? (
                <Skeleton lines={4} />
              ) : (
                <div className="stack">
                  {others.map((item) => (
                    <SubjectCard
                      key={item.subject.id}
                      overview={item}
                      sharedClass={sharedClass}
                      progress={progress}
                      role={role}
                    />
                  ))}
                </div>
              )}
            </Card>
          ) : null}
          {!classTeacher ? (
            <Card>
              <CardHead
                title="Looking for another subject?"
                subtitle="Other subjects are read-only for you."
              />
              <Link className="btn" to="/other-subjects">
                View other subjects
              </Link>
            </Card>
          ) : null}
        </div>
      )}
    </>
  );
}

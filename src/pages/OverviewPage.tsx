import { Link } from 'react-router-dom';
import { Card, EmptyState, Skeleton } from '../components/ui';
import { ClassTeacherDashboard } from '../components/dashboards/ClassTeacherDashboard';
import { SubjectTeacherDashboard } from '../components/dashboards/SubjectTeacherDashboard';
import { SchoolRecordsNotice } from '../components/SchoolRecordsNotice';
import { useClassDashboard } from '../app/useClassDashboard';

export function OverviewPage() {
  const { context, access, sharedMode } = useClassDashboard();
  if (!context.cls) {
    return (
      <EmptyState
        title="No class yet"
        description="Create your first class from the My class page to see your dashboard."
        action={
          <div className="row gap-2 mt-3">
            <Link className="btn primary" to="/classes">
              Open My class
            </Link>
            <Link className="btn" to="/import">
              Import workbook
            </Link>
          </div>
        }
      />
    );
  }
  if (access.loading) {
    return (
      <div aria-busy="true" aria-label="Loading your dashboard">
        <Skeleton lines={2} />
        <div className="skeleton skeleton-card mt-4" />
        <div className="grid grid-2 mt-4">
          <div className="skeleton skeleton-card" />
          <div className="skeleton skeleton-card" />
        </div>
      </div>
    );
  }
  if (sharedMode) {
    if (access.role === 'class_teacher') return <ClassTeacherDashboard />;
    if (access.role === 'subject_teacher') return <SubjectTeacherDashboard />;
    if (access.role === 'viewer') return <SubjectTeacherDashboard readOnly />;
    return (
      <Card>
        <SchoolRecordsNotice />
      </Card>
    );
  }
  return <ClassTeacherDashboard />;
}

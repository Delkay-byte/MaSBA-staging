import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Card, EmptyState, Skeleton } from '../components/ui';
import { ClassTeacherDashboard } from '../components/dashboards/ClassTeacherDashboard';
import { SubjectTeacherDashboard } from '../components/dashboards/SubjectTeacherDashboard';
import { ClassSetupWizard } from '../components/ClassSetupWizard';
import { SchoolRecordsNotice } from '../components/SchoolRecordsNotice';
import { useClassDashboard } from '../app/useClassDashboard';

export function OverviewPage() {
  const { context, access, sharedMode } = useClassDashboard();
  const [createOpen, setCreateOpen] = useState(false);
  let content;
  if (!context.cls) {
    content = (
      <EmptyState
        title="No class yet"
        description="Create your first class with the guided setup. You can add learners, subjects and teachers without uploading a workbook."
        action={
          <div className="row gap-2 mt-3">
            <button className="btn btn-primary" onClick={() => setCreateOpen(true)} type="button">
              <Plus size={15} /> Create class
            </button>
            <Link className="btn" to="/classes">
              Open My class
            </Link>
          </div>
        }
      />
    );
  } else if (access.loading) {
    content = (
      <div aria-busy="true" aria-label="Loading your dashboard">
        <Skeleton lines={2} />
        <div className="skeleton skeleton-card mt-4" />
        <div className="grid grid-2 mt-4">
          <div className="skeleton skeleton-card" />
          <div className="skeleton skeleton-card" />
        </div>
      </div>
    );
  } else if (sharedMode) {
    if (access.role === 'class_teacher') content = <ClassTeacherDashboard />;
    else if (access.role === 'subject_teacher') content = <SubjectTeacherDashboard />;
    else if (access.role === 'viewer') content = <SubjectTeacherDashboard readOnly />;
    else
      content = (
        <Card>
          <SchoolRecordsNotice />
        </Card>
      );
  } else {
    content = <ClassTeacherDashboard />;
  }
  // Keep the wizard mounted after the new class becomes the active class so
  // its guided setup step is not unmounted when the dashboard appears.
  return (
    <>
      {content}
      <ClassSetupWizard open={createOpen} onClose={() => setCreateOpen(false)} />
    </>
  );
}

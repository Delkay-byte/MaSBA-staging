import { Suspense, lazy, useEffect, useState } from 'react';
import { HashRouter, Route, Routes, Link } from 'react-router-dom';
import { FileQuestion } from 'lucide-react';
import { WorkspaceProvider } from './app/WorkspaceContext';
import { ToastProvider } from './app/ToastProvider';
import { AppLockProvider } from './app/AppLockContext';
import { LockScreen } from './app/LockScreen';
import { DataVaultScreen } from './app/DataVaultScreen';
import { ErrorBoundary } from './app/ErrorBoundary';
import { SyncProvider } from './offline/SyncContext';
import { AppShell } from './app/AppShell';
import { WelcomeScreen } from './app/WelcomeScreen';
import { WorkspaceStore } from './data/store';
import { LocalRepository } from './data/localRepository';
import { promptGoogleIdentity, restoreGoogleSession } from './cloud/googleIdentity';
import { OverviewPage } from './pages/OverviewPage';
import { MySubjectsPage } from './pages/MySubjectsPage';
import { OtherSubjectsPage } from './pages/OtherSubjectsPage';
import { OverallPerformancePage } from './pages/OverallPerformancePage';
import { SubjectTeachersPage } from './pages/SubjectTeachersPage';
import { ReportsPage } from './pages/ReportsPage';
import { SbaWorkbookPage } from './pages/SbaWorkbookPage';
import { RosterImportPage } from './pages/RosterImportPage';
import { ClassesPage } from './pages/ClassesPage';
import { LearnersPage } from './pages/LearnersPage';
import { MarksEntryPage } from './pages/MarksEntryPage';
import { ResultsPage } from './pages/ResultsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { IntelligencePage } from './pages/IntelligencePage';
import { InterventionsPage } from './pages/InterventionsPage';
import { ArchivesPage } from './pages/ArchivesPage';
import { SettingsPage } from './pages/SettingsPage';
import { HelpPage } from './pages/HelpPage';
import { MessagesPage } from './pages/MessagesPage';
import { TutorialProvider } from './tutorials/TutorialProvider';
import { WelcomeTour } from './tutorials/WelcomeTour';
import { InstallPrompt } from './app/InstallPrompt';
import { Brand } from './components/Logo';
import { EmptyState, Skeleton } from './components/ui';
import { useWorkspaceState, useWorkspaceStore } from './app/hooks';
import { useToast } from './app/hooks';
import { useAppLock } from './app/hooks';
import { useSync } from './app/hooks';
const ImportPage = lazy(() =>
  import('./pages/ImportPage').then((module) => ({ default: module.ImportPage })),
);
function Splash() {
  return (
    <div className="auth-panel" style={{ minHeight: '100vh' }}>
      <div className="auth-card" aria-busy="true" aria-label="Loading MaSBA">
        <Brand />
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
        <p className="muted small">Opening your workspace…</p>
      </div>
    </div>
  );
}
function NotFound() {
  return (
    <EmptyState
      icon={<FileQuestion size={22} />}
      title="Page not found"
      description="This address does not match a MaSBA page."
      action={
        <Link className="btn btn-primary" to="/">
          Back to overview
        </Link>
      }
    />
  );
}
function AppRoutes() {
  const state = useWorkspaceState();
  const toast = useToast();
  const lock = useAppLock();
  const sync = useSync();
  const store = useWorkspaceStore();
  // A locked vault makes the first load fail. Retry only after a real unlock.
  useEffect(() => {
    if (lock.dataUnlocked && state.status === 'error') void store.init();
  }, [lock.dataUnlocked, state.status, store]);
  const [entered, setEntered] = useState(() => {
    try {
      return localStorage.getItem('masba.entered') === '1';
    } catch {
      return false;
    }
  });
  const reconnect = async () => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) {
      toast('Google client ID is not configured for this build.', 'warning');
      return;
    }
    try {
      await promptGoogleIdentity(clientId);
      await sync.engine.syncNow();
      toast('Cloud sync signed in.', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not sign in to cloud sync.', 'error');
    }
  };
  if (!state.loaded || !lock.loaded) return <Splash />;
  if (!lock.dataUnlocked) return <DataVaultScreen />;
  if (lock.locked) return <LockScreen />;
  if (!entered && state.workspace.classes.length === 0) {
    return (
      <WelcomeScreen
        onEnter={() => {
          try {
            localStorage.setItem('masba.entered', '1');
          } catch {
            // Private browsing may block storage; the session still works.
          }
          setEntered(true);
        }}
      />
    );
  }
  return (
    <TutorialProvider teacherName={state.workspace.settings.teacherName}>
      <Routes>
        <Route element={<AppShell onReconnect={reconnect} />}>
          <Route index element={<OverviewPage />} />
          <Route path="subjects" element={<MySubjectsPage />} />
          <Route path="other-subjects" element={<OtherSubjectsPage />} />
          <Route path="overall-performance" element={<OverallPerformancePage />} />
          <Route path="subject-teachers" element={<SubjectTeachersPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="sba-import" element={<SbaWorkbookPage />} />
          <Route path="roster-import" element={<RosterImportPage />} />
          <Route path="classes" element={<ClassesPage />} />
          <Route path="learners" element={<LearnersPage />} />
          <Route path="marks" element={<MarksEntryPage />} />
          <Route path="results" element={<ResultsPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="intelligence" element={<IntelligencePage />} />
          <Route path="interventions" element={<InterventionsPage />} />
          <Route path="archives" element={<ArchivesPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="help" element={<HelpPage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route
            path="import"
            element={
              <Suspense
                fallback={
                  <div className="card">
                    <Skeleton lines={6} />
                  </div>
                }
              >
                <ImportPage />
              </Suspense>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
      <WelcomeTour />
      <InstallPrompt />
    </TutorialProvider>
  );
}
export default function App() {
  const [store] = useState(() => new WorkspaceStore(new LocalRepository(), new LocalRepository()));
  useEffect(() => {
    void store.init();
    // Reload continuity: ask Google for a fresh in-memory ID token using the
    // browser's existing Google session. No token is stored by MaSBA.
    void restoreGoogleSession();
  }, [store]);
  return (
    <WorkspaceProvider store={store}>
      <ToastProvider>
        <SyncProvider>
          <AppLockProvider>
            <HashRouter>
              <ErrorBoundary>
                <AppRoutes />
              </ErrorBoundary>
            </HashRouter>
          </AppLockProvider>
        </SyncProvider>
      </ToastProvider>
    </WorkspaceProvider>
  );
}

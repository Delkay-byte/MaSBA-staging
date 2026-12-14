import { Suspense, lazy, useEffect, useState } from 'react';
import { HashRouter, Route, Routes, Link } from 'react-router-dom';
import { FileQuestion } from 'lucide-react';
import { WorkspaceProvider, useWorkspaceState, useWorkspaceStore } from './app/WorkspaceContext';
import { ToastProvider, useToast } from './app/ToastProvider';
import { AppShell } from './app/AppShell';
import { WelcomeScreen } from './app/WelcomeScreen';
import { WorkspaceStore } from './data/store';
import { LocalRepository } from './data/localRepository';
import { connectGoogle } from './data/google/auth';
import { GoogleSheetsRepository } from './data/google/sheetsRepository';
import { OverviewPage } from './pages/OverviewPage';
import { ClassesPage } from './pages/ClassesPage';
import { LearnersPage } from './pages/LearnersPage';
import { MarksEntryPage } from './pages/MarksEntryPage';
import { ResultsPage } from './pages/ResultsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ArchivesPage } from './pages/ArchivesPage';
import { SettingsPage } from './pages/SettingsPage';
import { Brand } from './components/Logo';
import { EmptyState, Skeleton } from './components/ui';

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
  const store = useWorkspaceStore();
  const toast = useToast();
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
      const token = await connectGoogle(clientId, { forceConsent: true });
      await store.reauthenticate(new GoogleSheetsRepository(token), 'google');
      toast('Google Drive reconnected.', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not reconnect Google Drive.', 'error');
    }
  };

  if (!state.loaded) return <Splash />;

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
    <Routes>
      <Route element={<AppShell onReconnect={reconnect} />}>
        <Route index element={<OverviewPage />} />
        <Route path="classes" element={<ClassesPage />} />
        <Route path="learners" element={<LearnersPage />} />
        <Route path="marks" element={<MarksEntryPage />} />
        <Route path="results" element={<ResultsPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="archives" element={<ArchivesPage />} />
        <Route path="settings" element={<SettingsPage />} />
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
  );
}

export default function App() {
  const [store] = useState(() => new WorkspaceStore(new LocalRepository(), new LocalRepository()));
  useEffect(() => {
    void store.init();
  }, [store]);
  return (
    <WorkspaceProvider store={store}>
      <ToastProvider>
        <HashRouter>
          <AppRoutes />
        </HashRouter>
      </ToastProvider>
    </WorkspaceProvider>
  );
}

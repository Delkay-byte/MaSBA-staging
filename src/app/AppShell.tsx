import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ChevronsLeft,
  ChevronsRight,
  BarChart3,
  Brain,
  ClipboardList,
  GraduationCap,
  HeartHandshake,
  LayoutDashboard,
  LayoutGrid,
  Settings,
  Table2,
  Upload,
  BookOpen,
  MessageSquare,
  Undo2,
  Users,
} from 'lucide-react';
import { Brand } from '../components/Logo';
import { SyncBadge } from '../components/SyncBadge';
import { NotificationBell } from '../components/NotificationBell';
import { OfflineBanner, UpdatePrompt } from './UpdatePrompt';
import { Modal } from '../components/ui';
import { contextLabel, useActiveContext } from './selectors';
import { useWorkspaceState, useWorkspaceStore } from './hooks';
const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/classes', label: 'Classes', icon: GraduationCap },
  { to: '/learners', label: 'Learners', icon: Users },
  { to: '/marks', label: 'Marks Entry', icon: Table2 },
  { to: '/results', label: 'Results', icon: ClipboardList },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/intelligence', label: 'Intelligence', icon: Brain },
  { to: '/interventions', label: 'Interventions', icon: HeartHandshake },
  { to: '/archives', label: 'Archives', icon: Archive },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/messages', label: 'Messages', icon: MessageSquare },
  { to: '/help', label: 'Help', icon: BookOpen },
];
// Every user-accessible route, including Import which has no desktop sidebar item.
const ALL_SECTIONS = [...NAV, { to: '/import', label: 'Import workbook', icon: Upload }];

const TITLES: Record<string, string> = {
  '/': 'Overview',
  '/classes': 'Classes',
  '/learners': 'Learners',
  '/marks': 'Marks Entry',
  '/results': 'Results',
  '/analytics': 'Analytics',
  '/intelligence': 'Intelligence',
  '/interventions': 'Interventions',
  '/archives': 'Archives',
  '/settings': 'Settings',
  '/help': 'Help and tutorials',
  '/messages': 'Messages',
  '/import': 'Import workbook',
};
const SIDEBAR_KEY = 'masba.sidebar.collapsed';

export function AppShell({ onReconnect }: { onReconnect?: () => void }) {
  const state = useWorkspaceState();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
    } catch {
      // Private browsing can block storage; the toggle still works this session.
    }
  }, [collapsed]);
  const store = useWorkspaceStore();
  const context = useActiveContext();
  const location = useLocation();
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const sectionsRef = useRef<HTMLDivElement>(null);
  const { workspace } = state;

  useEffect(() => {
    setSectionsOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!sectionsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSectionsOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if ((target as Element).closest?.('[data-all-sections-toggle]')) return;
      if (!sectionsRef.current?.contains(target)) setSectionsOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [sectionsOpen]);
  const title = TITLES[location.pathname] ?? 'MaSBA';
  const terms = workspace.terms;
  const classes = workspace.classes.filter(
    (c) => !workspace.settings.activeTermId || c.termId === workspace.settings.activeTermId,
  );
  const setContext = (patch: Partial<typeof workspace.settings>) => {
    store.update((current) => ({
      ...current,
      settings: { ...current.settings, ...patch },
    }));
  };
  return (
    <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <a className="sr-only" href="#main-content">
        Skip to main content
      </a>
      <aside className="sidebar" aria-label="Main navigation">
        <div className="sidebar-top">
          <NavLink to="/" className="brand" aria-label="MaSBA home">
            <Brand />
          </NavLink>
          <button
            className="icon-btn sidebar-toggle"
            onClick={() => setCollapsed((current) => !current)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            type="button"
          >
            {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
          </button>
        </div>
        <nav className="nav" aria-label="Sections">
          <span className="nav-label">Workspace</span>
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              data-tour={`nav-${to === '/' ? 'overview' : to.slice(1)}`}
              aria-label={label}
              title={label}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            >
              <Icon size={17} /> <span className="nav-text">{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="context-card" data-tour="context-selectors">
          <div>
            <label className="label" htmlFor="ctx-year">
              Academic year
            </label>
            <select
              id="ctx-year"
              className="select"
              value={workspace.settings.activeAcademicYearId ?? ''}
              onChange={(event) => {
                const yearId = event.target.value || null;
                const term = workspace.terms.find((t) => t.academicYearId === yearId);
                const cls = workspace.classes.find((c) => c.termId === term?.id);
                setContext({
                  activeAcademicYearId: yearId,
                  activeTermId: term?.id ?? null,
                  activeClassId: cls?.id ?? null,
                });
              }}
            >
              <option value="">All years</option>
              {workspace.academicYears.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="ctx-term">
              Term
            </label>
            <select
              id="ctx-term"
              className="select"
              value={workspace.settings.activeTermId ?? ''}
              onChange={(event) => {
                const termId = event.target.value || null;
                const cls = workspace.classes.find((c) => c.termId === termId);
                setContext({ activeTermId: termId, activeClassId: cls?.id ?? null });
              }}
            >
              <option value="">All terms</option>
              {terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="ctx-class">
              Class
            </label>
            <select
              id="ctx-class"
              className="select"
              value={workspace.settings.activeClassId ?? ''}
              onChange={(event) => setContext({ activeClassId: event.target.value || null })}
            >
              <option value="">Select class</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </select>
          </div>
          <div className="context-meta">
            <span>{context.learners.length} learners</span>
            <span>{context.subjects.length} subjects</span>
          </div>
        </div>
        <div className="sidebar-footer" title="BloomCore Technologies">
          <span className="footer-full">BloomCore Technologies</span>
          <span className="footer-short" aria-hidden="true">
            BC
          </span>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <NavLink to="/" className="mobile-brand" aria-label="MaSBA home">
            <Brand subtitle="" />
          </NavLink>
          <span className="topbar-title">{title}</span>
          <span className="topbar-context">{contextLabel(context)}</span>
          <span className="topbar-spacer" />
          <button
            className="icon-btn"
            onClick={() => store.undo()}
            disabled={!state.canUndo}
            aria-label="Undo last change"
            title="Undo last change"
            type="button"
          >
            <Undo2 size={16} />
          </button>
          <NotificationBell />
          <SyncBadge state={state} onReconnect={onReconnect} />
        </header>
        <main id="main-content" className="content" tabIndex={-1}>
          <OfflineBanner />
          <UpdatePrompt />
          <SyncBanner onReconnect={onReconnect} />
          <Outlet />
        </main>
      </div>
      <nav className="mobile-nav" aria-label="Primary navigation">
        {[
          { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
          { to: '/marks', label: 'Marks', icon: Table2 },
          { to: '/results', label: 'Results', icon: ClipboardList },
        ].map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => (isActive ? 'active' : '')}
          >
            <Icon size={19} />
            <span>{label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          data-all-sections-toggle
          className={
            sectionsOpen || !['/', '/marks', '/results', '/settings'].includes(location.pathname)
              ? 'active'
              : ''
          }
          aria-expanded={sectionsOpen}
          aria-controls="all-sections-menu"
          onClick={() => setSectionsOpen((current) => !current)}
        >
          <LayoutGrid size={19} />
          <span>All Sections</span>
        </button>
        <NavLink to="/settings" className={({ isActive }) => (isActive ? 'active' : '')}>
          <Settings size={19} />
          <span>More</span>
        </NavLink>
      </nav>
      {sectionsOpen ? (
        <>
          <div className="sections-backdrop" aria-hidden="true" />
          <div
            className="sections-sheet"
            id="all-sections-menu"
            ref={sectionsRef}
            role="dialog"
            aria-label="All Sections"
          >
            <div className="row-between" style={{ marginBottom: 10 }}>
              <strong>All Sections</strong>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setSectionsOpen(false)}
                type="button"
              >
                Close
              </button>
            </div>
            <div className="sections-grid">
              {ALL_SECTIONS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/'}
                  className={({ isActive }) => `sections-item ${isActive ? 'active' : ''}`}
                  onClick={() => setSectionsOpen(false)}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
            <p className="hint mt-2">
              Every section you can open is listed here. Marks and results stay available in the
              bottom bar.
            </p>
          </div>
        </>
      ) : null}
    </div>
  );
}
function SyncBanner({ onReconnect }: { onReconnect?: () => void }) {
  const state = useWorkspaceState();
  const store = useWorkspaceStore();
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  if (state.status === 'conflict') {
    return (
      <>
        <div className="sync-banner danger" role="alert">
          <div>
            <strong>Sync conflict.</strong> {state.message}
          </div>
          <div className="row">
            <button
              className="btn btn-sm"
              onClick={() => void store.reloadFromStorage()}
              type="button"
            >
              Use stored copy
            </button>
            <button
              className="btn btn-sm btn-danger"
              onClick={() => setConfirmOverwrite(true)}
              type="button"
            >
              Keep my copy
            </button>
          </div>
        </div>
        <Modal
          open={confirmOverwrite}
          title="Replace the stored copy?"
          description="This overwrites newer changes saved elsewhere with this session's copy. It cannot be undone from the other session."
          onClose={() => setConfirmOverwrite(false)}
          footer={
            <>
              <button
                className="btn btn-ghost"
                onClick={() => setConfirmOverwrite(false)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  await store.overwriteStorage();
                  setConfirmOverwrite(false);
                }}
                type="button"
              >
                Overwrite stored copy
              </button>
            </>
          }
        >
          <p className="small muted">
            Consider downloading a backup first from Archives. The stored copy will be replaced by
            the workspace in this browser.
          </p>
        </Modal>
      </>
    );
  }
  if (state.status === 'auth-required') {
    return (
      <div className="sync-banner warning" role="alert">
        <div>
          <strong>Google authorisation expired.</strong> Reconnect to save your changes to Drive.
        </div>
        <button className="btn btn-sm btn-primary" onClick={onReconnect} type="button">
          Reconnect
        </button>
      </div>
    );
  }
  if (state.status === 'offline' || state.status === 'error') {
    return (
      <div className="sync-banner warning" role="status">
        <div>{state.message ?? 'Storage is unavailable. Changes are kept on this device.'}</div>
        <button className="btn btn-sm" onClick={() => void store.flush()} type="button">
          Retry now
        </button>
      </div>
    );
  }
  return null;
}

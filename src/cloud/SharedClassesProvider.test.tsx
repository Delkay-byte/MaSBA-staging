import { useContext } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SharedClassesContext } from './sharedClassesContext';
import { SharedClassesProvider } from './SharedClassesProvider';

const mocks = vi.hoisted(() => ({
  auth: { status: 'signed-out' as 'signed-out' | 'signed-in' | 'expired' },
  collab: {
    classes: vi.fn(),
    invitations: vi.fn(),
    me: vi.fn(),
    progress: vi.fn(),
    syncNow: vi.fn(),
    acceptInvitation: vi.fn(),
  },
  engine: { pullNow: vi.fn() },
  sync: {
    collabState: {
      status: 'active',
      lastSuccessAt: null as string | null,
      pendingCount: 0,
      conflictCount: 0,
    },
    state: { lastSyncedAt: null as string | null },
  },
}));

vi.mock('../app/hooks', () => ({
  useSync: () => ({
    collab: mocks.collab,
    collabState: mocks.sync.collabState,
    engine: mocks.engine,
    state: mocks.sync.state,
  }),
}));

vi.mock('./useGoogleAuthStatus', () => ({
  useGoogleAuthStatus: () => mocks.auth.status,
}));

function Probe() {
  const shared = useContext(SharedClassesContext)!;
  return (
    <div>
      <span data-testid="status">{shared.status}</span>
      <span data-testid="loading">{String(shared.loading)}</span>
      <span data-testid="classes">{shared.classes.map((row) => row.name).join(',')}</span>
      <span data-testid="invitations">{shared.invitations.length}</span>
      <span data-testid="error">{shared.error ?? ''}</span>
      <button type="button" onClick={() => void shared.refresh({ force: true })}>
        Refresh
      </button>
    </div>
  );
}

function renderProvider() {
  return render(
    <SharedClassesProvider>
      <Probe />
    </SharedClassesProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  mocks.auth.status = 'signed-out';
  mocks.sync.collabState.status = 'active';
  mocks.sync.collabState.lastSuccessAt = null;
  mocks.sync.state.lastSyncedAt = null;
  mocks.collab.classes.mockReset();
  mocks.collab.invitations.mockReset();
  mocks.collab.me.mockReset();
  mocks.collab.progress.mockReset();
  mocks.collab.syncNow.mockReset();
  mocks.collab.acceptInvitation.mockReset();
  mocks.engine.pullNow.mockReset();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  mocks.collab.classes.mockResolvedValue([
    {
      classId: 'cloud_class_1',
      clientId: 'class_1',
      name: 'Basic 5',
      termName: 'Term 1',
      role: 'class_teacher',
    },
  ]);
  mocks.collab.invitations.mockResolvedValue([]);
  mocks.collab.me.mockResolvedValue({
    userId: 'user_1',
    email: 'teacher@example.invalid',
    name: 'Synthetic Teacher',
  });
  mocks.collab.progress.mockResolvedValue({
    classId: 'cloud_class_1',
    subjects: [],
    marks: [],
    submissions: [],
    submissionsCount: 0,
  });
  mocks.engine.pullNow.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SharedClassesProvider auto-loading and auth states', () => {
  it('auto-loads shared classes on sign-in, reads progress and pulls without pushing', async () => {
    mocks.auth.status = 'signed-in';
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
    expect(screen.getByTestId('classes')).toHaveTextContent('Basic 5');
    expect(mocks.collab.classes).toHaveBeenCalled();
    expect(mocks.collab.invitations).toHaveBeenCalled();
    expect(mocks.collab.progress).toHaveBeenCalledWith('cloud_class_1');
    expect(mocks.engine.pullNow).toHaveBeenCalledWith({
      force: true,
      preserveLocalOnly: true,
    });
    // Refresh never submits or replays queued operations.
    expect(mocks.collab.syncNow).not.toHaveBeenCalled();
  });

  it('shows a loading state only while the first request is in flight', async () => {
    let resolveClasses: (rows: unknown[]) => void = () => undefined;
    mocks.collab.classes.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveClasses = resolve;
        }),
    );
    mocks.auth.status = 'signed-in';
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('true'));
    expect(screen.getByTestId('status')).toHaveTextContent('loading');
    resolveClasses([
      {
        classId: 'cloud_class_1',
        clientId: 'class_1',
        name: 'Basic 5',
        termName: 'Term 1',
        role: 'class_teacher',
      },
    ]);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
    expect(screen.getByTestId('loading')).toHaveTextContent('false');
  });

  it('loads shared classes when the teacher signs in after the page opened', async () => {
    const { rerender } = renderProvider();
    expect(screen.getByTestId('status')).toHaveTextContent('sign-in-required');
    expect(mocks.collab.classes).not.toHaveBeenCalled();
    mocks.auth.status = 'signed-in';
    rerender(
      <SharedClassesProvider>
        <Probe />
      </SharedClassesProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('classes')).toHaveTextContent('Basic 5'));
    expect(mocks.collab.syncNow).not.toHaveBeenCalled();
  });

  it('reloads when partner activity succeeds without touching the local outbox', async () => {
    mocks.auth.status = 'signed-in';
    const { rerender } = renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
    const callsBefore = mocks.collab.classes.mock.calls.length;
    mocks.sync.collabState.lastSuccessAt = '2026-12-17T10:00:00.000Z';
    rerender(
      <SharedClassesProvider>
        <Probe />
      </SharedClassesProvider>,
    );
    await waitFor(() =>
      expect(mocks.collab.classes.mock.calls.length).toBeGreaterThan(callsBefore),
    );
    expect(mocks.collab.syncNow).not.toHaveBeenCalled();
    expect(mocks.engine.pullNow).toHaveBeenCalledWith({
      force: true,
      preserveLocalOnly: true,
    });
  });

  it('keeps local data untouched and shows session-expired when auth expires', async () => {
    localStorage.setItem('synthetic-local-draft', 'keep-me');
    mocks.auth.status = 'expired';
    renderProvider();
    expect(screen.getByTestId('status')).toHaveTextContent('session-expired');
    expect(mocks.collab.classes).not.toHaveBeenCalled();
    expect(mocks.engine.pullNow).not.toHaveBeenCalled();
    expect(localStorage.getItem('synthetic-local-draft')).toBe('keep-me');
    expect(localStorage.getItem('masba.sharedClasses.v1')).toBeNull();
  });

  it('reports offline without clearing the cached shared-class list', async () => {
    mocks.auth.status = 'signed-in';
    const first = renderProvider();
    await waitFor(() => expect(screen.getByTestId('classes')).toHaveTextContent('Basic 5'));
    first.unmount();
    mocks.collab.classes.mockClear();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('offline'));
    expect(screen.getByTestId('classes')).toHaveTextContent('Basic 5');
    expect(mocks.collab.classes).not.toHaveBeenCalled();
  });

  it('never stores Google tokens in localStorage or the shared-class cache', async () => {
    mocks.auth.status = 'signed-in';
    mocks.collab.me.mockResolvedValue({
      userId: 'user_1',
      email: 'teacher@example.invalid',
      name: 'Synthetic Teacher',
      idToken: 'SECRET-TOKEN-MUST-NOT-BE-STORED',
    });
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
    expect(JSON.stringify(localStorage)).not.toContain('SECRET-TOKEN-MUST-NOT-BE-STORED');
    expect(JSON.stringify(Object.entries(localStorage))).not.toMatch(/token|credential/i);
  });
});

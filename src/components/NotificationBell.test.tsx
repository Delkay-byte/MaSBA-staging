import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NotificationBell } from './NotificationBell';

const mocks = vi.hoisted(() => ({
  notifications: vi.fn(),
  me: vi.fn(async () => null as { userId: string; email: string | null } | null),
}));

vi.mock('../app/hooks', () => ({
  useSync: () => ({
    collab: { notifications: mocks.notifications, me: mocks.me },
    collabState: { status: 'active' },
  }),
}));

const notice = (id: string, title: string) => ({
  id,
  title,
  detail: 'A long detail line that must wrap inside the panel without clipping anything.',
  at: '2026-12-15T10:00:00.000Z',
  route: '/marks',
  kind: 'submission',
});

beforeEach(() => {
  localStorage.clear();
  mocks.notifications.mockReset();
  mocks.me.mockResolvedValue(null);
});

const renderBell = () =>
  render(
    <MemoryRouter>
      <NotificationBell />
    </MemoryRouter>,
  );

describe('NotificationBell', () => {
  it('opens an accessible panel and focuses its Close action', async () => {
    mocks.notifications.mockResolvedValue([notice('a', 'Marks submitted')]);
    renderBell();
    const bell = screen.getByRole('button', { name: 'Notifications' });
    fireEvent.click(bell);
    const panel = await screen.findByRole('menu', { name: 'Notifications' });
    expect(panel).toBeInTheDocument();
    expect(bell).toHaveAttribute('aria-expanded', 'true');
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus());
    expect(screen.getByRole('menuitem', { name: /Marks submitted/ })).toBeInTheDocument();
  });

  it('closes on Escape and returns focus to the bell', async () => {
    mocks.notifications.mockResolvedValue([]);
    renderBell();
    const bell = screen.getByRole('button', { name: 'Notifications' });
    fireEvent.click(bell);
    await screen.findByRole('menu', { name: 'Notifications' });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
  });

  it('closes when the teacher taps outside the panel', async () => {
    mocks.notifications.mockResolvedValue([]);
    renderBell();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    await screen.findByRole('menu', { name: 'Notifications' });
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('renders a long list with internal scrolling and an empty state', async () => {
    mocks.notifications.mockResolvedValue(
      Array.from({ length: 12 }, (_, index) => notice(`n${index}`, `Notice ${index}`)),
    );
    renderBell();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    const panel = await screen.findByRole('menu', { name: 'Notifications' });
    expect(panel).toHaveClass('notification-menu');
    expect(screen.getAllByRole('menuitem')).toHaveLength(12);

    mocks.notifications.mockResolvedValue([]);
    renderBell();
    fireEvent.click(screen.getAllByRole('button', { name: 'Notifications' })[1]);
    expect(await screen.findByText(/Nothing new/)).toBeInTheDocument();
  });
});

describe('NotificationBell unread counter', () => {
  it('counts every notice kind as unread and clears the counter once opened', async () => {
    mocks.notifications.mockResolvedValue([
      { ...notice('message:1', 'New message in Class A'), kind: 'message', route: '/messages' },
      {
        ...notice('handover:2', 'Class Teacher handover for Class A'),
        kind: 'handover',
        route: '/settings',
      },
      {
        ...notice('invitation:3', 'Invitation to Class A'),
        kind: 'invitation',
        route: '/settings',
      },
      { ...notice('submission:4', 'Maths was submitted'), kind: 'submission' },
    ]);
    renderBell();
    const bell = await screen.findByRole('button', { name: 'Notifications, 4 unread' });
    expect(screen.getByTestId('notification-count')).toHaveTextContent('4');
    fireEvent.click(bell);
    await screen.findByRole('menu', { name: 'Notifications' });
    expect(screen.queryByTestId('notification-count')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications' })).toBe(bell);
  });

  it('shows 9+ when more than nine notices are unread', async () => {
    mocks.notifications.mockResolvedValue(
      Array.from({ length: 12 }, (_, index) => notice(`message:${index}`, `Notice ${index}`)),
    );
    renderBell();
    await screen.findByRole('button', { name: 'Notifications, 12 unread' });
    expect(screen.getByTestId('notification-count')).toHaveTextContent('9+');
  });

  it('keeps seen notices read after reload and counts only new ones', async () => {
    mocks.me.mockResolvedValue({ userId: 'user_a', email: null });
    mocks.notifications.mockResolvedValue([notice('message:1', 'First message')]);
    const first = renderBell();
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    await screen.findByRole('menu', { name: 'Notifications' });
    first.unmount();

    mocks.notifications.mockResolvedValue([
      notice('message:1', 'First message'),
      notice('message:2', 'Second message'),
    ]);
    renderBell();
    const bell = await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    expect(bell).toBeInTheDocument();
    expect(screen.getByTestId('notification-count')).toHaveTextContent('1');
  });

  it('refreshes immediately when a message is sent elsewhere in the app', async () => {
    mocks.notifications.mockResolvedValue([]);
    renderBell();
    await screen.findByRole('button', { name: 'Notifications' });
    mocks.notifications.mockResolvedValue([
      { ...notice('message:9', 'New message in Class A'), kind: 'message', route: '/messages' },
    ]);
    const { refreshNotifications } = await import('../cloud/noticeBus');
    refreshNotifications();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument(),
    );
  });
});

describe('NotificationBell account scoping', () => {
  const twoNotices = [notice('message:1', 'First message'), notice('message:2', 'Second message')];

  /** Waits until the async identity lookup has reached its final answer. */
  const settleIdentity = async () => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  it('does not save seen state while no Google account is verified', async () => {
    mocks.notifications.mockResolvedValue(twoNotices);
    mocks.me.mockResolvedValue(null);
    renderBell();
    await settleIdentity();
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await screen.findByRole('menu', { name: 'Notifications' });
    expect(screen.queryByTestId('notification-count')).not.toBeInTheDocument();
    expect(Object.keys(localStorage)).toHaveLength(0);
  });

  it('keeps each account unread state separate in one browser profile', async () => {
    mocks.notifications.mockResolvedValue(twoNotices);

    // Account A reads everything once.
    mocks.me.mockResolvedValue({ userId: 'user_a', email: 'a@example.invalid' });
    const first = renderBell();
    await settleIdentity();
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await screen.findByRole('menu', { name: 'Notifications' });
    expect(localStorage.getItem('masba.notifications.v2.seen.user_a')).toBe(
      JSON.stringify(['message:1', 'message:2']),
    );
    first.unmount();

    // Account A returns after a reload: everything stays read for A only.
    const back = renderBell();
    await settleIdentity();
    await screen.findByRole('button', { name: 'Notifications' });
    expect(screen.queryByTestId('notification-count')).not.toBeInTheDocument();
    back.unmount();

    // Account B signs in on the same profile: A's seen notices are unread for B.
    mocks.me.mockResolvedValue({ userId: 'user_b', email: 'b@example.invalid' });
    const second = renderBell();
    await settleIdentity();
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    await screen.findByRole('menu', { name: 'Notifications' });
    expect(localStorage.getItem('masba.notifications.v2.seen.user_b')).toBe(
      JSON.stringify(['message:1', 'message:2']),
    );
    expect(localStorage.getItem('masba.notifications.v2.seen.user_a')).toBe(
      JSON.stringify(['message:1', 'message:2']),
    );
    // The shared legacy key is never created or modified by the bell.
    expect(localStorage.getItem('masba.notifications.seen')).toBeNull();
    second.unmount();
  });
});

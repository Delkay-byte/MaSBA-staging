import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NotificationBell } from './NotificationBell';

const mocks = vi.hoisted(() => ({ notifications: vi.fn() }));

vi.mock('../app/hooks', () => ({
  useSync: () => ({
    collab: { notifications: mocks.notifications },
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

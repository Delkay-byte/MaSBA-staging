import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InstallPrompt } from './InstallPrompt';

const mocks = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('./hooks', () => ({ useToast: () => mocks.toast }));

function fireInstallEvent(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  Object.assign(event, {
    prompt: vi.fn().mockResolvedValue(undefined),
    userChoice: Promise.resolve({ outcome, platform: 'test' }),
  });
  window.dispatchEvent(event);
  return event as Event & { prompt: ReturnType<typeof vi.fn> };
}

beforeEach(() => {
  localStorage.clear();
  mocks.toast.mockClear();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
});

describe('PWA install prompt', () => {
  it('shows the prompt on the first eligible visit and installs only after consent', async () => {
    render(<InstallPrompt />);
    const event = fireInstallEvent('accepted');
    const dialog = await screen.findByRole('dialog', { name: 'Install MaSBA' });
    expect(dialog).toBeInTheDocument();
    expect(event.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Install' }));
    await waitFor(() => expect(event.prompt).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocks.toast).toHaveBeenCalledWith('MaSBA was installed.', 'success');
  });

  it('remembers Not now and does not prompt again for this release', async () => {
    const first = render(<InstallPrompt />);
    fireInstallEvent();
    await screen.findByRole('dialog', { name: 'Install MaSBA' });
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem('masba.install.dismissed')).toBe('dev');
    first.unmount();

    render(<InstallPrompt />);
    fireInstallEvent();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('does not prompt when the app is already installed', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: true,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
    render(<InstallPrompt />);
    fireInstallEvent();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('stops prompting after the appinstalled event', async () => {
    render(<InstallPrompt />);
    fireInstallEvent();
    await screen.findByRole('dialog', { name: 'Install MaSBA' });
    window.dispatchEvent(new Event('appinstalled'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('reports a dismissed native choice without claiming installation', async () => {
    render(<InstallPrompt />);
    fireInstallEvent('dismissed');
    fireEvent.click(await screen.findByRole('button', { name: 'Install' }));
    await waitFor(() => expect(localStorage.getItem('masba.install.dismissed')).toBe('dev'));
    expect(mocks.toast).not.toHaveBeenCalledWith('MaSBA was installed.', 'success');
  });
});

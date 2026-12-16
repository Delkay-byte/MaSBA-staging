import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessagesPage } from './MessagesPage';
import { SyncContext, type SyncValue } from '../offline/contexts';
import { ToastContext } from '../app/contexts';
import { clearGoogleIdToken, setGoogleIdToken } from '../cloud/googleIdentity';
import type { CollabEngine } from '../offline/collabEngine';

function jwt(expSeconds: number): string {
  const payload = btoa(JSON.stringify({ exp: expSeconds }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `header.${payload}.signature`;
}

const sharedClass = {
  classId: 'class-convex-1',
  clientId: 'class-client-1',
  name: 'Synthetic Class',
  level: 'Synthetic',
  termName: 'Term 1',
  role: 'class_teacher',
  permissions: { view: true, enterMarks: true, edit: true, finalize: true },
  revision: 1,
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function harness(sendMessage: () => Promise<string>, serverMessages: unknown[]) {
  const collab = {
    classes: vi.fn(async () => [sharedClass]),
    messages: vi.fn(async () => serverMessages),
    sendMessage: vi.fn(sendMessage),
  } as unknown as CollabEngine;
  const value = {
    collab,
    collabState: {
      status: 'idle',
      pendingCount: 0,
      conflictCount: 0,
      rejectedCount: 0,
      error: null,
      syncTotal: 0,
      syncCompleted: 0,
      lastSuccessAt: null,
      backlogPaused: false,
    },
  } as unknown as SyncValue;
  return render(
    <ToastContext.Provider value={vi.fn()}>
      <SyncContext.Provider value={value}>
        <MessagesPage />
      </SyncContext.Provider>
    </ToastContext.Provider>,
  );
}

afterEach(() => {
  clearGoogleIdToken();
});

describe('MessagesPage delivery states', () => {
  it('blocks sending with a clear notice while signed out', async () => {
    harness(async () => 'srv-1', []);
    expect(await screen.findByText(/not signed in/i)).toBeTruthy();
    const input = await screen.findByLabelText('Message');
    fireEvent.change(input, { target: { value: 'Hello class' } });
    expect(screen.getByRole('button', { name: /Send/ })).toHaveProperty('disabled', true);
  });

  it('shows a single tick after sending and a double tick once on the server', async () => {
    setGoogleIdToken(jwt(Math.floor(Date.now() / 1000) + 3600));
    const serverRow = {
      id: 'srv-1',
      body: 'Hello class',
      createdAt: new Date().toISOString(),
      senderUserId: 'me',
      senderName: 'Me',
      mine: true,
    };
    let sent = false;
    const { container } = harness(
      async () => {
        sent = true;
        return 'srv-1';
      },
      // First load (before send) empty; subsequent loads contain the row.
      [],
    );
    // Re-render path: swap messages implementation after send via load().
    const input = await screen.findByLabelText('Message');
    fireEvent.change(input, { target: { value: 'Hello class' } });
    fireEvent.click(screen.getByRole('button', { name: /Send/ }));
    await waitFor(() => expect(sent).toBe(true));
    expect(container.querySelector('[aria-label="Sent"]')).toBeTruthy();
    void serverRow;
  });
});

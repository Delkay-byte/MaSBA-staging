/**
 * Google ID tokens for Convex identity.
 *
 * This is separate from the Drive OAuth access token. Convex verifies the ID
 * token's issuer, audience, signature and expiry. Both tokens live in memory.
 */

interface GoogleIdClient {
  initialize(config: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    auto_select?: boolean;
    ux_mode?: 'popup' | 'redirect';
  }): void;
  prompt(
    momentListener?: (notification: {
      isNotDisplayed(): boolean;
      isSkippedMoment(): boolean;
      isDismissedMoment(): boolean;
      getNotDisplayedReason(): string;
    }) => void,
  ): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
  disableAutoSelect(): void;
}

let token: { value: string; expiresAt: number } | null = null;
let loader: Promise<GoogleIdClient> | null = null;

export type GoogleAuthStatus = 'signed-out' | 'signed-in' | 'expired';

const authListeners = new Set<() => void>();
let expiryTimer: ReturnType<typeof setTimeout> | null = null;

function notifyAuthListeners(): void {
  authListeners.forEach((listener) => listener());
}

export function getGoogleAuthStatus(): GoogleAuthStatus {
  if (!token) return 'signed-out';
  if (Date.now() > token.expiresAt - 60_000) return 'expired';
  return 'signed-in';
}

export function subscribeGoogleAuth(listener: () => void): () => void {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

function scheduleExpiryNotification(): void {
  if (expiryTimer) clearTimeout(expiryTimer);
  expiryTimer = null;
  if (!token) return;
  const delay = Math.max(0, token.expiresAt - 60_000 - Date.now());
  expiryTimer = setTimeout(notifyAuthListeners, delay);
  if (typeof expiryTimer === 'object' && expiryTimer && 'unref' in expiryTimer) {
    (expiryTimer as { unref?: () => void }).unref?.();
  }
}

function expiryFromJwt(jwt: string): number {
  try {
    const payload = jwt.split('.')[1];
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(
      atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')),
    ) as {
      exp?: number;
    };
    return decoded.exp ? decoded.exp * 1000 : Date.now() + 50 * 60_000;
  } catch {
    return Date.now() + 50 * 60_000;
  }
}

export function setGoogleIdToken(credential: string): void {
  token = { value: credential, expiresAt: expiryFromJwt(credential) };
  scheduleExpiryNotification();
  notifyAuthListeners();
}

export function getGoogleIdToken(): string | null {
  if (!token) return null;
  if (Date.now() > token.expiresAt - 60_000) return null;
  return token.value;
}

export function clearGoogleIdToken(): void {
  token = null;
  if (expiryTimer) clearTimeout(expiryTimer);
  expiryTimer = null;
  notifyAuthListeners();
}

function loadGis(): Promise<GoogleIdClient> {
  if (loader) return loader;
  loader = new Promise((resolve, reject) => {
    const finish = () => {
      const client = (window as unknown as { google?: { accounts?: { id?: GoogleIdClient } } })
        .google?.accounts?.id;
      if (client) resolve(client);
      else reject(new Error('Google sign-in is unavailable in this browser.'));
    };
    if (
      (window as unknown as { google?: { accounts?: { id?: GoogleIdClient } } }).google?.accounts
        ?.id
    ) {
      finish();
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>('script[data-gis]');
    if (existing) {
      existing.addEventListener('load', finish);
      existing.addEventListener('error', () => reject(new Error('Could not load Google sign-in.')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.gis = 'true';
    script.onload = finish;
    script.onerror = () => reject(new Error('Could not load Google sign-in.'));
    document.head.appendChild(script);
  });
  return loader;
}

/** Obtains a Google ID token. The prompt may be suppressed by browser settings. */
export async function promptGoogleIdentity(clientId: string): Promise<string> {
  if (!clientId) throw new Error('Google client ID is not configured.');
  const client = await loadGis();
  return new Promise((resolve, reject) => {
    let settled = false;
    client.initialize({
      client_id: clientId,
      auto_select: false,
      ux_mode: 'popup',
      callback: (response) => {
        if (response.credential) {
          settled = true;
          setGoogleIdToken(response.credential);
          resolve(response.credential);
        } else if (!settled) {
          reject(new Error('Google did not return a sign-in token.'));
        }
      },
    });
    client.prompt((notification) => {
      if (settled) return;
      if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
        reject(
          new Error(
            `Google sign-in was not shown (${notification.getNotDisplayedReason?.() ?? 'suppressed'}). Allow third-party sign-in and try again.`,
          ),
        );
      }
    });
  });
}

/** Renders Google's official button, which is more reliable than One Tap. */
export async function renderGoogleButton(
  parent: HTMLElement,
  clientId: string,
  onToken: (token: string) => void,
): Promise<void> {
  const client = await loadGis();
  client.initialize({
    client_id: clientId,
    auto_select: false,
    ux_mode: 'popup',
    callback: (response) => {
      if (response.credential) {
        setGoogleIdToken(response.credential);
        onToken(response.credential);
      }
    },
  });
  client.renderButton(parent, {
    theme: 'filled_black',
    size: 'large',
    text: 'signin_with',
    shape: 'rectangular',
  });
}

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
let activeClientId: string | null =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_GOOGLE_CLIENT_ID) || null;
let renewing: Promise<boolean> | null = null;
const SESSION_FLAG = 'masba.google.active';

export type GoogleAuthStatus = 'signed-out' | 'signed-in' | 'expired';

const authListeners = new Set<() => void>();
let expiryTimer: ReturnType<typeof setTimeout> | null = null;
let renewTimer: ReturnType<typeof setTimeout> | null = null;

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

/**
 * Ask Google Identity Services for a fresh ID token before the current one
 * expires. This uses Google's supported auto-select path and never stores a
 * refresh token or access token. If Google needs the teacher to confirm, the
 * token expires normally and the app shows a reconnect prompt instead.
 */
function scheduleSilentRenewal(): void {
  if (renewTimer) clearTimeout(renewTimer);
  renewTimer = null;
  if (!token || !activeClientId) return;
  const delay = Math.max(0, token.expiresAt - 5 * 60_000 - Date.now());
  renewTimer = setTimeout(() => void renewGoogleIdToken(), delay);
  if (typeof renewTimer === 'object' && renewTimer && 'unref' in renewTimer) {
    (renewTimer as { unref?: () => void }).unref?.();
  }
}

export async function renewGoogleIdToken(): Promise<boolean> {
  if (renewing) return renewing;
  if (!activeClientId) return false;
  if (token && Date.now() < token.expiresAt - 2 * 60_000) return true;
  const clientId = activeClientId;
  renewing = (async () => {
    try {
      const client = await loadGis();
      const renewed = await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (value: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          resolve(value);
        };
        const timeout = setTimeout(() => finish(false), 6000);
        client.initialize({
          client_id: clientId,
          auto_select: true,
          ux_mode: 'popup',
          callback: (response) => {
            if (response.credential) {
              setGoogleIdToken(response.credential);
              finish(true);
            } else {
              finish(false);
            }
          },
        });
        client.prompt((notification) => {
          if (
            notification.isNotDisplayed() ||
            notification.isSkippedMoment() ||
            notification.isDismissedMoment()
          ) {
            finish(false);
          }
        });
      });
      if (!renewed && Date.now() > (token?.expiresAt ?? 0) - 60_000) notifyAuthListeners();
      return renewed;
    } catch {
      if (Date.now() > (token?.expiresAt ?? 0) - 60_000) notifyAuthListeners();
      return false;
    } finally {
      renewing = null;
    }
  })();
  return renewing;
}

if (typeof window !== 'undefined') {
  const tryRenewIfNeeded = () => {
    if (!activeClientId || !token) return;
    if (Date.now() > token.expiresAt - 60_000) void renewGoogleIdToken();
  };
  window.addEventListener('online', tryRenewIfNeeded);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') tryRenewIfNeeded();
  });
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
  try {
    sessionStorage.setItem(SESSION_FLAG, '1');
  } catch {
    // Private browsing may block storage; the in-memory session still works.
  }
  scheduleExpiryNotification();
  scheduleSilentRenewal();
  notifyAuthListeners();
}

/**
 * Restores MaSBA's Google identity after a page reload by asking Google for a
 * new ID token through the browser's existing Google session. No token is
 * stored by MaSBA. Only a non-secret "was active" flag survives the reload.
 */
export async function restoreGoogleSession(): Promise<boolean> {
  if (token && getGoogleAuthStatus() === 'signed-in') return true;
  if (!activeClientId) activeClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || null;
  let wasActive = false;
  try {
    wasActive = sessionStorage.getItem(SESSION_FLAG) === '1';
  } catch {
    wasActive = false;
  }
  if (!wasActive || !activeClientId) return false;
  if (!token) return renewGoogleIdToken();
  notifyAuthListeners();
  return renewGoogleIdToken();
}

export function getGoogleIdToken(): string | null {
  if (!token) return null;
  if (Date.now() > token.expiresAt - 60_000) return null;
  return token.value;
}

export function clearGoogleIdToken(): void {
  token = null;
  try {
    sessionStorage.removeItem(SESSION_FLAG);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
  if (expiryTimer) clearTimeout(expiryTimer);
  expiryTimer = null;
  if (renewTimer) clearTimeout(renewTimer);
  renewTimer = null;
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
  activeClientId = clientId;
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
  activeClientId = clientId;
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

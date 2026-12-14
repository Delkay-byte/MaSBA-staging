/**
 * Google Identity Services browser token model.
 *
 * The OAuth client ID is public configuration. Access tokens are short-lived,
 * kept in memory only, and never written to localStorage, IndexedDB or logs.
 */

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}

interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    hint?: string;
    callback: (response: TokenResponse) => void;
    error_callback?: (error: unknown) => void;
  }): TokenClient;
  revoke?: (token: string, callback?: () => void) => void;
}

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } };
  }
}

let token: { value: string; expiresAt: number } | null = null;
let gisPromise: Promise<void> | null = null;

function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-gis]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Could not load Google sign-in.')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.gis = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load Google sign-in.'));
    document.head.appendChild(script);
  });
  return gisPromise;
}

export function getAccessToken(): string | null {
  if (!token) return null;
  // Refresh one minute before expiry through a user-driven interaction.
  if (Date.now() > token.expiresAt - 60_000) return null;
  return token.value;
}

export function clearAccessToken(): void {
  token = null;
}

export async function connectGoogle(
  clientId: string,
  options: { hint?: string; forceConsent?: boolean } = {},
): Promise<string> {
  if (!clientId) throw new Error('Google client ID is not configured.');
  await loadGis();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) throw new Error('Google sign-in is unavailable in this browser.');

  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_FILE_SCOPE,
      hint: options.hint,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description ||
                response.error ||
                'Google authorisation was not granted.',
            ),
          );
          return;
        }
        token = {
          value: response.access_token,
          expiresAt: Date.now() + (response.expires_in ?? 3600) * 1000,
        };
        resolve(response.access_token);
      },
      error_callback: () => reject(new Error('Google authorisation was closed.')),
    });
    client.requestAccessToken({ prompt: options.forceConsent ? 'consent' : '' });
  });
}

export function disconnectGoogle(): void {
  if (token && window.google?.accounts?.oauth2?.revoke) {
    window.google.accounts.oauth2.revoke(token.value);
  }
  clearAccessToken();
}

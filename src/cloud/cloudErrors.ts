/**
 * Turns low-level failures into explanations a teacher can act on.
 *
 * A bare "Failed to fetch" hides four very different causes: no network, a
 * blocked backend address, an unavailable backend and an expired session.
 */

let lastViolation: { directive: string; at: number } | null = null;

/** Records a CSP block so the sign-in error can name the real cause. */
export function installCspViolationListener(target: Document = document): void {
  target.addEventListener('securitypolicyviolation', (event) => {
    lastViolation = {
      directive: event.effectiveDirective || event.violatedDirective || 'unknown',
      at: Date.now(),
    };
  });
}

export function recentCspViolation(withinMs = 60_000): string | null {
  if (!lastViolation) return null;
  return Date.now() - lastViolation.at <= withinMs ? lastViolation.directive : null;
}

export function resetCspViolation(): void {
  lastViolation = null;
}

export type SignInFailure =
  | 'offline'
  | 'blocked'
  | 'backend-unreachable'
  | 'session-expired'
  | 'cancelled'
  | 'config'
  | 'bootstrap-failed'
  | 'unknown';

const MESSAGES: Record<SignInFailure, string> = {
  offline:
    'You are offline. Your records are safe on this device. Reconnect to the internet, then sign in again.',
  blocked:
    'Sign-in reached Google but the app could not connect to the MaSBA backend: the build’s security policy blocks the backend address. This is a configuration fault, not your account. Report it with the release version from Settings.',
  'backend-unreachable':
    'The MaSBA backend could not be reached. Check your internet connection and try again. Nothing was saved or changed.',
  'session-expired':
    'MaSBA’s Google sign-in needs renewal. Your Gmail may still be signed in. Your work on this device is safe. Reconnect to continue.',
  cancelled: 'Sign-in was cancelled. Nothing was changed.',
  config:
    'Google sign-in is not configured for this build, or this address is not allowed for the Google client. No account change was made.',
  'bootstrap-failed':
    'Google sign-in worked, but setting up your teacher account failed. You are not signed in, and your data on this device is unchanged. Try again or contact support.',
  unknown: 'Sign-in failed. Nothing was changed. Try again, or use the app on this device only.',
};

export function signInMessage(failure: SignInFailure): string {
  return MESSAGES[failure];
}

export function classifySignInError(
  error: unknown,
  options: { online?: boolean; violatedDirective?: string | null } = {},
): SignInFailure {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/cancel|dismiss|closed|denied/i.test(message)) return 'cancelled';
  if (/not configured|client id|origin is not allowed|invalid_client/i.test(message)) {
    return 'config';
  }
  if (/expired|unauthenticated|sign in with google/i.test(message)) return 'session-expired';
  if (options.online === false || /network|offline/i.test(message)) return 'offline';
  if (options.violatedDirective || /content security policy/i.test(message)) return 'blocked';
  if (/fetch|timeout|503|500|502|504|unavailable|load failed/i.test(message)) {
    return 'backend-unreachable';
  }
  return 'unknown';
}

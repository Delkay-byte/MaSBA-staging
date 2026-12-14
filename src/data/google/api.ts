import { AuthExpiredError, OfflineError } from '../repository';

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface GoogleRequestOptions {
  method?: string;
  body?: unknown;
  rawBody?: BodyInit;
  contentType?: string;
  parse?: 'json' | 'text';
  retries?: number;
  signal?: AbortSignal;
}

/**
 * Minimal Google API client with bounded exponential backoff. Never logs
 * tokens, request headers or response bodies that could contain learner data.
 */
export async function googleFetch<T>(
  url: string,
  token: string,
  options: GoogleRequestOptions = {},
): Promise<T> {
  const {
    method = 'GET',
    body,
    rawBody,
    contentType,
    parse = 'json',
    retries = 3,
    signal,
  } = options;
  let attempt = 0;
  let lastError: unknown;

  while (attempt <= retries) {
    try {
      const response = await fetch(url, {
        method,
        signal,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined && rawBody === undefined
            ? {}
            : { 'Content-Type': contentType ?? 'application/json' }),
        },
        body:
          rawBody !== undefined ? rawBody : body === undefined ? undefined : JSON.stringify(body),
      });

      if (response.status === 401) {
        throw new AuthExpiredError();
      }
      if (RETRYABLE_STATUS.has(response.status) && attempt < retries) {
        const retryAfter = Number(response.headers.get('Retry-After'));
        const delay =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : Math.min(30_000, 1000 * 2 ** attempt);
        await sleep(delay);
        attempt += 1;
        continue;
      }
      if (!response.ok) {
        // Do not echo Google's raw body: it can contain file IDs or account data.
        if (response.status === 403) {
          throw new Error(
            'Google Drive refused this action. Check that the account has access to the MaSBA data file.',
          );
        }
        if (response.status === 404) {
          throw new Error('The MaSBA data file was not found in this Google Drive.');
        }
        throw new Error(`Google request failed (${response.status}).`);
      }
      if (response.status === 204) return undefined as T;
      if (parse === 'text') return (await response.text()) as T;
      return (await response.json()) as T;
    } catch (error) {
      lastError = error;
      if (error instanceof AuthExpiredError) throw error;
      const networkFailure = error instanceof TypeError;
      if ((networkFailure || error instanceof OfflineError) && attempt < retries) {
        await sleep(Math.min(30_000, 1000 * 2 ** attempt));
        attempt += 1;
        continue;
      }
      if (networkFailure) throw new OfflineError();
      throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Google request failed.');
}

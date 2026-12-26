import { showToast } from '@devvit/web/client';
import { GUEST_HEADER } from '../../shared/guest';
import { isRetryableStatus, withRetry } from '../../shared/retry';
import { savedGuestId } from './guest';

/** A request the server answered with an error status. */
export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** A phone that loses signal can leave a request hanging for minutes. */
const TIMEOUT_MS = 15_000;

/** Calls the Pitched server. Throws an Error with a readable message on failure. */
export const request = async <T>(path: string, body?: unknown): Promise<T> => {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  // The server ignores this when it already knows who's playing.
  const guest = savedGuestId();
  if (guest) headers[GUEST_HEADER] = guest;

  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? null : JSON.stringify(body),
      signal: abort.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data === null) {
      const message =
        data && typeof data.message === 'string'
          ? data.message
          : 'Something went wrong on our side. Try again in a moment.';
      throw new ApiError(message, response.ok ? 502 : response.status);
    }
    return data;
  } finally {
    window.clearTimeout(timer);
  }
};

/** For requests that are safe to send twice: tries again if the connection or server hiccups. */
export const requestSafely = <T>(path: string, body?: unknown): Promise<T> =>
  withRetry(() => request<T>(path, body), isRetryable);

/** Shows a Reddit toast; falls back to the console outside Reddit. */
export const toast = (text: string): void => {
  try {
    showToast(text);
  } catch {
    console.info(text);
  }
};

/** Whether a failed `request` may work if sent again (network error, 409 or 5xx). */
export const isRetryable = (error: unknown): boolean =>
  isRetryableStatus(error instanceof ApiError ? error.status : undefined);

/** What to tell the player. Browsers' own network errors ("Failed to fetch") mean little to them. */
export const errorText = (error: unknown): string =>
  error instanceof ApiError
    ? error.message
    : 'Couldn’t connect. Check your internet and try again.';

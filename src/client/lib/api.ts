import { showToast } from '@devvit/web/client';
import { GUEST_HEADER } from '../../shared/guest';
import { isRetryableStatus } from '../../shared/retry';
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

/** Calls the Pitched server. Throws an Error with a readable message on failure. */
export const request = async <T>(path: string, body?: unknown): Promise<T> => {
  // A logged-out player's ID (see lib/guest.ts). The server ignores it when logged in.
  const guest = savedGuestId();
  const headers: Record<string, string> = guest
    ? { [GUEST_HEADER]: guest }
    : {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      data && typeof data.message === 'string'
        ? data.message
        : `Something went wrong (${response.status}).`;
    throw new ApiError(message, response.status);
  }
  return data;
};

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

export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : 'Something went wrong.';

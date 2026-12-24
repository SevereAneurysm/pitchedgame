import { showToast } from '@devvit/web/client';
import { isRetryableStatus } from '../../shared/retry';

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
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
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

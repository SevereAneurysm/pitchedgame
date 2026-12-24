// Retrying a request that failed for a reason that may clear on its own.

/** How long to wait before each retry. Two retries: after 0.5 s, then 1.5 s. */
export const RETRY_DELAYS_MS: readonly number[] = [500, 1500];

/**
 * Whether a failed request is worth sending again.
 * `status` is the HTTP status, or `undefined` when no response came back (network error).
 * 409 means another request for the same thing is still running; 5xx is a server hiccup.
 * Other 4xx answers (bad input, not logged in) won't change on a retry.
 */
export const isRetryableStatus = (status: number | undefined): boolean =>
  status === undefined || status === 409 || status >= 500;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `task`, and runs it again after each delay in `delaysMs` while it keeps failing
 * with an error `shouldRetry` accepts. Throws the last error if every try fails.
 */
export const withRetry = async <T>(
  task: () => Promise<T>,
  shouldRetry: (error: unknown) => boolean,
  delaysMs: readonly number[] = RETRY_DELAYS_MS,
  wait: (ms: number) => Promise<void> = sleep
): Promise<T> => {
  for (let i = 0; ; i++) {
    try {
      return await task();
    } catch (error) {
      const delay = delaysMs[i];
      if (delay === undefined || !shouldRetry(error)) throw error;
      await wait(delay);
    }
  }
};

import type { InitResponse } from './api.ts';

/**
 * An answer from the server that waited `ms` before anything used it. The time to the next puzzle
 * and the clock of a Tuning game under way both kept going in the meantime.
 */
export const afterWaiting = (data: InitResponse, ms: number): InitResponse => ({
  ...data,
  nextInMs: data.nextInMs - ms,
  tuning:
    data.tuning.status === 'playing'
      ? { ...data.tuning, elapsedMs: data.tuning.elapsedMs + ms }
      : data.tuning,
});

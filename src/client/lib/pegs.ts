// Where this browser keeps your pegs while you tune, so reopening the post doesn't lose them.
// Storage can be unavailable. Then nothing breaks: the pegs just start from the beginning.

import type { TuningPuzzle } from '../../shared/tuning';

/** Tied to the exact puzzle, so pegs are never put back on a different instrument. */
export const pegsKey = (puzzle: number, day: TuningPuzzle): string =>
  `pitched:pegs:${puzzle}:${day.instrument.id}:${day.strings
    .map((s) => s.startCents)
    .join(',')}`;

/** How far each peg has been turned, in degrees. */
export const loadPegs = (key: string, count: number): number[] => {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? '');
    if (
      Array.isArray(value) &&
      value.length === count &&
      value.every((v) => typeof v === 'number' && Number.isFinite(v))
    )
      return value.map(Number);
  } catch {
    // Nothing saved, or a damaged save.
  }
  return Array.from({ length: count }, () => 0);
};

export const savePegs = (key: string, degrees: number[]): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(degrees));
  } catch {
    // Not saved.
  }
};

export const clearPegs = (key: string): void => {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
};

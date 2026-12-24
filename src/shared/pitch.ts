// Pitch maths for Tuning.
//
// Every error is measured in cents (1/100 of a semitone), never in Hz.
// We hear pitch on a log scale: 5 Hz off at A2 (110 Hz) is about 78 cents and sounds
// plainly wrong, while 5 Hz off at A5 (880 Hz) is about 10 cents. Cents make every
// string equally fair.

import { MARK_EMOJI, type Mark } from './game.ts';

export const midiToHz = (midi: number): number =>
  440 * Math.pow(2, (midi - 69) / 12);

/** `hz` moved up (positive) or down (negative) by some cents. */
export const shiftCents = (hz: number, cents: number): number =>
  hz * Math.pow(2, cents / 1200);

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
/** For tunings written in flats, like half a step down (E♭ A♭ D♭ G♭). */
const FLAT_NAMES = [
  'C',
  'D♭',
  'D',
  'E♭',
  'E',
  'F',
  'G♭',
  'G',
  'A♭',
  'A',
  'B♭',
  'B',
];

/** The note without its octave, e.g. "F♯". */
export const pitchClassName = (midi: number, flats = false): string =>
  (flats ? FLAT_NAMES : NAMES)[((midi % 12) + 12) % 12] ?? '?';

/** e.g. 69 -> "A4", 61 -> "C♯4" (or "D♭4" with `flats`) */
export const noteName = (midi: number, flats = false): string =>
  `${pitchClassName(midi, flats)}${Math.floor(midi / 12) - 1}`;

/** "12¢ sharp", "4¢ flat" or "Spot on". */
export const describeCents = (cents: number): string => {
  const rounded = Math.round(cents);
  if (rounded === 0) return 'Spot on';
  return `${Math.abs(rounded)}¢ ${rounded > 0 ? 'sharp' : 'flat'}`;
};

// ---------- Accuracy ----------

/**
 * How much of the points a string keeps, from 1 (exact) down towards 0.
 *
 *   accuracy = e^-(|cents| / 35)^1.3
 *
 *   0¢ -> 100%   5¢ -> 92%   10¢ -> 82%   25¢ -> 53%   50¢ -> 20%   100¢ -> 2%
 *
 * Small errors barely cost anything (most people can't hear 5¢), a quarter of a
 * semitone costs about half, and a semitone or more is worth almost nothing.
 */
export const accuracyFor = (cents: number): number =>
  Number.isFinite(cents) ? Math.exp(-Math.pow(Math.abs(cents) / 35, 1.3)) : 0;

/** Memory's marks, plus one for a string that's spot on. */
export type TuningMark = Mark | 'bullseye';

/** 🎯 within 3¢, 🟩 within 10¢, 🟨 within 25¢ (a quarter of a semitone), 🟥 anything else. */
export const tuningMark = (cents: number): TuningMark => {
  const off = Math.abs(cents);
  if (off <= 3) return 'bullseye';
  if (off <= 10) return 'green';
  if (off <= 25) return 'yellow';
  return 'red';
};

export const TUNING_MARK_EMOJI: Record<TuningMark, string> = {
  ...MARK_EMOJI,
  bullseye: '🎯',
};

/** The mean of the absolute errors, in cents. */
export const averageError = (cents: readonly number[]): number =>
  cents.length === 0
    ? 0
    : cents.reduce((sum, c) => sum + Math.abs(c), 0) / cents.length;

/** e.g. 75 -> "1:15" */
export const formatClock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

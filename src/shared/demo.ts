// The moving pictures: how each game works (in the help), and the little show on the feed post.
//
// Everything here is worked out from how long the picture has been running, so any moment can be
// jumped to, held still or tested. The marks come from the games' real rules.

import { markNote, MEMORY_LISTENS, type Mark } from './game.ts';
import { tuningMark, type TuningMark } from './pitch.ts';

export type DemoStep = {
  /** When this step starts, in ms. */
  at: number;
  caption: string;
  /** The moment that sums it up, for people who have animations turned off. */
  still: number;
};

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** Starts and stops gently. */
const ease = (p: number): number =>
  p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;

/** How far through a stretch of time we are, from 0 to 1. */
const through = (ms: number, from: number, to: number): number =>
  clamp01((ms - from) / (to - from));

/** The step showing at `ms`. */
export const stepAt = (steps: readonly DemoStep[], ms: number): number =>
  Math.max(
    0,
    steps.findLastIndex((s) => s.at <= ms)
  );

// ---------- Memory ----------

/** Made up for the demo, so it can't give a real puzzle away. */
export const DEMO_TUNE: readonly number[] = [64, 67, 72, 69];
/** One slip, on the neighbouring key. */
export const DEMO_PLAYED: readonly number[] = [64, 67, 71, 69];
export const DEMO_MARKS: readonly Mark[] = DEMO_TUNE.map((target, i) =>
  markNote(target, DEMO_PLAYED[i] ?? target)
);

const LISTEN = { from: 400, gap: 420, lit: 330 };
const PLAY = { from: 2950, gap: 440, lit: 200 };
const MARK = { from: 5000, gap: 320, lit: 280 };

export const MEMORY_DEMO_MS = 7600;
export const MEMORY_STEPS: readonly DemoStep[] = [
  {
    at: 0,
    caption: `Listen to a melody, up to ${MEMORY_LISTENS} times.`,
    still: 1300,
  },
  { at: 2400, caption: 'Play it back from memory.', still: 3900 },
  { at: 4700, caption: 'See how close you got!', still: 7500 },
];

type Beat = { from: number; gap: number; lit: number };

/** Notes started by now, and the one sounding (or -1). */
const beatAt = (beat: Beat, ms: number): { count: number; now: number } => {
  const since = ms - beat.from;
  if (since < 0) return { count: 0, now: -1 };
  const i = Math.floor(since / beat.gap);
  return {
    count: Math.min(DEMO_TUNE.length, i + 1),
    now: i < DEMO_TUNE.length && since - i * beat.gap < beat.lit ? i : -1,
  };
};

export type MemoryDemo = {
  /** The key lit up, and its colour. */
  key: { midi: number; state: 'lit' | 'pressed' | Mark } | null;
  /** The finger: which note it's on or heading for, or null when it's away. */
  finger: { note: number; down: boolean } | null;
  played: number;
  marked: number;
};

export const memoryDemo = (ms: number): MemoryDemo => {
  const step = stepAt(MEMORY_STEPS, ms);
  if (step === 0) {
    const { now } = beatAt(LISTEN, ms);
    const midi = DEMO_TUNE[now];
    return {
      key: midi === undefined ? null : { midi, state: 'lit' },
      finger: null,
      played: 0,
      marked: 0,
    };
  }
  if (step === 1) {
    const { count, now } = beatAt(PLAY, ms);
    const midi = DEMO_PLAYED[now];
    // Between taps it's already on its way to the next key.
    const note = now >= 0 ? now : Math.min(count, DEMO_TUNE.length - 1);
    return {
      key: midi === undefined ? null : { midi, state: 'pressed' },
      finger: { note, down: now >= 0 },
      played: count,
      marked: 0,
    };
  }
  const { count, now } = beatAt(MARK, ms);
  const midi = DEMO_PLAYED[now];
  const mark = DEMO_MARKS[now];
  return {
    key:
      midi === undefined || mark === undefined ? null : { midi, state: mark },
    finger: null,
    played: DEMO_TUNE.length,
    marked: count,
  };
};

// ---------- Tuning ----------

/** How flat the string starts, and how far the peg turns to fix it. */
const START_CENTS = -60;
const TURN_DEGREES = 240;
export const TURN_MS = 2000;
/** One wobble there and back. Slow enough to see. */
const WOBBLE_MS = 130;

export type StringTurn = {
  cents: number;
  degrees: number;
  /** How far the string has swung to one side: -1 to 1, and 0 when it's still. */
  sway: number;
  mark: TuningMark;
  tuned: boolean;
};

/** One peg being turned until its string is right. `ms` counts from when it's grabbed. */
export const stringTurn = (ms: number): StringTurn => {
  const turned = ease(through(ms, 0, TURN_MS));
  const cents = START_CENTS * (1 - turned);
  const mark = tuningMark(cents);
  const tuned = mark === 'bullseye';
  const size = ms < 0 || tuned ? 0 : 0.3 + 0.7 * (cents / START_CENTS);
  return {
    cents,
    degrees: TURN_DEGREES * turned,
    sway: size === 0 ? 0 : size * Math.sin((2 * Math.PI * ms) / WOBBLE_MS),
    mark,
    tuned,
  };
};

const NOTE_TAP = { from: 650, to: 850, rings: 1800 };
const REACH = { from: 1950, to: 2400 };
const GRAB_AT = 2450;
const LET_GO_AT = GRAB_AT + TURN_MS + 150;

export const TUNING_DEMO_MS = 5900;
export const TUNING_STEPS: readonly DemoStep[] = [
  { at: 0, caption: 'Tap a note to hear the goal.', still: 800 },
  { at: 1900, caption: 'Drag the peg until it matches.', still: 4550 },
];

export type TuningDemo = {
  string: StringTurn;
  /** The peg has been grabbed, so the string can be marked. */
  started: boolean;
  /** The finger is on the peg. */
  held: boolean;
  /** The note button is down. */
  tapping: boolean;
  /** How far the goal note has rung out, from 0 to 1, or null when it's quiet. */
  ringing: number | null;
  /** The finger's way from the note (0) to the peg (1), then up with the peg (0 to 1). */
  reach: number;
  drag: number;
  /** The finger is in the picture. */
  finger: boolean;
};

export const tuningDemo = (ms: number): TuningDemo => {
  const turning = ms - GRAB_AT;
  const string = stringTurn(turning);
  const ringing = through(ms, NOTE_TAP.from, NOTE_TAP.rings);
  return {
    string,
    started: turning >= 0,
    held: turning >= 0 && ms < LET_GO_AT,
    tapping: ms >= NOTE_TAP.from && ms < NOTE_TAP.to,
    ringing: ringing > 0 && ringing < 1 ? ringing : null,
    reach: ease(through(ms, REACH.from, REACH.to)),
    drag: string.degrees / TURN_DEGREES,
    finger: ms >= 150 && ms < LET_GO_AT,
  };
};

// ---------- The feed post ----------

/** How long the keyboard or the peg has before the other fades in. */
export const SHOW_MS = 4200;
export const FADE_MS = 500;

/** White keys from the left. A note that comes back lights its key again. */
export const FEED_TUNE: readonly number[] = [0, 2, 4, 2, 5, 4];
const FEED_NOTE = { from: 650, gap: 420, lit: 330 };
const FEED_GRAB_AT = 900;

/** The white key lit at `ms` into the keyboard's turn, or -1. */
export const feedKey = (ms: number): number => {
  const since = ms - FEED_NOTE.from;
  if (since < 0) return -1;
  const i = Math.floor(since / FEED_NOTE.gap);
  return since - i * FEED_NOTE.gap < FEED_NOTE.lit ? (FEED_TUNE[i] ?? -1) : -1;
};

export const feedString = (ms: number): StringTurn =>
  stringTurn(ms - FEED_GRAB_AT);

/**
 * Whose turn it is out of `count` pictures, and how long it's been on. With only one, it fades out
 * and back in instead of jumping to its start.
 */
export const feedTurn = (
  ms: number,
  count: number
): { index: number; at: number; showing: boolean } => {
  const at = ms % SHOW_MS;
  return {
    index: count < 2 ? 0 : Math.floor(ms / SHOW_MS) % count,
    at,
    showing: count > 1 || at < SHOW_MS - FADE_MS,
  };
};

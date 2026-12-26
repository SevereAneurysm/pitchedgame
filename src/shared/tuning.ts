// Tuning: each day brings one instrument with its strings out of tune. Turn the pegs until
// every string matches the day's tuning. Pluck the strings and hear the reference notes as
// often as you like. The score is accuracy times speed, so rushing to "roughly right"
// doesn't pay.

import { createRng } from './random.ts';
import { puzzleName } from './daily.ts';
import { formatPoints } from './game.ts';
import {
  accuracyFor,
  averageError,
  formatClock,
  TUNING_MARK_EMOJI,
  tuningMark,
  type TuningMark,
} from './pitch.ts';

export type Tuning = {
  name: string;
  /** MIDI notes from the lowest string to the highest. */
  notes: readonly number[];
  /** Name its notes with flats (E♭ A♭ D♭ G♭) rather than sharps. */
  flats?: boolean;
};

export type InstrumentId =
  | 'violin'
  | 'viola'
  | 'cello'
  | 'double-bass'
  | 'bass-guitar'
  | 'electric-guitar'
  | 'acoustic-guitar';

export type Instrument = {
  id: InstrumentId;
  name: string;
  /** Bowed instruments are plucked pizzicato here; fretted ones are plucked as normal. */
  family: 'bowed' | 'fretted';
  /** Wooden friction pegs (violin family) or geared machine heads. */
  pegs: 'friction' | 'machine';
  tunings: readonly Tuning[];
};

const GUITAR_TUNINGS: readonly Tuning[] = [
  { name: 'Standard', notes: [40, 45, 50, 55, 59, 64] }, // E A D G B E
  { name: 'Drop D', notes: [38, 45, 50, 55, 59, 64] }, // D A D G B E
  { name: 'Half step down', notes: [39, 44, 49, 54, 58, 63], flats: true }, // E♭ A♭ D♭ G♭ B♭ E♭
  { name: 'DADGAD', notes: [38, 45, 50, 55, 57, 62] }, // D A D G A D
  { name: 'Open G', notes: [38, 43, 50, 55, 59, 62] }, // D G D G B D
  { name: 'Open D', notes: [38, 45, 50, 54, 57, 62] }, // D A D F♯ A D
  { name: 'Open E', notes: [40, 47, 52, 56, 59, 64] }, // E B E G♯ B E
  { name: 'Drop C', notes: [36, 43, 48, 53, 57, 62] }, // C G C F A D
];

export const INSTRUMENTS: readonly Instrument[] = [
  {
    id: 'violin',
    name: 'Violin',
    family: 'bowed',
    pegs: 'friction',
    tunings: [
      { name: 'Standard', notes: [55, 62, 69, 76] }, // G D A E
      { name: 'Cross A', notes: [57, 64, 69, 76] }, // A E A E, a fiddle tuning
    ],
  },
  {
    id: 'viola',
    name: 'Viola',
    family: 'bowed',
    pegs: 'friction',
    tunings: [{ name: 'Standard', notes: [48, 55, 62, 69] }], // C G D A
  },
  {
    id: 'cello',
    name: 'Cello',
    family: 'bowed',
    pegs: 'friction',
    tunings: [{ name: 'Standard', notes: [36, 43, 50, 57] }], // C G D A
  },
  {
    id: 'double-bass',
    name: 'Double bass',
    family: 'bowed',
    pegs: 'machine',
    tunings: [
      { name: 'Orchestral', notes: [28, 33, 38, 43] }, // E A D G
      { name: 'Solo', notes: [30, 35, 40, 45] }, // F♯ B E A
    ],
  },
  {
    id: 'bass-guitar',
    name: 'Bass guitar',
    family: 'fretted',
    pegs: 'machine',
    tunings: [
      { name: 'Standard', notes: [28, 33, 38, 43] }, // E A D G
      { name: 'Drop D', notes: [26, 33, 38, 43] }, // D A D G
      { name: 'Half step down', notes: [27, 32, 37, 42], flats: true }, // E♭ A♭ D♭ G♭
    ],
  },
  {
    id: 'electric-guitar',
    name: 'Electric guitar',
    family: 'fretted',
    pegs: 'machine',
    tunings: GUITAR_TUNINGS,
  },
  {
    id: 'acoustic-guitar',
    name: 'Acoustic guitar',
    family: 'fretted',
    pegs: 'machine',
    tunings: GUITAR_TUNINGS,
  },
];

export const instrumentById = (id: InstrumentId): Instrument => {
  const found = INSTRUMENTS.find((i) => i.id === id);
  if (!found) throw new Error(`Unknown instrument ${id}`);
  return found;
};

/** e.g. "Viola", or "Bass guitar in Drop D" when the tuning isn't the usual one. */
export const tuningTitle = (instrument: Instrument, tuning: Tuning): string =>
  tuning.name === instrument.tunings[0]?.name
    ? instrument.name
    : `${instrument.name} in ${tuning.name}`;

/** A string can't be tuned further than this from its target, either way. */
export const MAX_PEG_CENTS = 600;
/** Strings below C2 (65 Hz) start closer to pitch, so phone speakers can still carry them. */
export const LOW_STRING_MIDI = 36;

export type TuningString = {
  /** The note this string should be tuned to (MIDI). */
  target: number;
  /** Where the string starts, in cents from its target. */
  startCents: number;
  /** How many cents one degree of peg turn moves the string. Different for every peg. */
  centsPerDegree: number;
};

export type TuningPuzzle = {
  instrument: Instrument;
  tuning: Tuning;
  /** Lowest string first. */
  strings: TuningString[];
};

/** The day's Tuning puzzle. The same salt and day always give the same puzzle. */
export const tuningPuzzle = (salt: string, day: number): TuningPuzzle => {
  const rng = createRng(`tuning:${salt}:${day}`);
  const instrument = rng.pick(INSTRUMENTS);
  const tuning = rng.pick(instrument.tunings);
  // Friction pegs are touchy; geared machine heads turn more gently.
  const [slowest, fastest] =
    instrument.pegs === 'friction' ? [0.7, 1.4] : [0.3, 0.8];
  const strings = tuning.notes.map((target) => {
    const sign = rng.next() < 0.5 ? -1 : 1;
    // Always clearly out of tune: 80 to 350 cents (80 to 220 for very low strings).
    const spread = target < LOW_STRING_MIDI ? 141 : 271;
    return {
      target,
      startCents: sign * (80 + rng.int(spread)),
      centsPerDegree:
        Math.round((slowest + rng.next() * (fastest - slowest)) * 1000) / 1000,
    };
  });
  return { instrument, tuning, strings };
};

/** Where a peg turned by `degrees` leaves its string, in cents from the target. */
export const pegCents = (string: TuningString, degrees: number): number =>
  Math.min(
    MAX_PEG_CENTS,
    Math.max(
      -MAX_PEG_CENTS,
      string.startCents + degrees * string.centsPerDegree
    )
  );

// ---------- Settings ----------

export type TuningSettings = {
  /** Only the lowest string has a reference note; tune the rest by ear, relative to it. */
  hard: boolean;
};

export const DEFAULT_TUNING_SETTINGS: TuningSettings = { hard: false };

/** The same top multiplier as Memory, so neither game is worth more. */
export const HARD_MULTIPLIER = 2;
export const TUNING_BASE_POINTS = 1000;
export const TUNING_MAX_POINTS = TUNING_BASE_POINTS * HARD_MULTIPLIER;

export const cleanTuningSettings = (input: unknown): TuningSettings => {
  const hard =
    typeof input === 'object' && input !== null && 'hard' in input
      ? input.hard
      : undefined;
  return {
    hard: typeof hard === 'boolean' ? hard : DEFAULT_TUNING_SETTINGS.hard,
  };
};

/** Strings that have a reference note to listen to. */
export const hasReference = (
  settings: TuningSettings,
  string: number
): boolean => !settings.hard || string === 0;

// ---------- Speed ----------

/** Seconds of full speed credit per string: 45 s for six strings, 30 s for four. */
export const SECONDS_PER_STRING = 7.5;
/** After 4 minutes, speed credit bottoms out. */
export const SLOWEST_SECONDS = 240;
export const MIN_SPEED = 0.4;

export const fullSpeedSeconds = (strings: number): number =>
  SECONDS_PER_STRING * strings;

/** 1.0 up to the full-speed time, falling steadily to 0.4 at 4 minutes and staying there. */
export const speedFactor = (seconds: number, strings = 6): number => {
  const full = fullSpeedSeconds(strings);
  if (!Number.isFinite(seconds) || seconds <= full) return 1;
  if (seconds >= SLOWEST_SECONDS) return MIN_SPEED;
  const t = (seconds - full) / (SLOWEST_SECONDS - full);
  return 1 - t * (1 - MIN_SPEED);
};

// ---------- Scoring ----------

export type TuningGrade = {
  /** Each string's final error in cents (positive = sharp), lowest string first. */
  cents: number[];
  marks: TuningMark[];
  /** 0..1: the mean of each string's accuracy. */
  accuracy: number;
  /** Mean absolute error, in cents. */
  averageCents: number;
  seconds: number;
  speed: number;
  multiplier: number;
  points: number;
};

/** One number per string, each within the peg's range. */
export const readCents = (
  value: unknown,
  strings: number
): number[] | undefined => {
  if (!Array.isArray(value) || value.length !== strings) return undefined;
  const out: number[] = [];
  for (const v of value) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
    if (Math.abs(v) > MAX_PEG_CENTS + 0.001) return undefined;
    out.push(v);
  }
  return out;
};

export const gradeTuning = (
  cents: readonly number[],
  seconds: number,
  settings: TuningSettings
): TuningGrade => {
  const accuracy =
    cents.length === 0
      ? 0
      : cents.reduce((sum, c) => sum + accuracyFor(c), 0) / cents.length;
  const speed = speedFactor(seconds, cents.length);
  const multiplier = settings.hard ? HARD_MULTIPLIER : 1;
  return {
    cents: [...cents],
    marks: cents.map(tuningMark),
    accuracy,
    averageCents: averageError(cents),
    seconds,
    speed,
    multiplier,
    points: Math.round(TUNING_BASE_POINTS * accuracy * speed * multiplier),
  };
};

// ---------- Display ----------

export type TuningSummary = {
  /** The number players see, or null before launch. */
  number: number | null;
  settings: TuningSettings;
  grade: TuningGrade;
};

/**
 * The small auto-generated line at the bottom of a Tuning comment.
 * It never names the instrument: people read the comments before they've opened the case.
 */
export const tuningResultLine = (r: TuningSummary): string =>
  [
    puzzleName(r.number),
    'Tuning',
    `Score: ${formatPoints(r.grade.points)}/${formatPoints(TUNING_MAX_POINTS)}`,
    `Average: ${Math.round(r.grade.averageCents)}¢ off`,
    `Time: ${formatClock(r.grade.seconds)}`,
    `Hard mode ${r.settings.hard ? 'on' : 'off'}`,
    r.grade.marks.map((m) => TUNING_MARK_EMOJI[m]).join(''),
  ].join(' | ');

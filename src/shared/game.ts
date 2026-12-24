// Rules of Memory and Zen: difficulty settings, marking, scoring, and the results line.
// Tuning's rules are in tuning.ts.
// Shared by the server (which keeps the official score) and the browser (which shows it).

import { puzzleName } from './daily.ts';

// ---------- Settings ----------

export type LabelMode = 'auto' | 'on' | 'off';

export type Settings = {
  /** Keys light up as the melody plays. Off: +0.5x */
  highlights: boolean;
  /** Sheet music is shown as the melody plays. Off: +0.3x */
  sheet: boolean;
  /** Note names are shown as the melody plays. Off: +0.2x */
  names: boolean;
  /** Ear-only mode only: the first note is marked on the keyboard. No effect on score. */
  guide: boolean;
  /** Small note names printed on the keys. No effect on score. */
  labels: LabelMode;
};

export const DEFAULT_SETTINGS: Settings = {
  highlights: true,
  sheet: false,
  names: false,
  guide: true,
  labels: 'auto',
};

export const BASE_POINTS = 1000;
export const MAX_MULTIPLIER = 2;
export const MAX_POINTS = BASE_POINTS * MAX_MULTIPLIER;
export const MEMORY_LISTENS = 3;

/** 1.0x with every aid on, up to 2.0x with every aid off. The guide note never counts. */
export const multiplier = (s: Settings): number =>
  Math.min(
    MAX_MULTIPLIER,
    Math.round(
      (1 +
        (s.highlights ? 0 : 0.5) +
        (s.sheet ? 0 : 0.3) +
        (s.names ? 0 : 0.2)) *
        10
    ) / 10
  );

/** No highlights, no sheet music, no note names: listening only. */
export const isEarOnly = (s: Settings): boolean =>
  !s.highlights && !s.sheet && !s.names;

/** The first note is marked only in ear-only mode, and only if the guide note is on. */
export const showsGuideNote = (s: Settings): boolean => isEarOnly(s) && s.guide;

/**
 * Key labels, when set to "auto", appear when they help:
 * with note names on (you need them to find "E" on the keyboard),
 * or with highlights on (beginner territory, where they can only help).
 * They stay off for sheet-music and ear-only play, which are musicians' modes.
 */
export const showsKeyLabels = (s: Settings): boolean =>
  s.labels === 'on' || (s.labels === 'auto' && (s.names || s.highlights));

/** Accepts anything and returns valid settings (used on untrusted input). */
export const cleanSettings = (input: unknown): Settings => {
  const source = typeof input === 'object' && input !== null ? input : {};
  const read = (key: string): unknown =>
    Object.prototype.hasOwnProperty.call(source, key)
      ? Object.getOwnPropertyDescriptor(source, key)?.value
      : undefined;
  const bool = (key: keyof Settings, fallback: boolean): boolean => {
    const value = read(key);
    return typeof value === 'boolean' ? value : fallback;
  };
  const labels = read('labels');
  return {
    highlights: bool('highlights', DEFAULT_SETTINGS.highlights),
    sheet: bool('sheet', DEFAULT_SETTINGS.sheet),
    names: bool('names', DEFAULT_SETTINGS.names),
    guide: bool('guide', DEFAULT_SETTINGS.guide),
    labels:
      labels === 'on' || labels === 'off' || labels === 'auto'
        ? labels
        : 'auto',
  };
};

// ---------- Marking ----------

export type Mark = 'green' | 'yellow' | 'red';

/**
 * Green: the right key.
 * Yellow: within a whole tone (a neighbouring key), or the right note in the wrong octave.
 * Red: anything else.
 */
export const markNote = (target: number, played: number): Mark => {
  const distance = Math.abs(target - played);
  if (distance === 0) return 'green';
  if (distance <= 2 || distance % 12 === 0) return 'yellow';
  return 'red';
};

export type Grade = {
  marks: Mark[];
  /** Reds count 1, yellows count 0.5. */
  mistakes: number;
  /** 0..1: share of the melody you got right (a yellow is half right). */
  accuracy: number;
  /** 0..1: share of the available points you keep. */
  fraction: number;
};

/**
 * Score kept = the higher of
 *   the main curve: 1 - (mistakes / (0.6 x notes))^2
 *   a floor:        0.2 x accuracy
 * Each mistake costs more than the one before (one slip is cheap, five hurt a lot),
 * the curve reaches zero once about 60% of the melody is wrong,
 * and the floor still gives a few points for every note you got right.
 */
export const scoreFraction = (mistakes: number, noteCount: number): number => {
  if (noteCount <= 0) return 0;
  const curve = 1 - Math.pow(mistakes / (0.6 * noteCount), 2);
  const floor = 0.2 * (1 - mistakes / noteCount);
  return Math.min(1, Math.max(0, curve, floor));
};

export const gradeAttempt = (
  targets: readonly number[],
  played: readonly number[]
): Grade => {
  const marks = targets.map((target, i) => {
    const note = played[i];
    return note === undefined ? 'red' : markNote(target, note);
  });
  const mistakes = marks.reduce(
    (sum, m) => sum + (m === 'red' ? 1 : m === 'yellow' ? 0.5 : 0),
    0
  );
  const n = targets.length;
  return {
    marks,
    mistakes,
    accuracy: n === 0 ? 0 : 1 - mistakes / n,
    fraction: scoreFraction(mistakes, n),
  };
};

export const pointsFor = (fraction: number, mult: number): number =>
  Math.round(BASE_POINTS * mult * fraction);

// ---------- Zen ----------

export const ZEN_LIVES = 3;
/** A Zen phrase below this accuracy costs a life. */
export const ZEN_PASS_ACCURACY = 0.6;

export type ZenProgress = { index: number; score: number; lives: number };

/** One marked Zen phrase: points are added, and a life is lost under 60% accuracy. */
export const advanceZen = (
  run: ZenProgress,
  accuracy: number,
  points: number
): ZenProgress & { lostLife: boolean; gameOver: boolean } => {
  const lostLife = accuracy < ZEN_PASS_ACCURACY;
  const lives = Math.max(0, run.lives - (lostLife ? 1 : 0));
  return {
    index: run.index + 1,
    score: run.score + points,
    lives,
    lostLife,
    gameOver: lives <= 0,
  };
};

// ---------- Display ----------

export const MARK_EMOJI: Record<Mark, string> = {
  green: '🟩',
  yellow: '🟨',
  red: '🟥',
};

export const formatPoints = (n: number): string =>
  Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const formatPercent = (fraction: number): string =>
  `${Math.round(fraction * 100)}%`;

export const settingsSummary = (s: Settings): string => {
  const onOff = (v: boolean) => (v ? 'on' : 'off');
  const parts = [
    `Highlights ${onOff(s.highlights)}`,
    `Sheet music ${onOff(s.sheet)}`,
    `Note names ${onOff(s.names)}`,
  ];
  if (isEarOnly(s)) parts.push(s.guide ? 'Guide note on' : 'Guide note off 🎯');
  return parts.join(', ');
};

export type ResultSummary = {
  /** The number players see, or null before launch. */
  number: number | null;
  points: number;
  accuracy: number;
  multiplier: number;
  settings: Settings;
  marks: Mark[];
};

/** The small auto-generated line at the bottom of a results comment (Reddit superscript). */
export const resultLine = (r: ResultSummary): string =>
  [
    puzzleName(r.number),
    'Memory',
    `Score: ${formatPoints(r.points)}/${formatPoints(MAX_POINTS)}`,
    `Accuracy: ${formatPercent(r.accuracy)}`,
    `Multiplier: ${r.multiplier.toFixed(1)}x`,
    settingsSummary(r.settings),
    r.marks.map((m) => MARK_EMOJI[m]).join(''),
  ].join(' | ');

export const COMMENT_MAX_LENGTH = 500;

/** The full comment: the player's own words, then the results line in small text. */
export const buildComment = (freeText: string, line: string): string => {
  const text = freeText.trim().slice(0, COMMENT_MAX_LENGTH);
  const small = `^(${line.replace(/[()]/g, '')})`;
  return text ? `${text}\n\n${small}` : small;
};

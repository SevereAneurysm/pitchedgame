// Procedural melodies.
//
// A melody is built like a short folk tune:
// - pick a key (major or minor) and a rhythm made of 1-2 bars of 4/4,
// - pick a simple chord progression that ends on the home chord,
// - walk mostly by step, land on chord notes on the strong beats,
//   follow any leap with a step back, and end on the home note.
// Everything comes from a seeded random generator, so a seed always gives the same tune.

import { createRng, type Rng } from './random.ts';
import { HIGH_MIDI, LOW_MIDI } from './music.ts';

export type Mode = 'major' | 'minor';

export type MelodyNote = {
  midi: number;
  /** Length in beats (quarter note = 1). */
  beats: number;
};

export type Melody = {
  /** Home note of the key, spelled, e.g. "Bb". */
  tonic: string;
  mode: Mode;
  /** Beats per minute. */
  tempo: number;
  notes: MelodyNote[];
  /** The key chord played before the melody, as MIDI notes. */
  chord: number[];
};

export type MelodyOptions = {
  length: number;
  /** Simpler tunes for Zen: smaller leaps, narrower range. */
  simple: boolean;
};

export const MEMORY_LENGTH = 8;

type KeyChoice = { name: string; pitchClass: number };

const MAJOR_KEYS: readonly KeyChoice[] = [
  { name: 'C', pitchClass: 0 },
  { name: 'D', pitchClass: 2 },
  { name: 'Eb', pitchClass: 3 },
  { name: 'E', pitchClass: 4 },
  { name: 'F', pitchClass: 5 },
  { name: 'G', pitchClass: 7 },
  { name: 'A', pitchClass: 9 },
  { name: 'Bb', pitchClass: 10 },
];

const MINOR_KEYS: readonly KeyChoice[] = [
  { name: 'A', pitchClass: 9 },
  { name: 'D', pitchClass: 2 },
  { name: 'E', pitchClass: 4 },
  { name: 'G', pitchClass: 7 },
  { name: 'C', pitchClass: 0 },
  { name: 'B', pitchClass: 11 },
];

const SCALES: Record<Mode, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

// Chords as scale degrees (0 = home note).
const I = [0, 2, 4];
const II = [1, 3, 5];
const IV = [3, 5, 0];
const V = [4, 6, 1];
const VI = [5, 0, 2];

// One chord per half bar. Every progression ends on the home chord.
const TWO_BAR_PROGRESSIONS = [
  [I, IV, V, I],
  [I, VI, V, I],
  [I, II, V, I],
  [I, I, V, I],
  [I, IV, I, I],
];
const ONE_BAR_PROGRESSIONS = [
  [I, I],
  [V, I],
  [IV, I],
];

// Rhythms for one bar of 4/4, by how many notes the bar holds.
const BAR_RHYTHMS: Record<number, number[][]> = {
  3: [
    [1, 1, 2],
    [2, 1, 1],
    [1.5, 0.5, 2],
  ],
  4: [
    [1, 1, 1, 1],
    [1.5, 0.5, 1, 1],
    [1, 1, 1.5, 0.5],
    [2, 1, 0.5, 0.5],
  ],
  5: [
    [1, 0.5, 0.5, 1, 1],
    [0.5, 0.5, 1, 1, 1],
    [1, 1, 0.5, 0.5, 1],
    [1.5, 0.5, 1, 0.5, 0.5],
  ],
};

// Rhythms for the last bar: they finish on a long note.
const FINAL_BAR_RHYTHMS: Record<number, number[][]> = {
  2: [[2, 2]],
  3: [
    [1, 1, 2],
    [1.5, 0.5, 2],
  ],
  4: [
    [0.5, 0.5, 1, 2],
    [1, 0.5, 0.5, 2],
  ],
  5: [[0.5, 0.5, 0.5, 0.5, 2]],
};

const mod = (n: number, m: number): number => ((n % m) + m) % m;

const rhythmFor = (length: number, rng: Rng): number[][] => {
  if (length <= 5) {
    const final = FINAL_BAR_RHYTHMS[length];
    if (!final) throw new Error(`No rhythm for ${length} notes`);
    return [rng.pick(final)];
  }
  const splits: [number, number][] = [];
  for (let first = 3; first <= 5; first++) {
    const second = length - first;
    if (FINAL_BAR_RHYTHMS[second]) splits.push([first, second]);
  }
  const [first, second] = rng.pick(splits);
  return [
    rng.pick(BAR_RHYTHMS[first] ?? []),
    rng.pick(FINAL_BAR_RHYTHMS[second] ?? []),
  ];
};

const range = (from: number, to: number): number[] => {
  const out: number[] = [];
  for (let n = from; n <= to; n++) out.push(n);
  return out;
};

const stepWeight = (size: number, simple: boolean): number => {
  if (simple) return [0.5, 6, 3, 0.6][size] ?? 0;
  // 6 scale steps (a 7th) is left out on purpose: it is hard to sing.
  return [0.6, 6, 3, 1.2, 0.5, 0.2, 0, 0.1][size] ?? 0;
};

const tryGenerate = (rng: Rng, options: MelodyOptions): Melody | undefined => {
  const { length, simple } = options;
  const mode: Mode = rng.next() < 0.7 ? 'major' : 'minor';
  const key = rng.pick(mode === 'major' ? MAJOR_KEYS : MINOR_KEYS);
  const tonicMidi = LOW_MIDI + key.pitchClass;
  const scale = SCALES[mode];

  const toMidi = (degree: number, raised = false): number =>
    tonicMidi +
    12 * Math.floor(degree / 7) +
    (scale[mod(degree, 7)] ?? 0) +
    (raised ? 1 : 0);

  // Which scale degrees fit on the keyboard.
  let low = -7;
  let high = 14;
  while (toMidi(low) < LOW_MIDI) low++;
  while (toMidi(high) > HIGH_MIDI) high--;

  const finals = [0, 7].filter((d) => d >= low && d <= high);
  const final = rng.pick(finals);
  const minDegree = simple ? Math.max(low, final - 4) : low;
  const maxDegree = simple ? Math.min(high, final + 4) : high;

  // Rhythm and where each note starts (in beats).
  const bars = rhythmFor(length, rng);
  const beats = bars.flat();
  const onsets: number[] = [];
  beats.reduce((start, b) => {
    onsets.push(start);
    return start + b;
  }, 0);

  const progression = rng.pick(
    bars.length === 1 ? ONE_BAR_PROGRESSIONS : TWO_BAR_PROGRESSIONS
  );
  const chordAt = (onset: number): number[] =>
    progression[Math.floor(onset / 2)] ?? I;

  const degrees: number[] = [];

  // First note: a note of the first chord, near where the tune will end.
  const firstChord = chordAt(0);
  const first = rng.weighted(
    range(minDegree, maxDegree)
      .filter((d) => firstChord.includes(mod(d, 7)))
      .map((d) => ({
        value: d,
        weight: (mod(d, 7) === 0 ? 1.5 : 1) / (1 + Math.abs(d - final) * 0.35),
      }))
  );
  if (first === undefined) return undefined;
  degrees.push(first);

  // Middle notes: a weighted random walk.
  for (let i = 1; i <= length - 3; i++) {
    const prev = degrees[i - 1] ?? first;
    const prevPrev = degrees[i - 2];
    const lastMove = prevPrev === undefined ? 0 : prev - prevPrev;
    const onset = onsets[i] ?? 0;
    const strong = onset % 2 === 0;
    const chord = chordAt(onset);
    const remaining = length - 1 - i;

    let run = 0;
    for (let j = i - 1; j >= 1; j--) {
      const move = (degrees[j] ?? 0) - (degrees[j - 1] ?? 0);
      if (move !== 0 && Math.sign(move) === Math.sign(lastMove)) run++;
      else break;
    }

    const next = rng.weighted(
      range(minDegree, maxDegree).map((d) => {
        const step = d - prev;
        const size = Math.abs(step);
        let weight = stepWeight(size, simple);
        if (size === 0 && prev === prevPrev) weight = 0;
        if (Math.abs(toMidi(d) - toMidi(prev)) === 6) weight = 0; // no tritone leaps
        if (Math.abs(lastMove) >= 3 && step !== 0) {
          weight *=
            Math.sign(step) === Math.sign(lastMove) ? 0.15 : size <= 2 ? 3 : 1;
        }
        if (run >= 3 && step !== 0 && Math.sign(step) === Math.sign(lastMove))
          weight *= 0.3;
        if (strong) weight *= chord.includes(mod(d, 7)) ? 3 : 0.4;
        const distance = Math.abs(d - final);
        if (distance > remaining * 2 + 1) weight *= 0.05;
        if (i >= length - 3 && distance > 3) weight *= 0.3;
        return { value: d, weight };
      })
    );
    if (next === undefined) return undefined;
    degrees.push(next);
  }

  // Second-last note: a step either side of the home note, or the dominant.
  const prev = degrees[degrees.length - 1] ?? first;
  const prevPrev = degrees[degrees.length - 2];
  const endings = simple
    ? [
        { d: final + 1, w: 4 },
        { d: final - 1, w: 4 },
      ]
    : [
        { d: final + 1, w: 4 },
        { d: final - 1, w: 4 },
        { d: final - 3, w: 1.2 },
        { d: final + 4, w: 1 },
      ];
  const penultimate = rng.weighted(
    endings
      .filter(({ d }) => d >= minDegree && d <= maxDegree)
      .map(({ d, w }) => {
        const size = Math.abs(d - prev);
        let reach =
          size === 0
            ? 0.3
            : size <= 2
              ? 1
              : size === 3
                ? 0.5
                : size <= 5
                  ? 0.2
                  : 0.02;
        if (size === 0 && prev === prevPrev) reach = 0; // no three notes the same
        // A raised leading tone (minor keys) should be approached by step.
        if (
          mode === 'minor' &&
          d === final - 1 &&
          Math.abs(toMidi(d, true) - toMidi(prev)) > 2
        ) {
          reach *= 0.1;
        }
        const tritone = Math.abs(toMidi(d) - toMidi(prev)) === 6;
        return { value: d, weight: tritone ? 0 : w * reach };
      })
  );
  if (penultimate === undefined) return undefined;
  degrees.push(penultimate, final);

  // In minor keys, raise the 7th when it leads into the home note.
  const notes: MelodyNote[] = degrees.map((d, i) => {
    const nextDegree = degrees[i + 1];
    const raised =
      mode === 'minor' &&
      mod(d, 7) === 6 &&
      nextDegree !== undefined &&
      mod(nextDegree, 7) === 0;
    return { midi: toMidi(d, raised), beats: beats[i] ?? 1 };
  });

  // Quality checks.
  const pitches = new Set(notes.map((n) => n.midi));
  if (pitches.size < Math.min(4, length - 1)) return undefined;
  if (notes.some((n) => n.midi < LOW_MIDI || n.midi > HIGH_MIDI))
    return undefined;
  const span = Math.max(...degrees) - Math.min(...degrees);
  if (span > (simple ? 5 : 8)) return undefined;

  const root = tonicMidi - 12;
  return {
    tonic: key.name,
    mode,
    tempo: simple ? 100 : rng.pick([84, 88, 92, 96, 100]),
    notes,
    chord: [root, root + (mode === 'major' ? 4 : 3), root + 7],
  };
};

/** Always returns a melody: the same seed gives the same melody. */
export const generateMelody = (
  seed: string,
  options: MelodyOptions
): Melody => {
  for (let attempt = 0; attempt < 60; attempt++) {
    const melody = tryGenerate(createRng(`${seed}#${attempt}`), options);
    if (melody) return melody;
  }
  // Practically unreachable, but never fail: a plain stepwise tune in C.
  const shape = [0, 2, 4, 2, 3, 1, 1, 0, 2, 0];
  return {
    tonic: 'C',
    mode: 'major',
    tempo: 92,
    notes: Array.from({ length: options.length }, (_, i) => ({
      midi: 60 + ([0, 2, 4, 5, 7][shape[i % shape.length] ?? 0] ?? 0),
      beats: i === options.length - 1 ? 2 : 1,
    })),
    chord: [48, 52, 55],
  };
};

export const memoryMelody = (salt: string, day: number): Melody =>
  generateMelody(`memory:${salt}:${day}`, {
    length: MEMORY_LENGTH,
    simple: false,
  });

/** Zen phrases start at 3 notes and grow by one every 3 phrases, up to 6. */
export const zenLength = (index: number): number =>
  Math.min(6, 3 + Math.floor(index / 3));

export const zenMelody = (seed: string, index: number): Melody =>
  generateMelody(`zen:${seed}:${index}`, {
    length: zenLength(index),
    simple: true,
  });

/** Seconds from the start of the melody to each note, and the total length. */
export const melodyTiming = (
  melody: Melody
): { starts: number[]; durations: number[]; total: number } => {
  const secondsPerBeat = 60 / melody.tempo;
  const starts: number[] = [];
  const durations: number[] = [];
  let t = 0;
  for (const note of melody.notes) {
    starts.push(t);
    durations.push(note.beats * secondsPerBeat);
    t += note.beats * secondsPerBeat;
  }
  return { starts, durations, total: t };
};

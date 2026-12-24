// Spec checks for the shared rules: scoring, marks, multiplier, melodies,
// puzzle dates, streaks and Zen. The numbers here come straight from the spec.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceZen,
  cleanSettings,
  gradeAttempt,
  markNote,
  MAX_MULTIPLIER,
  multiplier,
  pointsFor,
  scoreFraction,
  ZEN_LIVES,
  type LabelMode,
  type Mark,
  type Settings,
} from '../../shared/game.ts';
import {
  FIRST_PUZZLE_UTC,
  msUntilNextPuzzle,
  puzzleDate,
  puzzleDateLabel,
  puzzleNumber,
} from '../../shared/daily.ts';
import {
  MEMORY_LENGTH,
  memoryMelody,
  generateMelody,
  zenLength,
  zenMelody,
} from '../../shared/melody.ts';
import { HIGH_MIDI, LOW_MIDI } from '../../shared/music.ts';
import { currentStreak, nextStreak } from '../../shared/streak.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

const PITCH_CLASS: Record<string, number> = {
  C: 0,
  D: 2,
  Eb: 3,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  Bb: 10,
  B: 11,
};

const pc = (midi: number): number => ((midi % 12) + 12) % 12;

// ---------- Scoring ----------

/** The spec formula, written out independently of the code. */
const specPoints = (E: number, n: number, mult: number): number => {
  const accuracy = 1 - E / n;
  return Math.round(
    1000 * mult * Math.max(1 - Math.pow(E / (0.6 * n), 2), 0.2 * accuracy)
  );
};

const SPEC_TABLE: [number, number][] = [
  [0, 1000],
  [0.5, 989],
  [1, 957],
  [2, 826],
  [3, 609],
  [4, 306],
  [5, 75],
  [6, 50],
  [7, 25],
  [8, 0],
];

void test('scoring: the spec table at 8 notes and 1.0x, end to end from marks', () => {
  const target = [60, 62, 64, 65, 67, 69, 71, 72];
  for (const [E, points] of SPEC_TABLE) {
    // Build an attempt with exactly E mistakes: reds first, then one yellow for a half.
    const reds = Math.floor(E);
    const yellows = E - reds > 0 ? 1 : 0;
    const played = target.map((t, i) =>
      i < reds ? t + 5 : i < reds + yellows ? t + 1 : t
    );
    const grade = gradeAttempt(target, played);
    assert.equal(grade.mistakes, E, `E=${E}`);
    assert.equal(pointsFor(grade.fraction, 1), points, `E=${E}`);
    assert.equal(specPoints(E, 8, 1), points, `spec formula, E=${E}`);
  }
});

void test('scoring: code matches the spec formula for every E, length and multiplier', () => {
  for (const n of [3, 4, 5, 6, 8]) {
    for (let E = 0; E <= n; E += 0.5) {
      for (const mult of [1, 1.2, 1.5, 1.7, 2]) {
        assert.equal(
          pointsFor(scoreFraction(E, n), mult),
          specPoints(E, n, mult),
          `n=${n} E=${E} x${mult}`
        );
      }
    }
  }
});

void test('scoring: 2.0x doubles the table and a perfect run is 2000', () => {
  for (const [E, points] of SPEC_TABLE) {
    assert.ok(
      Math.abs(pointsFor(scoreFraction(E, 8), 2) - 2 * points) <= 1,
      `E=${E}`
    );
  }
  assert.equal(pointsFor(scoreFraction(0, 8), 2), 2000);
});

void test('scoring: no notes scores nothing', () => {
  assert.equal(scoreFraction(0, 0), 0);
  assert.equal(gradeAttempt([], []).accuracy, 0);
});

// ---------- Marks and E ----------

void test('marks: every distance across the keyboard', () => {
  const expected = (d: number): Mark =>
    d === 0 ? 'green' : d <= 2 || d === 12 ? 'yellow' : 'red';
  for (let target = LOW_MIDI; target <= HIGH_MIDI; target++) {
    for (let played = LOW_MIDI; played <= HIGH_MIDI; played++) {
      assert.equal(
        markNote(target, played),
        expected(Math.abs(target - played)),
        `${target} vs ${played}`
      );
    }
  }
});

void test('marks: right note an octave away is yellow, a semitone past the octave is red', () => {
  assert.equal(markNote(60, 72), 'yellow');
  assert.equal(markNote(76, 64), 'yellow');
  assert.equal(markNote(60, 73), 'red');
  assert.equal(markNote(60, 71), 'red');
});

void test('E = reds + 0.5 x yellows; missing notes count as red', () => {
  const target = [60, 62, 64, 65, 67, 69, 71, 72];
  const allYellow = gradeAttempt(
    target,
    target.map((t) => t + 1)
  );
  assert.equal(allYellow.mistakes, 4);
  assert.equal(allYellow.accuracy, 0.5);
  const short = gradeAttempt(target, [60, 62, 64]);
  assert.deepEqual(short.marks.slice(3), ['red', 'red', 'red', 'red', 'red']);
  assert.equal(short.mistakes, 5);
  const mixed = gradeAttempt(target, [60, 61, 72, 70, 67, 69, 71, 60]);
  // green, yellow, red, red, green, green, green, yellow (octave)
  assert.equal(mixed.mistakes, 2 + 0.5 * 2);
});

// ---------- Multiplier ----------

void test('multiplier: every switch combination, never above the cap', () => {
  for (const highlights of [true, false]) {
    for (const sheet of [true, false]) {
      for (const names of [true, false]) {
        for (const guide of [true, false]) {
          const s: Settings = {
            highlights,
            sheet,
            names,
            guide,
            labels: 'auto',
          };
          const expected =
            Math.round(
              (1 +
                (highlights ? 0 : 0.5) +
                (sheet ? 0 : 0.3) +
                (names ? 0 : 0.2)) *
                10
            ) / 10;
          assert.equal(multiplier(s), expected);
          assert.ok(multiplier(s) <= MAX_MULTIPLIER);
          assert.ok(multiplier(s) >= 1);
        }
      }
    }
  }
  assert.equal(MAX_MULTIPLIER, 2);
});

void test('multiplier: key labels never change it', () => {
  const modes: LabelMode[] = ['auto', 'on', 'off'];
  for (const labels of modes) {
    assert.equal(
      multiplier({
        highlights: false,
        sheet: false,
        names: false,
        guide: true,
        labels,
      }),
      2
    );
  }
});

void test('multiplier: junk settings fall back to defaults, never above 2.0x', () => {
  for (const junk of [
    { highlights: 0, sheet: 'off', names: null },
    { highlights: false, sheet: false, names: false, extra: -5 },
    [],
    'max',
  ]) {
    assert.ok(multiplier(cleanSettings(junk)) <= MAX_MULTIPLIER);
  }
});

// ---------- Melodies ----------

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const NATURAL_MINOR = [0, 2, 3, 5, 7, 8, 10];

void test('melody: 8 notes, in range, 1-2 whole bars of 4/4, ends on the home note', () => {
  for (let day = 1; day <= 1000; day++) {
    const m = memoryMelody('range-salt', day);
    assert.equal(m.notes.length, MEMORY_LENGTH);
    for (const n of m.notes) {
      assert.ok(n.midi >= LOW_MIDI && n.midi <= HIGH_MIDI, `day ${day}`);
      assert.ok(Number.isInteger(n.midi));
    }
    const beats = m.notes.reduce((sum, n) => sum + n.beats, 0);
    assert.ok(beats === 4 || beats === 8, `day ${day}: ${beats} beats`);
    const last = m.notes[m.notes.length - 1];
    assert.ok(last);
    assert.equal(pc(last.midi), PITCH_CLASS[m.tonic], `day ${day}`);
  }
});

void test('melody: every note is in the key; minor raises the 7th only before the home note', () => {
  let raised = 0;
  for (let day = 1; day <= 1500; day++) {
    const m = memoryMelody('scale-salt', day);
    const tonic = PITCH_CLASS[m.tonic];
    assert.ok(tonic !== undefined);
    const degreeOf = (midi: number) => pc(midi - tonic);
    m.notes.forEach((n, i) => {
      const d = degreeOf(n.midi);
      const next = m.notes[i + 1];
      if (m.mode === 'major') {
        assert.ok(MAJOR.includes(d), `day ${day}: ${n.midi} not in major`);
        return;
      }
      if (d === 11) {
        raised++;
        assert.ok(
          next && degreeOf(next.midi) === 0,
          `day ${day}: raised 7th not followed by the home note`
        );
      } else {
        assert.ok(
          NATURAL_MINOR.includes(d),
          `day ${day}: ${n.midi} not in minor`
        );
      }
      // The flat 7th never leads straight into the home note.
      if (d === 10 && next)
        assert.notEqual(degreeOf(next.midi), 0, `day ${day}: unraised 7th`);
    });
  }
  assert.ok(raised > 0, 'no minor melody used a raised 7th');
});

void test('melody: key chord matches the mode', () => {
  for (let day = 1; day <= 300; day++) {
    const m = memoryMelody('chord-salt', day);
    const [root, third, fifth] = m.chord;
    assert.ok(root !== undefined && third !== undefined && fifth !== undefined);
    assert.equal(pc(root), PITCH_CLASS[m.tonic]);
    assert.equal(third - root, m.mode === 'major' ? 4 : 3);
    assert.equal(fifth - root, 7);
  }
});

void test('melody: roughly 70% major and 30% minor', () => {
  let major = 0;
  const days = 3000;
  for (let day = 1; day <= days; day++) {
    if (memoryMelody('mode-salt', day).mode === 'major') major++;
  }
  const share = major / days;
  assert.ok(share > 0.65 && share < 0.75, `major share ${share}`);
});

void test('melody: deterministic for the same seed and salt, different for another salt', () => {
  for (let day = 1; day <= 50; day++) {
    assert.deepEqual(memoryMelody('a', day), memoryMelody('a', day));
  }
  let same = 0;
  for (let day = 1; day <= 50; day++) {
    const a = memoryMelody('salt-one', day).notes.map((n) => n.midi);
    const b = memoryMelody('salt-two', day).notes.map((n) => n.midi);
    if (a.join() === b.join()) same++;
  }
  assert.ok(same < 5, `${same} of 50 days identical across salts`);
  assert.deepEqual(
    generateMelody('x', { length: 5, simple: true }),
    generateMelody('x', { length: 5, simple: true })
  );
});

void test('melody: no leap bigger than an octave', () => {
  for (let day = 1; day <= 500; day++) {
    const notes = memoryMelody('leap-salt', day).notes;
    for (let i = 1; i < notes.length; i++) {
      const a = notes[i - 1];
      const b = notes[i];
      assert.ok(a && b);
      assert.ok(Math.abs(a.midi - b.midi) <= 12, `day ${day}`);
    }
  }
});

// ---------- Puzzle numbers ----------

void test('puzzle number rolls over at exactly 00:00 UTC', () => {
  const day2 = FIRST_PUZZLE_UTC + DAY_MS;
  assert.equal(puzzleNumber(FIRST_PUZZLE_UTC), 1);
  assert.equal(puzzleNumber(day2 - 1), 1);
  assert.equal(puzzleNumber(day2), 2);
  assert.equal(puzzleNumber(day2 + 1), 2);
  assert.equal(puzzleNumber(FIRST_PUZZLE_UTC + 365 * DAY_MS), 366);
  assert.equal(puzzleNumber(FIRST_PUZZLE_UTC - 1), 0);
});

void test('puzzle number does not depend on local time zone offsets', () => {
  // 23:30 on 16 Dec in New York is 04:30 UTC on 17 Dec: puzzle #2.
  assert.equal(puzzleNumber(Date.parse('2026-12-16T23:30:00-05:00')), 2);
  // 09:00 on 17 Dec in Adelaide (UTC+10:30) is still 16 Dec UTC: puzzle #1.
  assert.equal(puzzleNumber(Date.parse('2026-12-17T09:00:00+10:30')), 1);
  assert.equal(puzzleNumber(Date.parse('2026-12-17T10:30:00+10:30')), 2);
});

void test('puzzle date and label invert the puzzle number', () => {
  for (const n of [1, 2, 16, 17, 365, 366, 1000]) {
    assert.equal(puzzleNumber(puzzleDate(n).getTime()), n);
  }
  assert.equal(puzzleDateLabel(1), '16 December 2026');
  assert.equal(puzzleDateLabel(17), '1 January 2027');
});

void test('time until the next puzzle', () => {
  assert.equal(msUntilNextPuzzle(FIRST_PUZZLE_UTC), DAY_MS);
  assert.equal(msUntilNextPuzzle(FIRST_PUZZLE_UTC + DAY_MS - 1), 1);
  assert.equal(msUntilNextPuzzle(FIRST_PUZZLE_UTC - 1), 1);
});

// ---------- Streaks ----------

const fresh = { lastDay: 0, streak: 0, bestStreak: 0 };

void test('streak: consecutive days count up, a missed day resets to 1', () => {
  let s = nextStreak(fresh, 5);
  assert.deepEqual(s, { lastDay: 5, streak: 1, bestStreak: 1 });
  s = nextStreak(s, 6);
  s = nextStreak(s, 7);
  assert.deepEqual(s, { lastDay: 7, streak: 3, bestStreak: 3 });
  s = nextStreak(s, 9); // missed day 8
  assert.deepEqual(s, { lastDay: 9, streak: 1, bestStreak: 3 });
  s = nextStreak(s, 10);
  assert.deepEqual(s, { lastDay: 10, streak: 2, bestStreak: 3 });
});

void test('streak: shown until the end of the day after the last game', () => {
  const s = { lastDay: 10, streak: 4, bestStreak: 6 };
  assert.equal(currentStreak(s, 10), 4);
  assert.equal(currentStreak(s, 11), 4); // haven't played today yet
  assert.equal(currentStreak(s, 12), 0); // missed day 11
  assert.equal(currentStreak(s, 40), 0);
  assert.equal(currentStreak(fresh, 1), 0);
});

void test('streak: finishing yesterday after today never moves it backwards', () => {
  // Started #6 before midnight, played #7, then finished #6.
  let s = nextStreak({ lastDay: 5, streak: 2, bestStreak: 2 }, 7);
  assert.equal(s.streak, 1);
  s = nextStreak(s, 6);
  assert.deepEqual(s, { lastDay: 7, streak: 1, bestStreak: 2 });
  assert.equal(currentStreak(s, 8), 1);
});

// ---------- Zen ----------

void test('zen: phrases start at 3 notes, +1 every 3 phrases, max 6', () => {
  const lengths = Array.from({ length: 15 }, (_, i) => zenLength(i));
  assert.deepEqual(lengths, [3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 6, 6, 6]);
  assert.equal(zenLength(1000), 6);
  for (let i = 0; i < 15; i++) {
    assert.equal(zenMelody('seed', i).notes.length, zenLength(i));
  }
});

void test('zen: one bar of 4/4 or two, on the keyboard, ends on the home note', () => {
  for (let i = 0; i < 300; i++) {
    const m = zenMelody(`run-${i}`, i % 12);
    const beats = m.notes.reduce((sum, n) => sum + n.beats, 0);
    assert.ok(beats === 4 || beats === 8);
    const last = m.notes[m.notes.length - 1];
    assert.ok(last);
    assert.equal(pc(last.midi), PITCH_CLASS[m.tonic]);
    for (const n of m.notes)
      assert.ok(n.midi >= LOW_MIDI && n.midi <= HIGH_MIDI);
  }
});

void test('zen: 3 lives, one lost under 60% accuracy, scores summed', () => {
  assert.equal(ZEN_LIVES, 3);
  let run = { index: 0, score: 0, lives: ZEN_LIVES };
  let step = advanceZen(run, 1, 1000);
  assert.deepEqual(step, {
    index: 1,
    score: 1000,
    lives: 3,
    lostLife: false,
    gameOver: false,
  });
  run = step;
  // Exactly 60% (3 of 5 right) keeps the life.
  step = advanceZen(run, 1 - 2 / 5, 100);
  assert.equal(step.lostLife, false);
  assert.equal(step.score, 1100);
  run = step;
  step = advanceZen(run, 0.59, 50);
  assert.equal(step.lostLife, true);
  assert.equal(step.lives, 2);
  assert.equal(step.score, 1150);
  run = step;
  step = advanceZen(run, 0, 0);
  assert.equal(step.lives, 1);
  assert.equal(step.gameOver, false);
  run = step;
  step = advanceZen(run, 0.2, 10);
  assert.equal(step.lives, 0);
  assert.equal(step.gameOver, true);
  assert.equal(step.score, 1160);
  assert.equal(step.index, 5);
});

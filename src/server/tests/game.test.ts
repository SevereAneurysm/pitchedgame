import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildComment,
  resultLine,
  cleanSettings,
  DEFAULT_SETTINGS,
  gradeAttempt,
  markNote,
  multiplier,
  pointsFor,
  scoreFraction,
  showsGuideNote,
  showsKeyLabels,
} from '../../shared/game.ts';
import { puzzleNumber } from '../../shared/daily.ts';

const allOff = {
  highlights: false,
  sheet: false,
  names: false,
  guide: true,
  labels: 'auto' as const,
};

void test('multiplier runs from 1.0x to 2.0x and ignores the guide note', () => {
  assert.equal(
    multiplier({ ...allOff, highlights: true, sheet: true, names: true }),
    1
  );
  assert.equal(multiplier(allOff), 2);
  assert.equal(multiplier({ ...allOff, guide: false }), 2);
  assert.equal(multiplier({ ...allOff, highlights: true }), 1.5);
  assert.equal(multiplier({ ...allOff, sheet: true }), 1.7);
  assert.equal(multiplier({ ...allOff, names: true }), 1.8);
});

void test('guide note only applies in ear-only mode', () => {
  assert.equal(showsGuideNote(allOff), true);
  assert.equal(showsGuideNote({ ...allOff, guide: false }), false);
  assert.equal(showsGuideNote({ ...allOff, sheet: true }), false);
});

void test('key labels: auto shows them with note names or highlights', () => {
  assert.equal(showsKeyLabels({ ...allOff, names: true }), true);
  assert.equal(showsKeyLabels({ ...allOff, highlights: true }), true);
  assert.equal(showsKeyLabels({ ...allOff, sheet: true }), false);
  assert.equal(showsKeyLabels(allOff), false);
  assert.equal(showsKeyLabels({ ...allOff, labels: 'on' }), true);
  assert.equal(
    showsKeyLabels({ ...allOff, names: true, labels: 'off' }),
    false
  );
});

void test('marks: green exact, yellow within a tone or an octave, red otherwise', () => {
  assert.equal(markNote(60, 60), 'green');
  assert.equal(markNote(60, 61), 'yellow');
  assert.equal(markNote(60, 62), 'yellow');
  assert.equal(markNote(60, 72), 'yellow');
  assert.equal(markNote(60, 63), 'red');
  assert.equal(markNote(64, 59), 'red');
});

void test('score curve matches the agreed table for 8 notes', () => {
  const expected: [number, number][] = [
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
  for (const [mistakes, points] of expected) {
    assert.equal(
      pointsFor(scoreFraction(mistakes, 8), 1),
      points,
      `${mistakes} mistakes`
    );
  }
});

void test('score never goes up when you make more mistakes', () => {
  for (const n of [3, 4, 5, 6, 8]) {
    let last = Infinity;
    for (let m = 0; m <= n; m += 0.5) {
      const f = scoreFraction(m, n);
      assert.ok(f <= last + 1e-12, `n=${n} m=${m}`);
      last = f;
    }
  }
});

void test('five slips cost much more than five times one slip', () => {
  const one = 1 - scoreFraction(0.5, 8);
  const five = 1 - scoreFraction(2.5, 8);
  assert.ok(five > 5 * one);
});

void test('gradeAttempt counts yellows as half a mistake', () => {
  const grade = gradeAttempt([60, 62, 64, 65], [60, 63, 64, 70]);
  assert.deepEqual(grade.marks, ['green', 'yellow', 'green', 'red']);
  assert.equal(grade.mistakes, 1.5);
  assert.equal(grade.accuracy, 1 - 1.5 / 4);
});

void test('cleanSettings fixes bad input', () => {
  assert.deepEqual(cleanSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(
    cleanSettings({ highlights: 'yes', labels: 'maybe', sheet: true }),
    {
      ...DEFAULT_SETTINGS,
      sheet: true,
    }
  );
});

void test('results comment keeps the free text and adds the small line', () => {
  const line = resultLine({
    number: 12,
    points: 1914,
    accuracy: 0.9375,
    multiplier: 2,
    settings: { ...allOff, guide: false },
    marks: [
      'green',
      'green',
      'yellow',
      'green',
      'green',
      'green',
      'green',
      'green',
    ],
  });
  assert.equal(
    buildComment('  Whew, that was tricky!  ', line),
    'Whew, that was tricky!\n\n^(Pitched #12 | Memory | Score: 1,914/2,000 | Accuracy: 94% | Multiplier: 2.0x | Highlights off, Sheet music off, Note names off, Guide note off 🎯 | 🟩🟩🟨🟩🟩🟩🟩🟩)'
  );
});

void test('puzzle #1 is 16 December 2026 UTC', () => {
  assert.equal(puzzleNumber(Date.UTC(2026, 11, 16, 0, 0, 1)), 1);
  assert.equal(puzzleNumber(Date.UTC(2026, 11, 16, 23, 59)), 1);
  assert.equal(puzzleNumber(Date.UTC(2026, 11, 17)), 2);
});

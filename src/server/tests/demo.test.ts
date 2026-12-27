import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_MARKS,
  DEMO_PLAYED,
  DEMO_TUNE,
  FEED_TUNE,
  feedKey,
  feedString,
  feedTurn,
  MEMORY_DEMO_MS,
  MEMORY_STEPS,
  memoryDemo,
  SHOW_MS,
  stepAt,
  stringTurn,
  TURN_MS,
  TUNING_DEMO_MS,
  TUNING_STEPS,
  tuningDemo,
} from '../../shared/demo.ts';
import { isBlackKey, isOnKeyboard } from '../../shared/music.ts';

/** Every 10 ms from 0 up to `end`. */
const moments = (end: number): number[] =>
  Array.from({ length: Math.ceil(end / 10) }, (_, i) => i * 10);

/** The values in order, without repeats next to each other. */
const changes = <T>(values: T[]): T[] =>
  values.filter((v, i) => i === 0 || v !== values[i - 1]);

void test('demo steps are in order, and each still moment belongs to its own step', () => {
  for (const [steps, length] of [
    [MEMORY_STEPS, MEMORY_DEMO_MS],
    [TUNING_STEPS, TUNING_DEMO_MS],
  ] as const) {
    assert.equal(steps[0]?.at, 0);
    const seen = changes(moments(length).map((ms) => stepAt(steps, ms)));
    assert.deepEqual(
      seen,
      steps.map((_, i) => i)
    );
    steps.forEach((s, i) => {
      assert.ok(s.still < length);
      assert.equal(stepAt(steps, s.still), i);
    });
  }
});

void test('the Memory demo plays its tune, plays it back, then marks it', () => {
  const frames = moments(MEMORY_DEMO_MS).map(memoryDemo);
  const keys = changes(
    frames.map((f) => (f.key ? `${f.key.state} ${f.key.midi}` : ''))
  ).filter((k) => k !== '');
  assert.deepEqual(keys, [
    ...DEMO_TUNE.map((midi) => `lit ${midi}`),
    ...DEMO_PLAYED.map((midi) => `pressed ${midi}`),
    ...DEMO_PLAYED.map((midi, i) => `${DEMO_MARKS[i]} ${midi}`),
  ]);
  assert.deepEqual(changes(frames.map((f) => f.played)), [0, 1, 2, 3, 4]);
  assert.deepEqual(changes(frames.map((f) => f.marked)), [0, 1, 2, 3, 4]);
  // The finger is on the key that's going down.
  for (const f of frames) {
    if (f.key?.state === 'pressed') {
      assert.equal(f.finger?.down, true);
      assert.equal(DEMO_PLAYED[f.finger?.note ?? -1], f.key.midi);
    }
  }
});

void test('the Memory demo shows one slip, on white keys, by the real rules', () => {
  assert.deepEqual(DEMO_MARKS, ['green', 'green', 'yellow', 'green']);
  for (const midi of [...DEMO_TUNE, ...DEMO_PLAYED])
    assert.ok(isOnKeyboard(midi) && !isBlackKey(midi));
});

void test('turning the peg goes through every mark in order and ends in tune', () => {
  const turns = moments(TURN_MS + 1000).map(stringTurn);
  assert.deepEqual(changes(turns.map((t) => t.mark)), [
    'red',
    'yellow',
    'green',
    'bullseye',
  ]);
  assert.ok(Math.abs(turns.at(-1)?.cents ?? 1) < 1e-9);
  for (const t of turns) {
    assert.ok(Math.abs(t.sway) <= 1);
    if (t.tuned) assert.equal(t.sway, 0);
  }
  // Before anyone touches it, the string is still and out of tune.
  assert.equal(stringTurn(-500).sway, 0);
  assert.equal(stringTurn(-500).mark, 'red');
});

void test('the Tuning demo taps the note, then holds the peg until it’s in tune', () => {
  const frames = moments(TUNING_DEMO_MS).map((ms) => ({
    step: stepAt(TUNING_STEPS, ms),
    ...tuningDemo(ms),
  }));
  assert.ok(frames.some((f) => f.tapping));
  for (const f of frames) {
    if (f.tapping || f.ringing !== null) assert.equal(f.step, 0);
    if (f.started) assert.equal(f.step, 1);
    if (f.held) assert.ok(f.finger && f.reach === 1);
    if (f.string.sway !== 0) assert.ok(f.held);
  }
  const last = frames.at(-1);
  assert.ok(last?.string.tuned && !last.finger);
});

void test('every note of the feed tune lights up, even the ones that come back', () => {
  const lit = changes(moments(SHOW_MS).map(feedKey)).filter((k) => k !== -1);
  assert.deepEqual(lit, FEED_TUNE);
  // The tune and the string are both finished before the next picture fades in.
  assert.equal(feedKey(SHOW_MS), -1);
  assert.ok(feedString(SHOW_MS).tuned);
});

void test('the feed pictures take turns, and one on its own fades out before it repeats', () => {
  assert.deepEqual(
    [0, 1, 2, 3].map((n) => feedTurn(n * SHOW_MS + 5, 2)),
    [0, 1, 0, 1].map((index) => ({ index, at: 5, showing: true }))
  );
  assert.deepEqual(feedTurn(SHOW_MS * 3 + 5, 1), {
    index: 0,
    at: 5,
    showing: true,
  });
  assert.equal(feedTurn(SHOW_MS * 4 - 10, 1).showing, false);
});

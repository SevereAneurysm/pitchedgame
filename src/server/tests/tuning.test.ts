// Tuning: its rules, its server logic, and how it adds up with Memory.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TuningState } from '../../shared/api.ts';
import { DEFAULT_SETTINGS, MAX_POINTS } from '../../shared/game.ts';
import {
  accuracyFor,
  describeCents,
  formatClock,
  midiToHz,
  noteName,
  pitchClassName,
  shiftCents,
  tuningMark,
} from '../../shared/pitch.ts';
import { readRankScore } from '../../shared/ranking.ts';
import {
  cleanTuningSettings,
  fullSpeedSeconds,
  gradeTuning,
  hasReference,
  instrumentById,
  INSTRUMENTS,
  LOW_STRING_MIDI,
  MAX_PEG_CENTS,
  MIN_SPEED,
  pegCents,
  readCents,
  SLOWEST_SECONDS,
  speedFactor,
  TUNING_MAX_POINTS,
  tuningPuzzle,
  tuningResultLine,
  tuningTitle,
  type InstrumentId,
} from '../../shared/tuning.ts';
import { storeFor, storesFrom } from '../core/launch.ts';
import {
  commentOnResult,
  readyMemory,
  startMemory,
  startTuning,
  submitMemory,
  submitTuning,
  tuningState,
  type DailyCtx,
  type Outcome,
} from '../core/play.ts';
import {
  adoptPuzzleSecret,
  forgetUser,
  getSalt,
  getStats,
  getTuningSettings,
  keys,
  PUZZLE_DATA_TTL,
} from '../core/store.ts';
import { createFakeKv, type FakeKv } from './fakeKv.ts';

const NOW = Date.now();
const TODAY = 40;
const USER = 't2_alice';
const ctx: DailyCtx = { userId: USER, puzzle: TODAY, today: TODAY };

const close = (actual: number, expected: number, within = 1e-6) =>
  assert.ok(
    Math.abs(actual - expected) <= within,
    `${actual} is not within ${within} of ${expected}`
  );

const value = <T>(outcome: Outcome<T>): T => {
  if (!outcome.ok) assert.fail(`${outcome.status}: ${outcome.message}`);
  return outcome.value;
};

const playing = (state: TuningState) => {
  if (state.status !== 'playing') assert.fail(`got ${state.status}`);
  return state;
};

const done = (state: TuningState) => {
  if (state.status !== 'done') assert.fail(`got ${state.status}`);
  return state;
};

/** An answer for the day's instrument, whatever it is, with every string `cents` off. */
const tuned = async (kv: FakeKv, cents = 0, puzzle = TODAY) =>
  tuningPuzzle(await getSalt(kv), puzzle).strings.map(() => cents);

const playTuning = async (kv: FakeKv, c: DailyCtx = ctx, cents = 0) => {
  value(await startTuning(kv, c, {}, NOW));
  return value(
    await submitTuning(kv, c, await tuned(kv, cents, c.puzzle), NOW + 10_000)
  );
};

const playMemory = async (kv: FakeKv, c: DailyCtx = ctx) => {
  value(await startMemory(kv, c, DEFAULT_SETTINGS));
  const state = value(await readyMemory(kv, c));
  if (state.status !== 'playing') assert.fail(state.status);
  return value(
    await submitMemory(
      kv,
      c,
      state.melody.notes.map((n) => n.midi)
    )
  );
};

// ---------- Rules ----------

void test('pitch: Hz, cents and note names', () => {
  assert.equal(midiToHz(69), 440);
  close(midiToHz(60), 261.6256, 1e-3);
  close(shiftCents(440, 1200), 880);
  close(shiftCents(440, -100), midiToHz(68), 1e-9);
  assert.equal(noteName(69), 'A4');
  assert.equal(noteName(61), 'C♯4');
  assert.equal(noteName(39, true), 'E♭2');
  assert.equal(noteName(42, true), 'G♭2');
  assert.equal(pitchClassName(28), 'E');
  assert.equal(describeCents(12.4), '12¢ sharp');
  assert.equal(describeCents(-4.6), '5¢ flat');
  assert.equal(describeCents(0.3), 'Spot on');
  assert.equal(formatClock(75), '1:15');
  assert.equal(formatClock(5.9), '0:05');
});

void test('accuracy: generous for tiny errors, harsh past a semitone', () => {
  assert.equal(accuracyFor(0), 1);
  close(accuracyFor(10), 0.822, 0.002);
  close(accuracyFor(25), 0.524, 0.002);
  close(accuracyFor(50), 0.204, 0.002);
  assert.ok(accuracyFor(100) < 0.03);
  assert.equal(accuracyFor(-17), accuracyFor(17));
  assert.equal(accuracyFor(Number.NaN), 0);
  let last = 2;
  for (let c = 0; c <= 1200; c += 0.5) {
    assert.ok(accuracyFor(c) <= last);
    last = accuracyFor(c);
  }
});

void test('marks: spot on, green, yellow, red', () => {
  const marks = [0, -3, 3.1, -10, 10.5, 25, -25.1, 1200].map(tuningMark);
  assert.deepEqual(marks, [
    'bullseye',
    'bullseye',
    'green',
    'green',
    'yellow',
    'yellow',
    'red',
    'red',
  ]);
});

/** Lowest and highest open-string notes each instrument can use (MIDI). */
const RANGE: Record<InstrumentId, [number, number]> = {
  violin: [55, 76],
  viola: [48, 69],
  cello: [36, 57],
  'double-bass': [28, 45],
  'bass-guitar': [26, 43],
  'electric-guitar': [36, 64],
  'acoustic-guitar': [36, 64],
};

void test('every tuning fits its instrument, lowest string first', () => {
  for (const instrument of INSTRUMENTS) {
    const strings =
      instrument.family === 'bowed' || instrument.id === 'bass-guitar' ? 4 : 6;
    const [low, high] = RANGE[instrument.id];
    for (const { name, notes } of instrument.tunings) {
      const label = `${instrument.name} ${name}`;
      assert.equal(notes.length, strings, label);
      assert.deepEqual(
        notes,
        [...notes].sort((a, b) => a - b),
        label
      );
      assert.ok((notes[0] ?? 0) >= low && (notes.at(-1) ?? 0) <= high, label);
    }
  }
});

void test('titles name the tuning only when it is not the usual one', () => {
  const bass = instrumentById('bass-guitar');
  const [standard, dropD] = bass.tunings;
  assert.ok(standard && dropD);
  assert.equal(tuningTitle(bass, standard), 'Bass guitar');
  assert.equal(tuningTitle(bass, dropD), 'Bass guitar in Drop D');
});

void test('puzzles: the same for everyone, always clearly out of tune, all instruments come up', () => {
  assert.deepEqual(tuningPuzzle('salt', 9), tuningPuzzle('salt', 9));
  const tunings = new Set<string>();
  for (let day = 1; day <= 1500; day++) {
    const p = tuningPuzzle('salt', day);
    tunings.add(`${p.instrument.id}:${p.tuning.name}`);
    p.strings.forEach((s, i) => {
      assert.equal(s.target, p.tuning.notes[i]);
      const most = s.target < LOW_STRING_MIDI ? 220 : 350;
      assert.ok(Math.abs(s.startCents) >= 80 && Math.abs(s.startCents) <= most);
      assert.ok(s.centsPerDegree > 0);
    });
  }
  const all = INSTRUMENTS.reduce((n, i) => n + i.tunings.length, 0);
  assert.equal(tunings.size, all, 'every instrument and tuning comes up');
});

void test('pegs move the string and stop at the end of their range', () => {
  const s = { target: 40, startCents: -200, centsPerDegree: 0.5 };
  assert.equal(pegCents(s, 0), -200);
  assert.equal(pegCents(s, 400), 0);
  assert.equal(pegCents(s, 100_000), MAX_PEG_CENTS);
  assert.equal(pegCents(s, -100_000), -MAX_PEG_CENTS);
});

void test('speed: full for 7.5 s a string, down to 0.4 at 4 minutes', () => {
  assert.equal(fullSpeedSeconds(6), 45);
  assert.equal(speedFactor(45, 6), 1);
  assert.equal(speedFactor(30, 4), 1);
  assert.ok(speedFactor(45, 4) < 1, 'four strings get less time');
  close(speedFactor((45 + SLOWEST_SECONDS) / 2, 6), (1 + MIN_SPEED) / 2);
  assert.equal(speedFactor(SLOWEST_SECONDS), MIN_SPEED);
  assert.equal(speedFactor(100_000, 4), MIN_SPEED);
});

void test('scoring: accuracy times speed, doubled in hard mode, up to the same as Memory', () => {
  const six = [0, 0, 0, 0, 0, 0];
  assert.equal(gradeTuning(six, 30, { hard: false }).points, 1000);
  assert.equal(gradeTuning(six, 30, { hard: true }).points, 2000);
  assert.equal(TUNING_MAX_POINTS, MAX_POINTS);
  assert.equal(gradeTuning(six, SLOWEST_SECONDS, { hard: false }).points, 400);
  const rough = gradeTuning([30, -30, 30, -30], 20, { hard: false });
  assert.equal(rough.points, Math.round(1000 * accuracyFor(30)));
  close(rough.averageCents, 30);
  // Rushing doesn't pay: rough and fast loses to accurate and a bit slower.
  const careful = gradeTuning([3, -2, 4, 1], 90, { hard: false });
  assert.ok(careful.points > rough.points);
});

void test('input and settings are checked', () => {
  assert.deepEqual(readCents([0, 1, 2, 3], 4), [0, 1, 2, 3]);
  for (const bad of [
    [0, 1, 2],
    [0, 1, 2, 3, 4],
    [0, 1, 2, '3'],
    [0, 1, 2, 9999],
    [0, 1, 2, Number.NaN],
    'nope',
    null,
  ])
    assert.equal(readCents(bad, 4), undefined);
  assert.deepEqual(cleanTuningSettings({ hard: true }), { hard: true });
  assert.deepEqual(cleanTuningSettings({ hard: 'yes' }), { hard: false });
  assert.deepEqual(cleanTuningSettings(null), { hard: false });
  assert.ok(hasReference({ hard: true }, 0));
  assert.ok(!hasReference({ hard: true }, 3));
  assert.ok(hasReference({ hard: false }, 3));
});

// ---------- On the server ----------

void test('tuning works for four- and six-string instruments', async () => {
  const seen = new Set<number>();
  for (let n = 0; seen.size < 2 && n < 200; n++) {
    const kv = createFakeKv();
    await kv.set(keys.salt(), `salt-${n}`);
    const strings = tuningPuzzle(`salt-${n}`, TODAY).strings.length;
    if (seen.has(strings)) continue;
    seen.add(strings);
    const { result, puzzle } = done((await playTuning(kv)).tuning);
    assert.equal(result.grade.marks.length, strings);
    assert.equal(result.grade.points, 1000);
    assert.equal(result.instrument, puzzle.instrument.id);
  }
  assert.deepEqual([...seen].sort(), [4, 6]);
});

void test('the server keeps the clock, and starting again changes nothing', async () => {
  const kv = createFakeKv();
  assert.equal((await tuningState(kv, TODAY, TODAY, USER, NOW)).status, 'new');
  const started = playing(
    value(await startTuning(kv, ctx, { hard: false }, NOW))
  );
  assert.equal(started.elapsedMs, 0);
  const again = playing(
    value(await startTuning(kv, ctx, { hard: true }, NOW + 20_000))
  );
  assert.equal(again.elapsedMs, 20_000);
  assert.equal(again.settings.hard, false, 'hard mode stays locked');
  const { result } = done(
    value(await submitTuning(kv, ctx, await tuned(kv), NOW + 25_000)).tuning
  );
  assert.equal(result.grade.seconds, 25);
});

void test('hard mode is remembered, and being slow costs points', async () => {
  const kv = createFakeKv();
  value(await startTuning(kv, ctx, { hard: true }, NOW));
  assert.deepEqual(await getTuningSettings(kv, USER), { hard: true });
  const { result } = done(
    value(await submitTuning(kv, ctx, await tuned(kv), NOW + 240_000)).tuning
  );
  assert.equal(result.grade.points, 2000 * MIN_SPEED);
});

void test('one result: checked input, nothing before the case opens, first answer kept', async () => {
  const kv = createFakeKv();
  assert.equal((await submitTuning(kv, ctx, await tuned(kv))).ok, false);
  value(await startTuning(kv, ctx, {}, NOW));
  assert.equal((await submitTuning(kv, ctx, [0, 0, 0])).ok, false);
  const tooFar = [...(await tuned(kv)).slice(1), 5000];
  assert.equal((await submitTuning(kv, ctx, tooFar)).ok, false);
  await Promise.all([
    submitTuning(kv, ctx, await tuned(kv, 5), NOW + 50_000),
    submitTuning(kv, ctx, await tuned(kv), NOW + 50_000),
  ]);
  assert.equal((await getStats(kv, USER, TODAY)).played, 1);
  const late = done(
    value(await submitTuning(kv, ctx, await tuned(kv), NOW + 90_000)).tuning
  );
  assert.equal(late.result.grade.seconds, 50);
});

void test('yesterday can be finished but not started; older puzzles are closed', async () => {
  const kv = createFakeKv();
  const late: DailyCtx = { ...ctx, puzzle: TODAY - 1 };
  assert.equal((await startTuning(kv, late, {})).ok, false);
  value(await startTuning(kv, { ...late, today: TODAY - 1 }, {}, NOW));
  const answer = await tuned(kv, 0, TODAY - 1);
  assert.equal((await submitTuning(kv, late, answer, NOW + 9000)).ok, true);
  const old: DailyCtx = { ...ctx, puzzle: TODAY - 2 };
  assert.equal((await submitTuning(kv, old, answer)).ok, false);
  const missed = await tuningState(kv, TODAY - 2, TODAY, USER);
  assert.equal(missed.status, 'missed');
});

void test('standing: your place among everyone who has finished', async () => {
  const kv = createFakeKv();
  const first = await playTuning(kv, { ...ctx, userId: 't2_a' }, 80);
  assert.deepEqual(done(first.tuning).standing, { rank: 1, players: 1 });
  await playTuning(kv, { ...ctx, userId: 't2_b' }, 20);
  await playTuning(kv, { ...ctx, userId: 't2_c' }, 0);
  const rank = async (id: string) =>
    done(await tuningState(kv, TODAY, TODAY, id)).standing?.rank;
  assert.deepEqual(
    [await rank('t2_a'), await rank('t2_b'), await rank('t2_c')],
    [3, 2, 1]
  );
});

void test('every subreddit gets the same instrument, and previews stay apart', async () => {
  const puzzles = [];
  for (let i = 0; i < 2; i++) {
    const stores = storesFrom(createFakeKv());
    const preview = storeFor(stores, TODAY, undefined);
    const live = storeFor(stores, TODAY, TODAY);
    for (const kv of [preview, live]) await adoptPuzzleSecret(kv, 'secret');
    value(await startTuning(preview, ctx, {}));
    assert.equal(
      (await tuningState(live, TODAY, TODAY, USER)).status,
      'new',
      'a preview game never counts'
    );
    puzzles.push(playing(value(await startTuning(live, ctx, {}))).puzzle);
  }
  assert.deepEqual(puzzles[0], puzzles[1]);
});

// ---------- Memory and Tuning together ----------

void test('both games add up, and either one keeps the streak', async () => {
  const kv = createFakeKv();
  await playMemory(kv);
  await playTuning(kv);
  const stats = await getStats(kv, USER, TODAY);
  const row = await kv.zScore(keys.dayScores(TODAY, 'memory'), USER);
  assert.equal(stats.points, readRankScore(row ?? 0).points + 1000);
  assert.equal(await kv.zScore(keys.lifetime(), USER), stats.points);
  assert.equal(stats.played, 2);
  assert.equal(stats.streak, 1, 'two games on one day are one day');
  await playTuning(kv, { ...ctx, puzzle: TODAY + 1, today: TODAY + 1 });
  assert.equal((await getStats(kv, USER, TODAY + 1)).streak, 2);
  await playMemory(kv, { ...ctx, puzzle: TODAY + 2, today: TODAY + 2 });
  assert.equal((await getStats(kv, USER, TODAY + 2)).streak, 3);
});

void test('comments: each game is shared separately, once, after it is finished', async () => {
  const kv = createFakeKv();
  const posted: { text: string; scoreOnly: boolean }[] = [];
  const share = (mode: unknown, text: string) =>
    commentOnResult(kv, USER, TODAY, 12, mode, text, async (t, scoreOnly) => {
      posted.push({ text: t, scoreOnly });
      return {};
    });
  await playMemory(kv);
  assert.equal((await share('tuning', '')).ok, false, 'not finished yet');
  await playTuning(kv);
  assert.equal((await share('nonsense', '')).ok, false);
  assert.equal((await share('tuning', '')).ok, true);
  assert.equal((await share('memory', 'My words')).ok, true);
  assert.equal((await share('tuning', 'again')).ok, false);
  assert.equal(posted.length, 2);
  assert.match(posted[0]?.text ?? '', /^\^\(Pitched #12 \| Tuning \| /);
  assert.equal(posted[0]?.scoreOnly, true);
  assert.match(posted[1]?.text ?? '', /^My words\n\n\^\(Pitched #12 \| Memory/);
  assert.equal(posted[1]?.scoreOnly, false);
});

void test('the result line shows the score, and gives nothing away', () => {
  const settings = { hard: true };
  const line = tuningResultLine({
    number: 12,
    settings,
    grade: gradeTuning([0, 8, -20, 60], 52, settings),
  });
  assert.match(
    line,
    /^Pitched #12 \| Tuning \| Score: [\d,]+\/2,000 \| Average: 22¢ off \| Time: 0:52 \| Hard mode on \| 🎯🟩🟨🟥$/u
  );
  assert.ok(
    tuningResultLine({
      number: null,
      settings,
      grade: gradeTuning([0, 0, 0, 0], 1, settings),
    }).startsWith('Pitched preview')
  );
});

void test('privacy: per-puzzle data expires, and a deleted account loses both games', async () => {
  const kv = createFakeKv();
  await playMemory(kv);
  await playTuning(kv);
  const next: DailyCtx = { ...ctx, puzzle: TODAY + 1, today: TODAY + 1 };
  value(await startTuning(kv, next, { hard: true }));
  value(await startMemory(kv, next, DEFAULT_SETTINGS));
  const limit = Date.now() + PUZZLE_DATA_TTL * 1000 + 1000;
  for (const key of kv.keys().filter((k) => k.startsWith('day:'))) {
    const at = kv.expiresAt(key);
    assert.ok(at !== undefined && at <= limit, `${key} lives too long`);
  }

  await forgetUser(kv, USER, TODAY + 1);
  const soon = Date.now() + 61_000; // only 60-second request locks may be left
  for (const key of kv.keys().filter((k) => k.includes(USER))) {
    const at = kv.expiresAt(key);
    assert.ok(at !== undefined && at <= soon, `${key} still exists`);
  }
  for (const board of [
    keys.lifetime(),
    keys.users(),
    keys.dayScores(TODAY, 'memory'),
    keys.dayScores(TODAY, 'tuning'),
  ])
    assert.equal(await kv.zScore(board, USER), undefined, board);
});

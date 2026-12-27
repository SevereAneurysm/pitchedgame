// Logged-out players: they can play everything, none of it counts, and logging in keeps it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MemoryState } from '../../shared/api.ts';
import { DEFAULT_SETTINGS } from '../../shared/game.ts';
import { zenMelody } from '../../shared/melody.ts';
import { tuningPuzzle } from '../../shared/tuning.ts';
import { adoptGuestGames, guestIds } from '../core/guests.ts';
import {
  ATTEMPT_TTL,
  commentOnResult,
  listenMemory,
  memoryState,
  pressMemory,
  readyMemory,
  startMemory,
  startTuning,
  startZen,
  submitMemory,
  submitTuning,
  tuningState,
  zenPhrase,
  type DailyCtx,
  type Outcome,
} from '../core/play.ts';
import {
  getSalt,
  getSettings,
  getStats,
  keys,
  PUZZLE_DATA_TTL,
} from '../core/store.ts';
import { createFakeKv, type FakeKv } from './fakeKv.ts';

const TODAY = 40;
const USER = 't2_alice';
const UUID = '0b1c7c2e-6a59-4b2a-9d0e-1f2a3b4c5d6e';
const [GUEST = ''] = guestIds('SpwbnFxqTD8-DljZLz56jHtsXp2Lmn9tTC4', undefined);
const guestCtx: DailyCtx = {
  userId: GUEST,
  puzzle: TODAY,
  today: TODAY,
  guest: true,
};
const userCtx: DailyCtx = { userId: USER, puzzle: TODAY, today: TODAY };

const value = <T>(outcome: Outcome<T>): T => {
  if (!outcome.ok) assert.fail(`${outcome.status}: ${outcome.message}`);
  return outcome.value;
};

const notes = (state: MemoryState): number[] =>
  'melody' in state ? state.melody.notes.map((n) => n.midi) : [];

const playMemory = async (kv: FakeKv, ctx: DailyCtx) => {
  value(await startMemory(kv, ctx, { ...DEFAULT_SETTINGS, highlights: false }));
  const state = value(await readyMemory(kv, ctx));
  return value(await submitMemory(kv, ctx, notes(state)));
};

const playTuning = async (kv: FakeKv, ctx: DailyCtx) => {
  value(await startTuning(kv, ctx, { hard: true }));
  const { strings } = tuningPuzzle(await getSalt(kv), TODAY);
  return value(
    await submitTuning(
      kv,
      ctx,
      strings.map(() => 0)
    )
  );
};

const guestKeysLeft = (kv: FakeKv) =>
  kv.keys().filter((k) => k.includes('guest_') && !k.endsWith(':lock'));

void test('guest IDs: hashed, and only from Reddit or a real UUID', () => {
  const both = guestIds('some-loid', UUID);
  assert.equal(both.length, 2);
  for (const id of both) assert.match(id, /^guest_[0-9a-f]{32}$/);
  assert.deepEqual(both, guestIds('some-loid', UUID.toUpperCase()));
  assert.ok(!both.join().includes('some-loid'));
  // A browser can't name someone else's ID, or an account.
  for (const bad of [USER, 'some-loid', both[0], '../user:t2_alice', '', 'x'])
    assert.deepEqual(guestIds(undefined, bad), []);
  assert.deepEqual(guestIds(undefined, undefined), []);
});

void test('guests: both games play in full, and count for nothing', async () => {
  const kv = createFakeKv();
  const memory = await playMemory(kv, guestCtx);
  const tuning = await playTuning(kv, guestCtx);
  if (memory.memory.status !== 'done') assert.fail(memory.memory.status);
  if (tuning.tuning.status !== 'done') assert.fail(tuning.tuning.status);
  assert.equal(memory.memory.result.points, 2000);
  assert.equal(memory.memory.standing, null);
  assert.equal(tuning.tuning.standing, null);
  assert.deepEqual(tuning.stats, {
    points: 0,
    played: 0,
    streak: 0,
    bestStreak: 0,
    zenBest: 0,
  });
  for (const board of [
    keys.dayScores(TODAY, 'memory'),
    keys.dayScores(TODAY, 'tuning'),
    keys.lifetime(),
    keys.users(),
  ])
    assert.equal(await kv.zCard(board), 0, board);
  assert.deepEqual(await kv.hGetAll(keys.user(GUEST)), {});
  assert.deepEqual(await getSettings(kv, GUEST), DEFAULT_SETTINGS);
  // One attempt each, like everyone else.
  assert.equal(
    value(await startMemory(kv, guestCtx, DEFAULT_SETTINGS)).status,
    'done'
  );
  // Everything of theirs is gone within two days.
  for (const key of guestKeysLeft(kv)) {
    const at = kv.expiresAt(key);
    assert.ok(at !== undefined && at <= Date.now() + ATTEMPT_TTL * 1000, key);
  }
});

void test('guests: Zen works, without a best score', async () => {
  const kv = createFakeKv();
  await startZen(kv, GUEST, TODAY, 'z', DEFAULT_SETTINGS);
  const right = zenMelody('z', 0).notes.map((n) => n.midi);
  const first = value(await zenPhrase(kv, GUEST, 0, right, true));
  assert.ok(first.points > 0);
  assert.equal(first.newBest, false);
  assert.equal(await kv.zCard(keys.zenBoard()), 0);
  assert.deepEqual(await kv.hGetAll(keys.user(GUEST)), {});
});

void test('logging in: finished games move over and count in full', async () => {
  const kv = createFakeKv();
  await playMemory(kv, guestCtx);
  await playTuning(kv, guestCtx);
  assert.equal(await adoptGuestGames(kv, userCtx, [GUEST]), 2);

  const stats = await getStats(kv, USER, TODAY);
  assert.equal(stats.streak, 1);
  assert.equal(stats.played, 2);
  assert.equal(stats.points, 4000);
  const mine = await memoryState(kv, TODAY, TODAY, USER);
  if (mine.status !== 'done') assert.fail(mine.status);
  assert.deepEqual(mine.standing, { rank: 1, players: 1 });
  assert.equal((await tuningState(kv, TODAY, TODAY, USER)).status, 'done');
  // Now it's a normal result: kept 30 days, and it can be shared.
  const at = kv.expiresAt(keys.result(TODAY, 'memory', USER)) ?? 0;
  assert.ok(at > Date.now() + (PUZZLE_DATA_TTL - 60) * 1000);
  value(
    await commentOnResult(kv, USER, TODAY, 1, 'memory', '', async () => ({}))
  );
  // Nothing is left behind, and doing it again changes nothing.
  assert.deepEqual(guestKeysLeft(kv), []);
  assert.equal(await adoptGuestGames(kv, userCtx, [GUEST]), 0);
  assert.equal((await getStats(kv, USER, TODAY)).played, 2);
});

void test('logging in: a game in progress carries on, with no extra listens', async () => {
  const kv = createFakeKv();
  value(await startMemory(kv, guestCtx, DEFAULT_SETTINGS));
  for (let i = 0; i < 3; i++) value(await listenMemory(kv, guestCtx));
  value(await startTuning(kv, guestCtx, {}, Date.now() - 60_000));
  assert.equal(await adoptGuestGames(kv, userCtx, [GUEST]), 2);
  assert.equal((await listenMemory(kv, userCtx)).ok, false);
  const state = value(await readyMemory(kv, userCtx));
  assert.equal(state.status, 'playing');
  value(await pressMemory(kv, userCtx, 0, 60));
  value(await submitMemory(kv, userCtx, notes(state)));
  // The Tuning clock kept running.
  const tuning = await tuningState(kv, TODAY, TODAY, USER);
  if (tuning.status !== 'playing') assert.fail(tuning.status);
  assert.ok(tuning.elapsedMs >= 60_000);
  assert.equal((await getStats(kv, USER, TODAY)).played, 1);
});

void test('logging in: never replaces a game the account played or started itself', async () => {
  const kv = createFakeKv();
  await playMemory(kv, guestCtx);
  await playTuning(kv, guestCtx);
  value(await startMemory(kv, userCtx, DEFAULT_SETTINGS));
  const own = await playTuning(kv, userCtx);
  assert.equal(await adoptGuestGames(kv, userCtx, [GUEST]), 0);
  assert.equal((await memoryState(kv, TODAY, TODAY, USER)).status, 'listening');
  assert.deepEqual(await tuningState(kv, TODAY, TODAY, USER), own.tuning);
  assert.equal((await getStats(kv, USER, TODAY)).played, 1);
  assert.deepEqual(guestKeysLeft(kv), []);
});

void test('logging in: the post and the game loading together move it once', async () => {
  const kv = createFakeKv();
  await playMemory(kv, guestCtx);
  const moved = await Promise.all(
    [1, 2, 3, 4].map(() => adoptGuestGames(kv, userCtx, [GUEST]))
  );
  assert.equal(
    moved.reduce((a, b) => a + b, 0),
    1
  );
  const stats = await getStats(kv, USER, TODAY);
  assert.equal(stats.played, 1);
  assert.equal(stats.points, 2000);
});

void test('logging in: works after midnight, but not for older puzzles', async () => {
  const kv = createFakeKv();
  await playMemory(kv, guestCtx);
  const later = (days: number): DailyCtx => ({
    ...userCtx,
    today: TODAY + days,
  });
  assert.equal(await adoptGuestGames(kv, later(2), [GUEST]), 0);
  assert.equal(await adoptGuestGames(kv, later(1), [GUEST]), 1);
  assert.equal((await getStats(kv, USER, TODAY + 1)).streak, 1);
});

void test('logging in: finds games under the browser’s ID too', async () => {
  const kv = createFakeKv();
  const ids = guestIds('now-reddit-says-who', UUID);
  await playMemory(kv, { ...guestCtx, userId: ids[1] ?? '' });
  assert.equal(await adoptGuestGames(kv, userCtx, ids), 1);
  assert.equal((await getStats(kv, USER, TODAY)).played, 1);
});

void test('logging in: a damaged save is dropped, not kept', async () => {
  const kv = createFakeKv();
  await kv.set(keys.result(TODAY, 'memory', GUEST), '{"oops":');
  await kv.set(keys.attempt(TODAY, 'tuning', GUEST), '{"settings":1}');
  assert.equal(await adoptGuestGames(kv, userCtx, [GUEST]), 0);
  assert.equal((await memoryState(kv, TODAY, TODAY, USER)).status, 'new');
  assert.deepEqual(guestKeysLeft(kv), []);
});

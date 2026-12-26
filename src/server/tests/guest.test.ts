// Logged-out players: they can play both daily games, nothing of theirs counts, and logging in
// keeps their games for the streak without points or leaderboard places.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { puzzleNumber } from '../../shared/daily.ts';
import { DEFAULT_SETTINGS } from '../../shared/game.ts';
import { guestUserId, isGuestId } from '../../shared/guest.ts';
import {
  ATTEMPT_TTL,
  claimGuestGames,
  memoryState,
  readyMemory,
  startMemory,
  submitMemory,
  type DailyCtx,
  type Outcome,
} from '../core/play.ts';
import { getSettings, getStats, keys } from '../core/store.ts';
import { createFakeKv, type FakeKv } from './fakeKv.ts';

const TODAY = puzzleNumber();
const USER = 't2_alice';
const GUEST = 'guest_0b1c7c2e-6a59-4b2a-9d0e-1f2a3b4c5d6e';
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

/** Plays today's Memory perfectly. */
const playMemory = async (kv: FakeKv, ctx: DailyCtx) => {
  const started = value(
    await startMemory(kv, ctx, { ...DEFAULT_SETTINGS, highlights: false })
  );
  if (!('melody' in started)) assert.fail('no melody');
  value(await readyMemory(kv, ctx));
  return value(
    await submitMemory(
      kv,
      ctx,
      started.melody.notes.map((n) => n.midi)
    )
  );
};

void test('guest IDs: only a UUID from the browser becomes one', () => {
  assert.equal(guestUserId('0B1C7C2E-6A59-4B2A-9D0E-1F2A3B4C5D6E'), GUEST);
  assert.equal(guestUserId('t2_alice'), undefined);
  assert.equal(guestUserId('../user:t2_alice'), undefined);
  assert.equal(guestUserId(undefined), undefined);
  assert.ok(isGuestId(GUEST));
  assert.ok(!isGuestId(USER));
});

void test('guests: a finished game counts for nothing and keeps no settings', async () => {
  const kv = createFakeKv();
  const { memory, stats } = await playMemory(kv, guestCtx);
  assert.equal(memory.status, 'done');
  assert.equal(stats.streak, 0);
  assert.equal(stats.points, 0);
  assert.equal(await kv.zCard(keys.dayScores(TODAY, 'memory')), 0);
  assert.equal(await kv.zCard(keys.lifetime()), 0);
  assert.deepEqual(await kv.hGetAll(keys.user(GUEST)), {});
  assert.deepEqual(await getSettings(kv, GUEST), DEFAULT_SETTINGS);
  // Reopening the post shows the finished game, not a new one.
  assert.equal((await memoryState(kv, TODAY, TODAY, GUEST)).status, 'done');
  // And the result only lasts as long as an attempt.
  const at = kv.expiresAt(keys.result(TODAY, 'memory', GUEST));
  assert.ok(at !== undefined && at <= Date.now() + ATTEMPT_TTL * 1000);
});

void test('logging in keeps a guest game for the streak, without points or leaderboards', async () => {
  const kv = createFakeKv();
  const { memory } = await playMemory(kv, guestCtx);
  assert.equal(await claimGuestGames(kv, userCtx, GUEST), 1);
  const mine = await memoryState(kv, TODAY, TODAY, USER);
  assert.equal(mine.status, 'done');
  if (mine.status !== 'done' || memory.status !== 'done') return;
  assert.equal(mine.result.points, memory.result.points);
  const stats = await getStats(kv, USER, TODAY);
  assert.equal(stats.streak, 1);
  assert.equal(stats.played, 1);
  assert.equal(stats.points, 0);
  assert.equal(await kv.zCard(keys.dayScores(TODAY, 'memory')), 0);
  assert.equal(await kv.zCard(keys.lifetime()), 0);
  // The guest copy is gone, so it can't be kept twice.
  assert.equal(await kv.get(keys.result(TODAY, 'memory', GUEST)), undefined);
  assert.equal(await claimGuestGames(kv, userCtx, GUEST), 0);
  assert.equal((await getStats(kv, USER, TODAY)).played, 1);
});

void test('logging in never replaces a game the account already played or started', async () => {
  const kv = createFakeKv();
  await playMemory(kv, guestCtx);
  const own = await playMemory(kv, userCtx);
  assert.equal(await claimGuestGames(kv, userCtx, GUEST), 0);
  const mine = await memoryState(kv, TODAY, TODAY, USER);
  assert.deepEqual(mine, own.memory);
  assert.equal((await getStats(kv, USER, TODAY)).played, 1);
  assert.equal(await kv.get(keys.result(TODAY, 'memory', GUEST)), undefined);

  const kv2 = createFakeKv();
  await playMemory(kv2, guestCtx);
  value(await startMemory(kv2, userCtx, DEFAULT_SETTINGS));
  assert.equal(await claimGuestGames(kv2, userCtx, GUEST), 0);
  assert.equal(
    (await memoryState(kv2, TODAY, TODAY, USER)).status,
    'listening'
  );
});

void test('only a logged-in account can keep guest games, and only open puzzles', async () => {
  const kv = createFakeKv();
  await playMemory(kv, guestCtx);
  assert.equal(await claimGuestGames(kv, guestCtx, GUEST), 0);
  assert.equal(
    await claimGuestGames(kv, { ...userCtx, guest: true }, GUEST),
    0
  );
  assert.equal(await claimGuestGames(kv, userCtx, USER), 0);
  assert.equal(
    await claimGuestGames(kv, { ...userCtx, today: TODAY + 2 }, GUEST),
    0
  );
  assert.equal(await claimGuestGames(kv, userCtx, GUEST), 1);
});

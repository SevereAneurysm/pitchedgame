// The daily leaderboards: points first, then the faster time, and your own place below the top 10.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../../shared/game.ts';
import {
  rankScore,
  readRankScore,
  TOP_PLAYERS as TOP,
} from '../../shared/ranking.ts';
import { readBoard } from '../core/leaderboard.ts';
import {
  memoryState,
  readyMemory,
  startMemory,
  submitMemory,
  type DailyCtx,
} from '../core/play.ts';
import { keys, recordGame, standingFor } from '../core/store.ts';
import { createFakeKv, type FakeKv } from './fakeKv.ts';

const TODAY = 40;
const DAY = 24 * 60 * 60;

void test('ranking: points and time survive being packed into one number', () => {
  for (const points of [0, 1, 25, 957, 1653, 2000])
    for (const seconds of [0, 0.001, 3.217, 59.999, 600, 86_400, 2 * DAY]) {
      const packed = rankScore(points, seconds);
      const back = readRankScore(packed);
      assert.equal(back.points, points, `${points} in ${seconds} s`);
      assert.ok(back.seconds !== null);
      assert.ok(Math.abs(back.seconds - seconds) < 0.001);
      // Redis keeps scores as text of a double, so a round trip through text must be exact.
      assert.equal(Number(String(packed)), packed);
    }
});

void test('ranking: a point always beats any time, and a millisecond settles a tie', () => {
  assert.ok(rankScore(1001, 2 * DAY) > rankScore(1000, 0));
  assert.ok(rankScore(1001) > rankScore(1000, 0));
  assert.ok(rankScore(2000, 12.345) > rankScore(2000, 12.346));
});

void test('ranking: odd times never change the points', () => {
  for (const seconds of [-5, 1e9, Number.NaN, Infinity, undefined])
    assert.equal(readRankScore(rankScore(826, seconds)).points, 826);
  // Results from before times were kept rank below everyone with the same points.
  assert.deepEqual(readRankScore(826), { points: 826, seconds: null });
  assert.ok(rankScore(826, 2 * DAY) > 826);
});

/** Plays a perfect Memory that takes `seconds` from the end of listening. */
const playIn = async (kv: FakeKv, userId: string, seconds: number) => {
  const ctx: DailyCtx = { userId, puzzle: TODAY, today: TODAY };
  await startMemory(kv, ctx, DEFAULT_SETTINGS);
  const state = await readyMemory(kv, ctx, 1_000_000);
  if (!state.ok || state.value.status !== 'playing') assert.fail();
  // Asking again (a reload, a second tab) doesn't restart the clock.
  await readyMemory(kv, ctx, 1_000_000 + 1);
  await submitMemory(
    kv,
    ctx,
    state.value.melody.notes.map((n) => n.midi),
    1_000_000 + seconds * 1000
  );
};

void test('leaderboard: equal Memory scores go to the faster player', async () => {
  const kv = createFakeKv();
  await playIn(kv, 't2_slow', 21.5);
  await playIn(kv, 't2_fast', 7.25);
  await playIn(kv, 't2_mid', 9);
  const { rows, players } = await readBoard(
    kv,
    keys.dayScores(TODAY, 'memory'),
    true,
    undefined
  );
  assert.equal(players, 3);
  assert.deepEqual(
    rows.map((r) => [r.userId, r.rank, Math.round((r.seconds ?? 0) * 100)]),
    [
      ['t2_fast', 1, 725],
      ['t2_mid', 2, 900],
      ['t2_slow', 3, 2150],
    ]
  );
  const mine = await memoryState(kv, TODAY, TODAY, 't2_mid');
  if (mine.status !== 'done') assert.fail(mine.status);
  assert.equal(mine.result.seconds, 9);
  assert.deepEqual(mine.standing, { rank: 2, players: 3 });
});

void test('leaderboard: the top 10, plus your own place if it’s further down', async () => {
  const kv = createFakeKv();
  for (let i = 1; i <= 30; i++)
    await recordGame(kv, `t2_p${i}`, 'memory', TODAY, 2000 - i, i);
  const key = keys.dayScores(TODAY, 'memory');
  const ranks = async (me: string | undefined) =>
    (await readBoard(kv, key, true, me)).rows.map((r) => r.rank);
  const top = Array.from({ length: TOP }, (_, i) => i + 1);
  assert.deepEqual(await ranks(undefined), top);
  assert.deepEqual(await ranks('t2_p3'), top);
  assert.deepEqual(await ranks('t2_p23'), [...top, 23]);
  assert.deepEqual(await ranks('t2_nobody'), top);
  const last = (await readBoard(kv, key, true, 't2_p23')).rows.at(-1);
  assert.equal(last?.score, 1977);
  assert.deepEqual(await standingFor(kv, TODAY, 'memory', 't2_p23'), {
    rank: 23,
    players: 30,
  });
  assert.equal(await standingFor(kv, TODAY, 'memory', 't2_nobody'), null);
});

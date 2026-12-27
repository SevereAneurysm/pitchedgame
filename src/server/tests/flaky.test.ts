// What happens when Redis fails halfway through. Calls fail at random, some of them after they've
// already done their work (a timeout), and the browser sends the request again like it really does.
// However it goes, a game has to end up counted exactly once.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../../shared/game.ts';
import { zenMelody } from '../../shared/melody.ts';
import { createRng } from '../../shared/random.ts';
import { readRankScore } from '../../shared/ranking.ts';
import { tuningPuzzle } from '../../shared/tuning.ts';
import { adoptGuestGames, guestIds } from '../core/guests.ts';
import type { Kv } from '../core/kv.ts';
import { tryLock, withLock } from '../core/lock.ts';
import {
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
import { getSalt, getStats, keys } from '../core/store.ts';
import { createFakeKv, type FakeKv } from './fakeKv.ts';

const TODAY = 40;
const USER = 't2_alice';
const RUNS = 150;

/** Fails about one call in `every`: half before it does anything, half after. */
const flaky = (kv: Kv, seed: string, every: number): Kv => {
  const rng = createRng(seed);
  const maybe = async <T>(call: () => Promise<T>): Promise<T> => {
    const roll = rng.next() * every;
    if (roll < 0.5) throw new Error('Redis is down');
    const value = await call();
    if (roll < 1) throw new Error('Redis timed out');
    return value;
  };
  return {
    get: (k) => maybe(() => kv.get(k)),
    mGet: (k) => maybe(() => kv.mGet(k)),
    set: (k, v, o) => maybe(() => kv.set(k, v, o)),
    del: (...k) => maybe(() => kv.del(...k)),
    incrBy: (k, v) => maybe(() => kv.incrBy(k, v)),
    expire: (k, s) => maybe(() => kv.expire(k, s)),
    expireTime: (k) => maybe(() => kv.expireTime(k)),
    hGet: (k, f) => maybe(() => kv.hGet(k, f)),
    hGetAll: (k) => maybe(() => kv.hGetAll(k)),
    hSet: (k, v) => maybe(() => kv.hSet(k, v)),
    hIncrBy: (k, f, v) => maybe(() => kv.hIncrBy(k, f, v)),
    zAdd: (k, ...m) => maybe(() => kv.zAdd(k, ...m)),
    zRem: (k, m) => maybe(() => kv.zRem(k, m)),
    zScore: (k, m) => maybe(() => kv.zScore(k, m)),
    zRank: (k, m) => maybe(() => kv.zRank(k, m)),
    zCard: (k) => maybe(() => kv.zCard(k)),
    zRange: (k, a, b, o) => maybe(() => kv.zRange(k, a, b, o)),
  };
};

/** The server logs each failure. That's a lot of noise here. */
const quiet = (t: { mock: typeof test.mock }) =>
  t.mock.method(console, 'error', () => undefined);

/** Sends a request until it gets an answer, letting time pass so stuck locks can open. */
const persist = async <T>(
  t: { mock: typeof test.mock },
  send: () => Promise<Outcome<T>>
): Promise<Outcome<T>> => {
  for (let i = 0; i < 60; i++) {
    try {
      const outcome = await send();
      if (outcome.ok || outcome.status !== 409) return outcome;
    } catch {
      // A 500: the browser tries again.
    }
    t.mock.timers.tick(3000);
  }
  return assert.fail('Stuck for good');
};

const must = <T>(outcome: Outcome<T>): T => {
  if (!outcome.ok) assert.fail(`${outcome.status}: ${outcome.message}`);
  return outcome.value;
};

const checkCounted = async (kv: FakeKv, label: string) => {
  const stats = await getStats(kv, USER, TODAY);
  const memory = await memoryState(kv, TODAY, TODAY, USER);
  const tuning = await tuningState(kv, TODAY, TODAY, USER);
  if (memory.status !== 'done') assert.fail(`${label}: ${memory.status}`);
  if (tuning.status !== 'done') assert.fail(`${label}: ${tuning.status}`);
  const total = memory.result.points + tuning.result.grade.points;
  assert.equal(stats.played, 2, label);
  assert.equal(stats.streak, 1, label);
  assert.equal(stats.points, total, label);
  assert.equal(await kv.zScore(keys.lifetime(), USER), total, label);
  for (const [mode, points] of [
    ['memory', memory.result.points],
    ['tuning', tuning.result.grade.points],
  ] as const) {
    const row = await kv.zScore(keys.dayScores(TODAY, mode), USER);
    assert.equal(readRankScore(row ?? -1).points, points, label);
  }
};

const playBoth = async (
  t: { mock: typeof test.mock },
  kv: Kv,
  steady: Kv,
  ctx: DailyCtx
) => {
  must(await persist(t, () => startMemory(kv, ctx, DEFAULT_SETTINGS)));
  must(await persist(t, () => listenMemory(kv, ctx, 'one')));
  const state = must(await persist(t, () => readyMemory(kv, ctx)));
  if (state.status !== 'playing') assert.fail(state.status);
  const notes = state.melody.notes.map((n) => n.midi);
  for (let i = 0; i < 7; i++)
    must(await persist(t, () => pressMemory(kv, ctx, i, notes[i])));
  must(await persist(t, () => submitMemory(kv, ctx, notes)));
  must(await persist(t, () => startTuning(kv, ctx, {})));
  const { strings } = tuningPuzzle(await getSalt(steady), TODAY);
  const cents = strings.map(() => 4);
  must(await persist(t, () => submitTuning(kv, ctx, cents)));
};

void test('flaky Redis: a whole day still counts exactly once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  quiet(t);
  await Promise.all(
    Array.from({ length: RUNS }, async (_, i) => {
      const steady = createFakeKv();
      await getSalt(steady);
      const ctx: DailyCtx = { userId: USER, puzzle: TODAY, today: TODAY };
      await playBoth(t, flaky(steady, `day-${i}`, 25), steady, ctx);
      await checkCounted(steady, `run ${i}`);
    })
  );
});

void test('flaky Redis: logging in still keeps every game, once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  quiet(t);
  const [guest = ''] = guestIds('someone', undefined);
  await Promise.all(
    Array.from({ length: RUNS }, async (_, i) => {
      const steady = createFakeKv();
      const today = { puzzle: TODAY, today: TODAY };
      await playBoth(t, steady, steady, {
        ...today,
        userId: guest,
        guest: true,
      });
      const kv = flaky(steady, `login-${i}`, 20);
      must(
        await persist(t, async () => ({
          ok: true,
          value: await adoptGuestGames(kv, { ...today, userId: USER }, [guest]),
        }))
      );
      // The next visit tidies up whatever the last one couldn't.
      t.mock.timers.tick(60_000);
      await adoptGuestGames(steady, { ...today, userId: USER }, [guest]);
      await checkCounted(steady, `run ${i}`);
    })
  );
});

void test('flaky Redis: a Zen run carries on with the right score', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  quiet(t);
  await Promise.all(
    Array.from({ length: RUNS }, async (_, i) => {
      const steady = createFakeKv();
      await startZen(steady, USER, TODAY, 'z', DEFAULT_SETTINGS);
      const kv = flaky(steady, `zen-${i}`, 15);
      let score = 0;
      for (let phrase = 0; phrase < 5; phrase++) {
        const right = zenMelody('z', phrase).notes.map((n) => n.midi);
        const reply = must(
          await persist(t, () => zenPhrase(kv, USER, phrase, right))
        );
        score += reply.points;
        assert.equal(reply.score, score, `run ${i}`);
      }
      assert.equal((await getStats(steady, USER, TODAY)).zenBest, score);
    })
  );
});

void test('lock: one at a time, and always given back', async () => {
  const kv = createFakeKv();
  let inside = 0;
  let most = 0;
  const work = async () => {
    most = Math.max(most, ++inside);
    await new Promise((r) => setTimeout(r, 2));
    inside--;
    return true;
  };
  const all = await Promise.all(
    Array.from({ length: 8 }, () => withLock(kv, 'l', work))
  );
  assert.ok(all.every(Boolean));
  assert.equal(most, 1);
  await assert.rejects(
    withLock(kv, 'l', async () => {
      throw new Error('broke');
    })
  );
  assert.ok(await tryLock(kv, 'l'), 'a failed task still opens the lock');
  assert.equal(await tryLock(kv, 'l'), undefined);
  assert.equal(await withLock(kv, 'l', work, 2), undefined);
});

void test('lock: trying again and again doesn’t keep a dead lock shut', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  // Whoever held it stopped before it could even set the expiry.
  const kv = createFakeKv();
  await kv.incrBy('l', 1);
  let opened = false;
  for (let i = 0; i < 60 && !opened; i++) {
    opened = (await tryLock(kv, 'l')) !== undefined;
    t.mock.timers.tick(1000);
  }
  assert.ok(opened);
});

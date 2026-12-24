// Regression tests for the "listening is over" bug found in the first playtest.
// Devvit's redis.expireTime returns the seconds remaining, not a Unix timestamp as documented.
// Reading it as a timestamp gave a 1970 date, Devvit turned that into a 1-second expiry,
// and the attempt vanished right after the first listen.
// These tests play a whole daily with real-world gaps between steps, under both behaviours.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../../shared/game.ts';
import { puzzleNumber } from '../../shared/daily.ts';
import {
  commentOnResult,
  memoryState,
  listenMemory,
  pressMemory,
  readyMemory,
  startMemory,
  submitMemory,
  type DailyCtx,
  type Outcome,
} from '../core/play.ts';
import { keyExpiresAt, keys, PUZZLE_DATA_TTL } from '../core/store.ts';
import { createFakeKv } from './fakeKv.ts';

const TODAY = puzzleNumber();
const USER = 't2_bob';
const ctx: DailyCtx = { userId: USER, puzzle: TODAY, today: TODAY };

const value = <T>(outcome: Outcome<T>): T => {
  if (!outcome.ok) assert.fail(`${outcome.status}: ${outcome.message}`);
  return outcome.value;
};

for (const style of ['remaining', 'timestamp'] as const) {
  void test(`expiry (${style}): a whole daily survives seconds between steps`, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const kv = createFakeKv({ expireTime: style });
    // A listen takes about 8 seconds; thinking between key presses takes a few more.
    const later = () => t.mock.timers.tick(8000);

    value(await startMemory(kv, ctx, DEFAULT_SETTINGS));
    later();
    for (let i = 1; i <= 3; i++) {
      assert.equal(value(await listenMemory(kv, ctx)).listens, i);
      later();
    }

    const playing = value(await readyMemory(kv, ctx));
    assert.equal(playing.status, 'playing');
    if (playing.status !== 'playing') return;
    later();

    const notes = playing.melody.notes.map((n) => n.midi);
    for (let i = 0; i < notes.length - 1; i++) {
      assert.equal(value(await pressMemory(kv, ctx, i, notes[i])).saved, i + 1);
      later();
    }
    const resumed = await memoryState(kv, TODAY, TODAY, USER);
    assert.equal(resumed.status, 'playing');
    if (resumed.status === 'playing')
      assert.equal(resumed.played.length, notes.length - 1);

    const done = value(await submitMemory(kv, ctx, notes));
    assert.equal(done.memory.status, 'done');
    later();

    const resultKey = keys.result(TODAY, 'memory', USER);
    const before = kv.expiresAt(resultKey);
    value(
      await commentOnResult(
        kv,
        USER,
        TODAY,
        12,
        'memory',
        'Whew',
        async () => ({})
      )
    );
    later();

    // The result is still there (so the daily can't be played again) and kept its 30 days.
    assert.equal((await memoryState(kv, TODAY, TODAY, USER)).status, 'done');
    const after = kv.expiresAt(resultKey);
    assert.ok(before !== undefined && after !== undefined);
    assert.ok(Math.abs(after - before) <= 2000, `${before} -> ${after}`);
  });
}

void test('keyExpiresAt reads both a timestamp and seconds remaining', async () => {
  const now = Date.UTC(2026, 11, 18, 8, 0, 0);
  const fixed = (raw: number) => ({ expireTime: async () => raw });
  const read = (raw: number) =>
    keyExpiresAt({ ...createFakeKv(), ...fixed(raw) }, 'k', now);
  // Unix timestamp two days from now.
  assert.equal(await read(now / 1000 + 172800), now + 172800 * 1000);
  // Two days remaining.
  assert.equal(await read(172800), now + 172800 * 1000);
  // Thirty days remaining.
  assert.equal(await read(PUZZLE_DATA_TTL), now + PUZZLE_DATA_TTL * 1000);
  // No expiry, no key, or nonsense: unknown.
  assert.equal(await read(-1), undefined);
  assert.equal(await read(-2), undefined);
  assert.equal(await read(0), undefined);
  assert.equal(await read(Number.NaN), undefined);
  // A timestamp in the past (impossible for a live key, and too big to be seconds remaining).
  assert.equal(await read(now / 1000 - 3600), undefined);
});

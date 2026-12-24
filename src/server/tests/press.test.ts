// Saving key presses as they happen: which presses still need sending, and resending
// after a failed request so the server ends with every press in order.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../../shared/game.ts';
import { puzzleNumber } from '../../shared/daily.ts';
import {
  pressesToSend,
  syncPresses,
  type PendingPress,
  type SendPress,
} from '../../shared/press.ts';
import {
  memoryState,
  listenMemory,
  pressMemory,
  readyMemory,
  startMemory,
  type DailyCtx,
} from '../core/play.ts';
import { createFakeKv, type FakeKv } from './fakeKv.ts';

const TODAY = puzzleNumber();
const ctx: DailyCtx = { userId: 't2_alice', puzzle: TODAY, today: TODAY };

void test('pressesToSend: everything after the saved count, never the last note', () => {
  assert.deepEqual(pressesToSend([], 0, 8), []);
  assert.deepEqual(pressesToSend([60], 0, 8), [{ index: 0, midi: 60 }]);
  assert.deepEqual(pressesToSend([60, 62, 64], 1, 8), [
    { index: 1, midi: 62 },
    { index: 2, midi: 64 },
  ]);
  assert.deepEqual(pressesToSend([60, 62, 64], 3, 8), []);
  // Server ahead of this tab (another tab pressed): nothing to send.
  assert.deepEqual(pressesToSend([60], 4, 8), []);
  // The 8th note goes with the submit, so at most 7 presses are sent.
  const eight = [60, 62, 64, 65, 67, 69, 71, 72];
  assert.equal(pressesToSend(eight, 0, 8).length, 7);
  assert.deepEqual(pressesToSend(eight, 7, 8), []);
  assert.deepEqual(pressesToSend([60, 62], -3, 8)[0], { index: 0, midi: 60 });
});

/** A fake server: saves a press only at the next index, like `pressMemory`. */
const fakeServer = (failOn: (call: number, press: PendingPress) => boolean) => {
  const saved: number[] = [];
  const calls: PendingPress[] = [];
  const send: SendPress = (press) => {
    calls.push(press);
    if (failOn(calls.length, press))
      return Promise.reject(new Error('offline'));
    if (press.index === saved.length) saved.push(press.midi);
    return Promise.resolve(saved.length);
  };
  return { saved, calls, send };
};

void test('syncPresses: sends each new press once when nothing fails', async () => {
  const server = fakeServer(() => false);
  const played: number[] = [];
  let count = 0;
  for (const midi of [60, 62, 64]) {
    played.push(midi);
    count = await syncPresses(played, count, 8, server.send);
  }
  assert.equal(count, 3);
  assert.deepEqual(server.saved, [60, 62, 64]);
  assert.equal(server.calls.length, 3);
});

void test('syncPresses: a failed request is retried with a wait in between', async () => {
  const server = fakeServer((call) => call === 1);
  const waits: number[] = [];
  const count = await syncPresses([60], 0, 8, server.send, (attempt) => {
    waits.push(attempt);
    return Promise.resolve();
  });
  assert.equal(count, 1);
  assert.deepEqual(server.saved, [60]);
  assert.deepEqual(waits, [1]);
});

void test('syncPresses: a press that keeps failing is resent before the next one', async () => {
  // The second press fails every try while it is first sent.
  let down = true;
  const server = fakeServer((_, press) => down && press.index === 1);
  const played = [60];
  let count = await syncPresses(played, 0, 8, server.send);
  played.push(62);
  count = await syncPresses(played, count, 8, server.send);
  assert.equal(count, 1, 'gave up on press 2 for now');
  assert.equal(server.calls.length, 1 + 3, 'tried press 2 three times');
  down = false;
  played.push(64);
  count = await syncPresses(played, count, 8, server.send);
  assert.equal(count, 3);
  assert.deepEqual(server.saved, [60, 62, 64]);
});

void test('syncPresses: if the server has fewer presses than expected, the missing ones are resent', async () => {
  const server = fakeServer(() => false);
  server.saved.push(60); // server only has the first press
  // The client wrongly believes three are saved; the fourth press reveals the gap.
  const count = await syncPresses([60, 62, 64, 65], 3, 8, server.send);
  assert.equal(count, 4);
  assert.deepEqual(server.saved, [60, 62, 64, 65]);
});

void test('syncPresses: stops (no endless loop) when the server refuses a press', async () => {
  let calls = 0;
  const refuse: SendPress = () => {
    calls += 1;
    return Promise.resolve(0);
  };
  assert.equal(await syncPresses([60, 62], 0, 8, refuse), 0);
  assert.equal(calls, 1);
});

const startPlaying = async (kv: FakeKv): Promise<number[]> => {
  await startMemory(kv, ctx, DEFAULT_SETTINGS);
  await listenMemory(kv, ctx);
  const playing = await readyMemory(kv, ctx);
  assert.ok(playing.ok && 'melody' in playing.value);
  return playing.value.melody.notes.map((n) => n.midi);
};

void test('a failed press save no longer stops later presses being saved on the server', async () => {
  const kv = createFakeKv();
  const notes = await startPlaying(kv);
  let call = 0;
  // Every request for the third press fails the first time round (3 tries).
  const send: SendPress = async (press) => {
    call += 1;
    if (press.index === 2 && call <= 5) throw new Error('offline');
    const res = await pressMemory(kv, ctx, press.index, press.midi);
    assert.ok(res.ok);
    return res.value.saved;
  };
  const played: number[] = [];
  let count = 0;
  for (const midi of notes.slice(0, 7)) {
    played.push(midi);
    count = await syncPresses(played, count, notes.length, send);
  }
  assert.equal(count, 7);
  const state = await memoryState(kv, TODAY, TODAY, ctx.userId);
  assert.equal(state.status, 'playing');
  assert.ok(state.status === 'playing');
  assert.deepEqual(state.played, notes.slice(0, 7));
});

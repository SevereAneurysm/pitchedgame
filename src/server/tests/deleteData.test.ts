// "Delete my data": everything goes, nothing comes back, nobody else is touched, and it never gives
// a second go at a puzzle.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MemoryState } from '../../shared/api.ts';
import { DEFAULT_SETTINGS } from '../../shared/game.ts';
import { zenMelody } from '../../shared/melody.ts';
import { createRng } from '../../shared/random.ts';
import { tuningPuzzle } from '../../shared/tuning.ts';
import { deletePlayer } from '../core/deleteData.ts';
import { adoptGuestGames, guestIds } from '../core/guests.ts';
import { withPrefix, type Kv } from '../core/kv.ts';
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
import { saveReminder } from '../core/reminders.ts';
import {
  cacheName,
  forgetUser,
  getSalt,
  getSettings,
  getStats,
  hasJoined,
  keys,
  MODES,
  saveJoined,
  saveSettings,
  sweepUsers,
} from '../core/store.ts';
import { createFakeKv } from './fakeKv.ts';

const TODAY = 60;
const USER = 't2_alice';
const OTHER = 't2_bob';
const [GUEST = ''] = guestIds('alice-logged-out', undefined);

const at = (
  puzzle: number,
  userId = USER,
  today = puzzle,
  guest = false
): DailyCtx => ({ userId, puzzle, today, guest });

const value = <T>(outcome: Outcome<T>): T => {
  if (!outcome.ok) assert.fail(`${outcome.status}: ${outcome.message}`);
  return outcome.value;
};

const notesOf = (state: MemoryState): number[] =>
  'melody' in state ? state.melody.notes.map((n) => n.midi) : [];

const playMemory = async (kv: Kv, ctx: DailyCtx) => {
  value(await startMemory(kv, ctx, DEFAULT_SETTINGS));
  const state = value(await readyMemory(kv, ctx));
  return value(await submitMemory(kv, ctx, notesOf(state)));
};

const centsFor = async (kv: Kv, puzzle: number) =>
  tuningPuzzle(await getSalt(kv), puzzle).strings.map(() => 0);

const playTuning = async (kv: Kv, ctx: DailyCtx) => {
  value(await startTuning(kv, ctx, { hard: true }));
  return value(await submitTuning(kv, ctx, await centsFor(kv, ctx.puzzle)));
};

const playZen = async (kv: Kv, userId: string) => {
  await startZen(kv, userId, TODAY, 'z', DEFAULT_SETTINGS);
  const right = zenMelody('z', 0).notes.map((n) => n.midi);
  value(await zenPhrase(kv, userId, 0, right));
};

/** Uses everything Pitched has, over more than a month. */
const doEverything = async (kv: Kv, userId: string) => {
  for (const ago of [31, 30, 12, 1, 0]) {
    await playMemory(kv, at(TODAY - ago, userId));
    await playTuning(kv, at(TODAY - ago, userId));
  }
  value(
    await commentOnResult(
      kv,
      userId,
      TODAY,
      1,
      'memory',
      'hi',
      async () => ({})
    )
  );
  await playZen(kv, userId);
  await saveSettings(kv, userId, { ...DEFAULT_SETTINGS, sheet: false });
  await saveJoined(kv, userId, 't5_sub');
  await saveReminder(kv, userId, 18);
  await cacheName(kv, userId, `name-of-${userId}`);
};

/** Everything in Redis, whatever kind it is. */
const dump = async (kv: Kv & { keys: () => string[] }) => {
  const all: Record<string, unknown> = {};
  for (const key of kv.keys().sort())
    all[key] = {
      text: await kv.get(key),
      hash: await kv.hGetAll(key),
      set: await kv.zRange(key, 0, -1, { by: 'rank' }),
    };
  return all;
};

/** Every place an ID still shows up: in a key, or inside a value. */
const tracesOf = async (
  kv: Kv & { keys: () => string[] },
  id: string
): Promise<string[]> =>
  Object.entries(await dump(kv))
    .filter(([key, v]) => key.includes(id) || JSON.stringify(v).includes(id))
    .map(([key]) => key);

const isClosedNote = (key: string) =>
  /^day:\d+:(memory|tuning):closed:/.test(key);

const alice = { userId: USER, today: TODAY, guests: [GUEST] };

void test('delete: every trace of the player goes, except the note about the latest games', async () => {
  const kv = createFakeKv();
  await doEverything(kv, USER);
  assert.ok(
    (await tracesOf(kv, USER)).length > 20,
    'there was a lot to delete'
  );
  assert.equal(await deletePlayer(kv, alice), true);

  const left = await tracesOf(kv, USER);
  assert.deepEqual(
    left.sort(),
    [TODAY - 1, TODAY]
      .flatMap((p) => MODES.map((m) => keys.closed(p, m, USER)))
      .sort()
  );
  // Those say nothing else, and go by themselves.
  for (const key of left) {
    assert.equal(await kv.get(key), '1');
    const until = kv.expiresAt(key);
    assert.ok(until !== undefined);
    assert.ok(until <= Date.now() + ATTEMPT_TTL * 1000);
    // Long enough: yesterday's games can be brought along by logging in until the day ends.
    assert.ok(until > Date.now() + (ATTEMPT_TTL - 60) * 1000);
  }
});

void test('delete: it looks like a new player afterwards', async () => {
  const kv = createFakeKv();
  await doEverything(kv, USER);
  await deletePlayer(kv, alice);
  assert.deepEqual(await getStats(kv, USER, TODAY), {
    points: 0,
    played: 0,
    streak: 0,
    bestStreak: 0,
    zenBest: 0,
  });
  assert.deepEqual(await getSettings(kv, USER), DEFAULT_SETTINGS);
  assert.equal(await hasJoined(kv, USER, 't5_sub'), false);
});

void test('delete: nobody else’s data changes', async () => {
  const both = createFakeKv();
  await getSalt(both);
  await doEverything(both, OTHER);
  const before = await dump(both);
  await doEverything(both, USER);
  await deletePlayer(both, alice);
  const after = Object.fromEntries(
    Object.entries(await dump(both)).filter(([key]) => !isClosedNote(key))
  );
  assert.deepEqual(after, before);
});

void test('delete: the real game and the preview are separate', async () => {
  const kv = createFakeKv();
  const preview = withPrefix(kv, 'preview:');
  await doEverything(kv, USER);
  await doEverything(preview, USER);
  await deletePlayer(kv, alice);
  assert.equal((await getStats(preview, USER, TODAY)).played, 10);
  await deletePlayer(preview, alice);
  const left = await tracesOf(kv, USER);
  assert.ok(left.every((key) => isClosedNote(key.replace(/^preview:/, ''))));
});

void test('delete: a game that was started can’t be played again, finished or not', async () => {
  for (const finished of [true, false]) {
    const kv = createFakeKv();
    const ctx = at(TODAY);
    if (finished) {
      await playMemory(kv, ctx);
      await playTuning(kv, ctx);
    } else {
      value(await startMemory(kv, ctx, DEFAULT_SETTINGS));
      value(await startTuning(kv, ctx, {}));
    }
    await deletePlayer(kv, alice);
    assert.deepEqual(value(await startMemory(kv, ctx, DEFAULT_SETTINGS)), {
      status: 'deleted',
    });
    assert.deepEqual(value(await startTuning(kv, ctx, {})), {
      status: 'deleted',
    });
    // Nor by skipping the first step.
    assert.equal((await listenMemory(kv, ctx)).ok, false);
    assert.equal(value(await readyMemory(kv, ctx)).status, 'deleted');
    assert.equal((await pressMemory(kv, ctx, 0, 60)).ok, false);
    const notes = Array.from({ length: 8 }, () => 60);
    assert.equal((await submitMemory(kv, ctx, notes)).ok, false);
    const cents = await centsFor(kv, TODAY);
    assert.equal((await submitTuning(kv, ctx, cents)).ok, false);
    const share = () =>
      commentOnResult(kv, USER, TODAY, 1, 'memory', '', async () => ({}));
    assert.equal((await share()).ok, false);
    // And trying didn't save anything.
    assert.ok((await tracesOf(kv, USER)).every(isClosedNote));
  }
});

void test('delete: a game that wasn’t started yet can be, and counts from zero', async () => {
  const kv = createFakeKv();
  await playMemory(kv, at(TODAY - 1));
  await playMemory(kv, at(TODAY));
  await deletePlayer(kv, alice);
  assert.equal((await tuningState(kv, TODAY, TODAY, USER)).status, 'new');
  const { stats, tuning } = await playTuning(kv, at(TODAY));
  if (tuning.status !== 'done') assert.fail(tuning.status);
  assert.equal(stats.played, 1);
  assert.equal(stats.streak, 1);
  assert.equal(stats.points, tuning.result.grade.points);
  assert.deepEqual(tuning.standing, { rank: 1, players: 1 });
});

void test('delete: tomorrow is a normal day', async () => {
  const kv = createFakeKv();
  await doEverything(kv, USER);
  await deletePlayer(kv, alice);
  // The old post says it's over, like any other day they didn't play.
  assert.equal(
    (await memoryState(kv, TODAY, TODAY + 1, USER)).status,
    'missed'
  );
  assert.equal(
    (await tuningState(kv, TODAY, TODAY + 1, USER)).status,
    'missed'
  );
  const { stats } = await playMemory(kv, at(TODAY + 1));
  assert.equal(stats.played, 1);
  assert.equal(stats.streak, 1);
});

void test('delete: playing logged out and then logging in doesn’t get round it', async () => {
  for (const [today, finished] of [
    [TODAY, true],
    [TODAY, false],
    [TODAY + 1, true],
  ] as const) {
    const kv = createFakeKv();
    await playMemory(kv, at(TODAY));
    await deletePlayer(kv, alice);
    // They know the melody now, so this one is perfect. The second time, they log in halfway.
    const loggedOut = at(TODAY, GUEST, TODAY, true);
    if (finished) await playMemory(kv, loggedOut);
    else value(await startMemory(kv, loggedOut, DEFAULT_SETTINGS));
    assert.equal(await adoptGuestGames(kv, at(TODAY, USER, today), [GUEST]), 0);
    assert.deepEqual(
      (await tracesOf(kv, USER)).filter((k) => !isClosedNote(k)),
      []
    );
    assert.equal((await getStats(kv, USER, today)).played, 0);
    assert.equal(await kv.zCard(keys.dayScores(TODAY, 'memory')), 0);
    assert.deepEqual(await tracesOf(kv, GUEST), []);
  }
});

void test('delete: what they did logged out goes too, and counts as started', async () => {
  const kv = createFakeKv();
  for (const puzzle of [TODAY - 2, TODAY - 1, TODAY])
    await playMemory(kv, at(puzzle, GUEST, puzzle, true));
  value(await startTuning(kv, at(TODAY, GUEST, TODAY, true), {}));
  await startZen(kv, GUEST, TODAY, 'z', DEFAULT_SETTINGS);
  await deletePlayer(kv, alice);
  assert.deepEqual(await tracesOf(kv, GUEST), []);
  const start = value(await startMemory(kv, at(TODAY), DEFAULT_SETTINGS));
  assert.equal(start.status, 'deleted');
  assert.equal(value(await startTuning(kv, at(TODAY), {})).status, 'deleted');
});

void test('delete: doing it twice is fine, and doing it with nothing saved saves nothing', async () => {
  const kv = createFakeKv();
  assert.equal(await deletePlayer(kv, alice), true);
  assert.deepEqual(kv.keys(), []);
  await playMemory(kv, at(TODAY));
  assert.equal(await deletePlayer(kv, alice), true);
  const once = await dump(kv);
  assert.equal(await deletePlayer(kv, alice), true);
  assert.deepEqual(await dump(kv), once);
  assert.equal((await memoryState(kv, TODAY, TODAY, USER)).status, 'deleted');
});

void test('delete: whatever another tab is doing, nothing comes back', async () => {
  const rng = createRng('races');
  const wait = (ms: number) =>
    new Promise((r) => setTimeout(r, rng.next() * ms));
  await Promise.all(
    Array.from({ length: 150 }, async (_, i) => {
      const kv = createFakeKv();
      const ctx = at(TODAY);
      const old = at(TODAY - 1, USER, TODAY);
      // Memory is one key from the end, yesterday's Tuning is still open, and so is a Zen run.
      value(await startTuning(kv, at(TODAY - 1), {}));
      value(await startMemory(kv, ctx, DEFAULT_SETTINGS));
      const state = value(await readyMemory(kv, ctx));
      await playTuning(kv, ctx);
      await startZen(kv, USER, TODAY, 'z', DEFAULT_SETTINGS);
      await playMemory(kv, at(TODAY - 1, GUEST, TODAY - 1, true));
      const cents = await centsFor(kv, TODAY - 1);
      const phrase = zenMelody('z', 0).notes.map((n) => n.midi);

      const [deleted] = await Promise.all([
        wait(12).then(() => deletePlayer(kv, alice)),
        wait(12).then(() => pressMemory(kv, ctx, 0, 60)),
        wait(12).then(() => submitMemory(kv, ctx, notesOf(state))),
        wait(12).then(() => submitTuning(kv, old, cents)),
        wait(12).then(() => zenPhrase(kv, USER, 0, phrase)),
        wait(12).then(() => adoptGuestGames(kv, old, [GUEST])),
        wait(12).then(() =>
          commentOnResult(kv, USER, TODAY, 1, 'tuning', '', async () => {
            await wait(12); // Reddit takes a moment.
            return {};
          })
        ),
      ]);
      assert.equal(deleted, true, `run ${i}`);
      const left = await tracesOf(kv, USER);
      assert.deepEqual(
        left.filter((k) => !isClosedNote(k)),
        [],
        `run ${i}`
      );
      assert.deepEqual(await tracesOf(kv, GUEST), [], `run ${i}`);
      assert.equal(kv.keys().filter((k) => k.endsWith('lock')).length, 0);
    })
  );
});

void test('delete: a Zen phrase being marked can’t put the best score back', async () => {
  const right = zenMelody('z', 0).notes.map((n) => n.midi);
  // Every moment the delete could arrive in.
  for (let moment = 0; moment < 40; moment++) {
    const kv = createFakeKv();
    await startZen(kv, USER, TODAY, 'z', DEFAULT_SETTINGS);
    let deleting: Promise<boolean> | undefined;
    let calls = 0;
    const watched = new Proxy(kv, {
      get: (target, name, receiver) => {
        const real: unknown = Reflect.get(target, name, receiver);
        if (typeof real !== 'function') return real;
        return async (...args: unknown[]) => {
          if (calls++ === moment) {
            deleting = deletePlayer(kv, alice);
            await new Promise((r) => setTimeout(r, 25)); // Time to delete it all, if it could.
          }
          return real.apply(target, args);
        };
      },
    });
    await zenPhrase(watched, USER, 0, right);
    if (!deleting) return assert.ok(moment > 5, 'it was tried at each step');
    assert.equal(await deleting, true, String(moment));
    assert.deepEqual(await tracesOf(kv, USER), [], String(moment));
  }
});

void test('delete: says no, and changes nothing, while something is still being saved', async () => {
  const kv = createFakeKv();
  await playMemory(kv, at(TODAY));
  // A comment that Reddit is very slow to take.
  let finish = () => undefined as void;
  const slow = new Promise<void>((resolve) => (finish = resolve));
  const sharing = commentOnResult(
    kv,
    USER,
    TODAY,
    1,
    'memory',
    '',
    async () => {
      await slow;
      return {};
    }
  );
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(await deletePlayer(kv, alice), false);
  assert.equal((await getStats(kv, USER, TODAY)).played, 1);
  assert.equal((await memoryState(kv, TODAY, TODAY, USER)).status, 'done');
  finish();
  value(await sharing);
  assert.equal(await deletePlayer(kv, alice), true);
  assert.ok((await tracesOf(kv, USER)).every(isClosedNote));
});

void test('delete: if Redis fails halfway, trying again finishes the job', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.mock.method(console, 'error', () => undefined);
  for (let i = 0; i < 60; i++) {
    const kv = createFakeKv();
    await doEverything(kv, USER);
    // The i-th call fails, and everything after it, like a server that stopped.
    let calls = 0;
    const dying = new Proxy(kv, {
      get: (target, name, receiver) => {
        const real: unknown = Reflect.get(target, name, receiver);
        if (typeof real !== 'function') return real;
        return async (...args: unknown[]) => {
          if (calls++ >= i) throw new Error('Redis is down');
          return real.apply(target, args);
        };
      },
    });
    await deletePlayer(dying, alice).catch(() => undefined);
    // Its locks open by themselves.
    t.mock.timers.tick(41_000);
    // Whatever it got to, there's no second go in the meantime.
    const status = (await memoryState(kv, TODAY, TODAY, USER)).status;
    assert.ok(status === 'done' || status === 'deleted', `${i}: ${status}`);
    // A lock left without an expiry gets one on the first try, and is open by the second.
    if (!(await deletePlayer(kv, alice))) {
      t.mock.timers.tick(41_000);
      assert.equal(await deletePlayer(kv, alice), true, String(i));
    }
    assert.ok((await tracesOf(kv, USER)).every(isClosedNote), String(i));
    assert.equal((await memoryState(kv, TODAY, TODAY, USER)).status, 'deleted');
  }
});

void test('delete: the account check can’t put them back on its list', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  for (const answer of ['exists', 'unknown'] as const) {
    const kv = createFakeKv();
    await playMemory(kv, at(TODAY));
    t.mock.timers.tick(25 * 60 * 60 * 1000);
    await sweepUsers(
      kv,
      async () => {
        await deletePlayer(kv, alice);
        return answer;
      },
      TODAY
    );
    assert.equal(await kv.zCard(keys.users()), 0, answer);
  }
});

void test('a deleted Reddit account loses those notes as well', async () => {
  const kv = createFakeKv();
  await playMemory(kv, at(TODAY));
  await deletePlayer(kv, alice);
  await playTuning(kv, at(TODAY));
  await forgetUser(kv, USER, TODAY);
  assert.deepEqual(await tracesOf(kv, USER), []);
});

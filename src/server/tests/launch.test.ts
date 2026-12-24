// Launch and the global puzzle: Pitched #1 is the same day everywhere, every subreddit gets the
// same melody, and nothing before launch counts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  displayNumber,
  parseLaunchDate,
  puzzleDate,
  puzzleName,
  puzzleNumber,
  type Launch,
} from '../../shared/daily.ts';
import { DEFAULT_SETTINGS } from '../../shared/game.ts';
import type { MemoryState } from '../../shared/api.ts';
import type { Kv } from '../core/kv.ts';
import { storeFor, storesFrom } from '../core/launch.ts';
import {
  memoryState,
  listenMemory,
  readyMemory,
  startMemory,
  startZen,
  submitMemory,
  zenPhrase,
  type DailyCtx,
  type Outcome,
} from '../core/play.ts';
import { ensureDailyPost, type PostDeps } from '../core/posts.ts';
import {
  cacheName,
  getSalt,
  getStats,
  keys,
  saveSettings,
  sweepUsers,
  adoptPuzzleSecret,
} from '../core/store.ts';
import { zenMelody } from '../../shared/melody.ts';
import { createFakeKv } from './fakeKv.ts';

const TODAY = puzzleNumber();
const USER = 't2_carol';
const ctx: DailyCtx = { userId: USER, puzzle: TODAY, today: TODAY };

const value = <T>(outcome: Outcome<T>): T => {
  if (!outcome.ok) assert.fail(`${outcome.status}: ${outcome.message}`);
  return outcome.value;
};

const notesOf = (daily: MemoryState): number[] => {
  if (!('melody' in daily)) assert.fail(`no melody in ${daily.status}`);
  return daily.melody.notes.map((n) => n.midi);
};

/** Plays a daily perfectly from start to finish. */
const playDaily = async (kv: Kv, c: DailyCtx = ctx): Promise<number[]> => {
  value(await startMemory(kv, c, DEFAULT_SETTINGS));
  value(await listenMemory(kv, c));
  const notes = notesOf(value(await readyMemory(kv, c)));
  value(await submitMemory(kv, c, notes));
  return notes;
};

/** Makes daily posts for one subreddit and records their titles. */
const subreddit = (name: string, launch: Launch) => {
  const titles: string[] = [];
  const deps: PostDeps = {
    kv: createFakeKv(),
    subredditName: name,
    launch,
    submitPost: async ({ puzzle, title }) => {
      titles.push(title);
      return { id: `t3_${name}_${puzzle}`, permalink: `/r/${name}/${puzzle}/` };
    },
    startScoreThread: async (postId) => `t1_${postId}`,
  };
  return { deps, titles };
};

// ---------- The date ----------

void test('launch date: the day in the setting is Pitched #1', () => {
  const launch = parseLaunchDate('2027-01-05');
  assert.ok(launch !== undefined);
  assert.equal(puzzleDate(launch).toISOString(), '2027-01-05T00:00:00.000Z');
  assert.equal(displayNumber(launch, launch), 1);
  assert.equal(displayNumber(launch + 11, launch), 12);
  assert.equal(parseLaunchDate(' 2027-01-05 '), launch);
});

void test('launch date: anything that is not a real date is ignored', () => {
  for (const text of [
    '',
    'soon',
    '5/1/2027',
    '2027-1-5',
    '2027-02-31',
    '2027-13-01',
    '2027-00-10',
    '2027-01-05T00:00',
  ])
    assert.equal(parseLaunchDate(text), undefined, text);
});

void test('launch date: puzzles before launch have no number', () => {
  assert.equal(displayNumber(TODAY, undefined), null);
  assert.equal(displayNumber(TODAY, TODAY + 1), null);
  assert.equal(puzzleName(null), 'Pitched preview');
  assert.equal(puzzleName(1), 'Pitched #1');
});

// ---------- The same everywhere ----------

void test('global: every subreddit posts the same number on the same day', async () => {
  const a = subreddit('pitched', TODAY - 4);
  const b = subreddit('piano', TODAY - 4);
  await ensureDailyPost(a.deps, TODAY);
  // The second subreddit installs a day later and joins the same count.
  await ensureDailyPost(b.deps, TODAY + 1);
  await ensureDailyPost(a.deps, TODAY + 1);
  assert.match(a.titles[0] ?? '', /^Pitched #5: /);
  assert.match(a.titles[1] ?? '', /^Pitched #6: /);
  assert.equal(b.titles[0], a.titles[1]);
});

void test('global: every subreddit gets the same melody from the app-wide secret', async () => {
  const [a, b, c] = [createFakeKv(), createFakeKv(), createFakeKv()];
  // One subreddit already had its own salt from before the secret was set.
  await getSalt(b);
  for (const kv of [a, b]) await adoptPuzzleSecret(kv, 'a long random text');
  const melody = await playDaily(a);
  assert.deepEqual(await playDaily(b), melody);
  // Each keeps its own scores.
  for (const kv of [a, b])
    assert.equal(await kv.zCard(keys.dayScores(TODAY, 'memory')), 1);

  await adoptPuzzleSecret(c, 'another text');
  assert.notEqual(await getSalt(c), await getSalt(a));
});

void test('global: without the secret, a subreddit keeps one melody of its own', async () => {
  const kv = createFakeKv();
  await adoptPuzzleSecret(kv, undefined);
  const salts = await Promise.all([1, 2, 3].map(() => getSalt(kv)));
  assert.equal(new Set(salts).size, 1);
  await adoptPuzzleSecret(kv, undefined);
  assert.equal(await getSalt(kv), salts[0]);
});

// ---------- Preview and launch ----------

void test('preview: without a launch date, posts say so and nothing reaches the real scores', async () => {
  const { deps, titles } = subreddit('PitchedGame', undefined);
  await ensureDailyPost(deps, TODAY);
  assert.match(titles[0] ?? '', /^Pitched preview: /);

  const shared = createFakeKv();
  const stores = storesFrom(shared);
  const kv = storeFor(stores, TODAY, undefined);
  await playDaily(kv);
  const run = await startZen(kv, USER, TODAY, 'seed', DEFAULT_SETTINGS);
  const phrase = zenMelody(run.seed, 0).notes.map((n) => n.midi);
  value(await zenPhrase(kv, USER, 0, phrase));
  await cacheName(kv, USER, 'carol');

  // The game works in full for testers...
  const preview = await getStats(kv, USER, TODAY);
  assert.equal(preview.played, 1);
  assert.ok(preview.zenBest > 0);
  // ...but every key it wrote is a preview key.
  for (const key of shared.keys()) assert.match(key, /^preview:/);
});

void test('launch: everyone starts from zero, with a new secret', async () => {
  const launch = TODAY;
  const stores = storesFrom(createFakeKv());
  // Yesterday was still a preview.
  const yesterday: DailyCtx = {
    userId: USER,
    puzzle: TODAY - 1,
    today: TODAY - 1,
  };
  await playDaily(storeFor(stores, TODAY - 1, launch), yesterday);

  const live = storeFor(stores, TODAY, launch);
  assert.equal(live, stores.live);
  assert.deepEqual(await getStats(live, USER, TODAY), {
    points: 0,
    played: 0,
    streak: 0,
    bestStreak: 0,
    zenBest: 0,
  });
  assert.equal(await live.zCard(keys.lifetime()), 0);
  assert.notEqual(await getSalt(live), await getSalt(stores.preview));

  // The streak counts from launch day, not from the preview.
  await playDaily(live);
  assert.equal((await getStats(live, USER, TODAY)).streak, 1);
});

void test('launch: a preview game started before midnight can still be finished', async () => {
  const launch = TODAY;
  const stores = storesFrom(createFakeKv());
  const before: DailyCtx = {
    userId: USER,
    puzzle: TODAY - 1,
    today: TODAY - 1,
  };
  const kv = storeFor(stores, TODAY - 1, launch);
  value(await startMemory(kv, before, DEFAULT_SETTINGS));
  value(await listenMemory(kv, before));

  const after: DailyCtx = { ...before, today: TODAY };
  const notes = notesOf(value(await readyMemory(kv, after)));
  value(await submitMemory(kv, after, notes));
  assert.equal((await memoryState(kv, TODAY - 1, TODAY, USER)).status, 'done');
  assert.equal((await getStats(stores.live, USER, TODAY)).played, 0);
});

void test('wipe: a deleted account is removed from the preview and the real game', async () => {
  const shared = createFakeKv();
  const stores = storesFrom(shared);
  for (const kv of [stores.live, stores.preview]) {
    await playDaily(kv);
    await cacheName(kv, USER, 'carol');
    await saveSettings(kv, 't2_dave', DEFAULT_SETTINGS);
    // Not checked for a day, so it's due.
    await kv.zAdd(keys.users(), { member: USER, score: 1 });
    assert.equal(
      await sweepUsers(
        kv,
        async (id) => (id === USER ? 'gone' : 'exists'),
        TODAY
      ),
      1
    );
  }
  // Short locks expire within a minute; nothing else may name the account.
  const left = shared
    .keys()
    .filter((k) => k.includes(USER))
    .filter((k) => (shared.expiresAt(k) ?? Infinity) > Date.now() + 61_000);
  assert.deepEqual(left, []);
  // The other player is untouched.
  assert.ok((await stores.live.hGetAll(keys.user('t2_dave'))).settings);
});

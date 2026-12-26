// Server robustness: one attempt per player, presses in order, locked settings,
// server-side scoring, comment rules, idempotent posting, TTLs and the user wipe.
// Runs the real server logic against an in-memory Redis (fakeKv.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MemoryState } from '../../shared/api.ts';
import {
  COMMENT_MAX_LENGTH,
  DEFAULT_SETTINGS,
  type Settings,
} from '../../shared/game.ts';
import { zenMelody, type Melody } from '../../shared/melody.ts';
import { puzzleDate, puzzleNumber } from '../../shared/daily.ts';
import {
  COMMENT_FAILED_MESSAGE,
  commentOnResult,
  memoryState,
  listenMemory,
  pressMemory,
  readyMemory,
  startMemory,
  startZen,
  submitMemory,
  zenPhrase,
  type DailyCtx,
  type Outcome,
} from '../core/play.ts';
import {
  ensureDailyPost,
  ensureScoreThread,
  forgetPost,
  forgetScoreThread,
  puzzleForPost,
  todayUrl,
  type PostDeps,
} from '../core/posts.ts';
import {
  forgetUser,
  sweepUsers,
  type AccountCheck,
  getSettings,
  getStats,
  hasJoined,
  keys,
  PUZZLE_DATA_TTL,
  saveJoined,
  saveSettings,
} from '../core/store.ts';
import { createFakeKv, type FakeKv } from './fakeKv.ts';

const TODAY = puzzleNumber();
const USER = 't2_alice';
const ctx: DailyCtx = { userId: USER, puzzle: TODAY, today: TODAY };

const allOff: Settings = {
  highlights: false,
  sheet: false,
  names: false,
  guide: true,
  labels: 'auto',
};

const allOn: Settings = {
  highlights: true,
  sheet: true,
  names: true,
  guide: true,
  labels: 'auto',
};

const value = <T>(outcome: Outcome<T>): T => {
  if (!outcome.ok) assert.fail(`${outcome.status}: ${outcome.message}`);
  return outcome.value;
};

const melodyOf = (daily: MemoryState): Melody => {
  if (!('melody' in daily)) assert.fail(`no melody in ${daily.status}`);
  return daily.melody;
};

const notesOf = (melody: Melody): number[] => melody.notes.map((n) => n.midi);

/** A wrong key far from the target (always red), still on the keyboard. */
const wrong = (midi: number): number => (midi <= 68 ? midi + 5 : midi - 5);

/** Starts today's daily and gets to the playing stage. Returns the melody. */
const startPlaying = async (
  kv: FakeKv,
  settings: Settings = DEFAULT_SETTINGS,
  c: DailyCtx = ctx
): Promise<Melody> => {
  const started = value(await startMemory(kv, c, settings));
  assert.equal(started.status, 'listening');
  value(await listenMemory(kv, c));
  const playing = value(await readyMemory(kv, c));
  assert.equal(playing.status, 'playing');
  return melodyOf(playing);
};

// ---------- One attempt per user per puzzle ----------

void test('one attempt: starting twice changes nothing', async () => {
  const kv = createFakeKv();
  value(await startMemory(kv, ctx, DEFAULT_SETTINGS));
  value(await listenMemory(kv, ctx));
  const again = value(await startMemory(kv, ctx, allOff));
  assert.equal(again.status, 'listening');
  if (again.status !== 'listening') return;
  assert.equal(again.listens, 1);
  assert.deepEqual(again.settings, DEFAULT_SETTINGS);
});

void test('one attempt: two tabs starting at once make one attempt with one set of settings', async () => {
  const kv = createFakeKv();
  const [a, b] = await Promise.all([
    startMemory(kv, ctx, DEFAULT_SETTINGS),
    startMemory(kv, ctx, allOff),
  ]);
  const states = [a, b].filter((o) => o.ok);
  assert.ok(states.length >= 1);
  const state = await memoryState(kv, TODAY, TODAY, USER);
  assert.equal(state.status, 'listening');
  if (state.status !== 'listening') return;
  assert.deepEqual(state.settings, DEFAULT_SETTINGS);
});

void test('one attempt: double submit records one result and one game', async () => {
  const kv = createFakeKv();
  const melody = await startPlaying(kv);
  const played = notesOf(melody);
  const [first, second] = await Promise.all([
    submitMemory(kv, ctx, played),
    submitMemory(kv, ctx, played.map(wrong)),
  ]);
  const done = [first, second].filter((o) => o.ok);
  assert.ok(done.length >= 1);
  for (const o of [first, second]) {
    if (!o.ok) assert.equal(o.status, 409);
  }
  const stats = await getStats(kv, USER, TODAY);
  assert.equal(stats.played, 1);
  const state = await memoryState(kv, TODAY, TODAY, USER);
  assert.equal(state.status, 'done');
  if (state.status !== 'done') return;
  assert.equal(stats.points, state.result.points);
  assert.equal(await kv.zCard(keys.dayScores(TODAY, 'memory')), 1);
});

void test('one attempt: submitting again after it is done returns the same result', async () => {
  const kv = createFakeKv();
  const melody = await startPlaying(kv);
  const first = value(await submitMemory(kv, ctx, notesOf(melody)));
  const second = value(await submitMemory(kv, ctx, notesOf(melody).map(wrong)));
  assert.deepEqual(second.memory, first.memory);
  assert.equal(second.stats.played, 1);
  const restart = value(await startMemory(kv, ctx, allOff));
  assert.equal(restart.status, 'done');
});

void test('one attempt: refresh mid-game resumes with saved presses, which win over the browser', async () => {
  const kv = createFakeKv();
  const melody = await startPlaying(kv);
  const target = notesOf(melody);
  // Three presses saved, the first one wrong.
  const firstNote = target[0];
  assert.ok(firstNote !== undefined);
  const pressed = [wrong(firstNote), ...target.slice(1, 3)];
  for (const [i, midi] of pressed.entries()) {
    assert.equal(value(await pressMemory(kv, ctx, i, midi)).saved, i + 1);
  }
  // "Refresh": the state comes back from the server.
  const resumed = await memoryState(kv, TODAY, TODAY, USER);
  assert.equal(resumed.status, 'playing');
  if (resumed.status !== 'playing') return;
  assert.deepEqual(resumed.played, pressed);
  // The browser tries to sneak in the right first note: the saved wrong one stays.
  const done = value(await submitMemory(kv, ctx, target));
  if (done.memory.status !== 'done') assert.fail('not done');
  assert.equal(done.memory.result.played[0], pressed[0]);
  assert.equal(done.memory.result.marks[0], 'red');
});

void test('one attempt: a finished puzzle can no longer be started, and yesterday can only be finished', async () => {
  const kv = createFakeKv();
  const yesterday: DailyCtx = { ...ctx, puzzle: TODAY - 1 };
  const start = await startMemory(kv, yesterday, DEFAULT_SETTINGS);
  assert.equal(start.ok, false);
  // An attempt started yesterday can be finished after midnight.
  const before: DailyCtx = { ...ctx, puzzle: TODAY - 1, today: TODAY - 1 };
  const melody = await startPlaying(kv, DEFAULT_SETTINGS, before);
  const done = value(await submitMemory(kv, yesterday, notesOf(melody)));
  assert.equal(done.memory.status, 'done');
  // Two days later it is closed.
  const old: DailyCtx = { ...ctx, puzzle: TODAY - 2 };
  assert.equal((await submitMemory(kv, old, notesOf(melody))).ok, false);
});

// ---------- Presses ----------

void test('presses: saved in order; out-of-order, repeated and junk presses are ignored', async () => {
  const kv = createFakeKv();
  await startPlaying(kv);
  assert.equal(value(await pressMemory(kv, ctx, 1, 64)).saved, 0); // skips 0
  assert.equal(value(await pressMemory(kv, ctx, 0, 60)).saved, 1);
  assert.equal(value(await pressMemory(kv, ctx, 0, 62)).saved, 1); // repeat
  assert.equal(value(await pressMemory(kv, ctx, 1, 59)).saved, 1); // off keyboard
  assert.equal(value(await pressMemory(kv, ctx, 1, 61.5)).saved, 1);
  assert.equal(value(await pressMemory(kv, ctx, '1', 62)).saved, 1);
  assert.equal(value(await pressMemory(kv, ctx, 1, 62)).saved, 2);
  const state = await memoryState(kv, TODAY, TODAY, USER);
  if (state.status !== 'playing') assert.fail(state.status);
  assert.deepEqual(state.played, [60, 62]);
});

void test('presses: two tabs pressing the same position keep only one', async () => {
  const kv = createFakeKv();
  await startPlaying(kv);
  const results = await Promise.all([
    pressMemory(kv, ctx, 0, 60),
    pressMemory(kv, ctx, 0, 72),
  ]);
  const state = await memoryState(kv, TODAY, TODAY, USER);
  if (state.status !== 'playing') assert.fail(state.status);
  assert.equal(state.played.length, 1);
  assert.ok(results.every((r) => r.ok));
});

void test('presses: never more than the melody length', async () => {
  const kv = createFakeKv();
  const melody = await startPlaying(kv);
  for (let i = 0; i < 12; i++) await pressMemory(kv, ctx, i, 60);
  const state = await memoryState(kv, TODAY, TODAY, USER);
  if (state.status !== 'playing') assert.fail(state.status);
  assert.equal(state.played.length, melody.notes.length);
});

void test('presses: rejected before playing and after the attempt ends', async () => {
  const kv = createFakeKv();
  assert.equal((await pressMemory(kv, ctx, 0, 60)).ok, false);
  value(await startMemory(kv, ctx, DEFAULT_SETTINGS));
  assert.equal((await pressMemory(kv, ctx, 0, 60)).ok, false); // still listening
  value(await readyMemory(kv, ctx));
  const melody = melodyOf(await memoryState(kv, TODAY, TODAY, USER));
  value(await submitMemory(kv, ctx, notesOf(melody)));
  const late = await pressMemory(kv, ctx, 0, 60);
  assert.equal(late.ok, false);
  const state = await memoryState(kv, TODAY, TODAY, USER);
  if (state.status !== 'done') assert.fail(state.status);
  assert.deepEqual(state.result.played, notesOf(melody));
});

// ---------- Listens ----------

void test('listens: at most three, and none after playing starts', async () => {
  const kv = createFakeKv();
  value(await startMemory(kv, ctx, DEFAULT_SETTINGS));
  assert.equal(value(await listenMemory(kv, ctx)).listens, 1);
  assert.equal(value(await listenMemory(kv, ctx)).listens, 2);
  assert.equal(value(await listenMemory(kv, ctx)).listens, 3);
  assert.equal((await listenMemory(kv, ctx)).ok, false);
  value(await readyMemory(kv, ctx));
  assert.equal((await listenMemory(kv, ctx)).ok, false);
});

void test('listens: two tabs use up two, and one listen sent twice uses up one', async () => {
  const kv = createFakeKv();
  value(await startMemory(kv, ctx, DEFAULT_SETTINGS));
  await Promise.all([
    listenMemory(kv, ctx, 'tab-a'),
    listenMemory(kv, ctx, 'tab-b'),
  ]);
  assert.equal(value(await listenMemory(kv, ctx, 'c')).listens, 3);
  // The reply got lost, so the browser asks again. It's still the third listen.
  assert.equal(value(await listenMemory(kv, ctx, 'c')).listens, 3);
  assert.equal((await listenMemory(kv, ctx, 'd')).ok, false);
});

void test('listens: a listen in one tab can’t undo playing in another', async () => {
  // Every order the two requests could interleave in.
  for (let i = 0; i < 20; i++) {
    const kv = createFakeKv();
    value(await startMemory(kv, ctx, DEFAULT_SETTINGS));
    const wait = () => new Promise((r) => setTimeout(r, Math.random() * 3));
    await Promise.all([
      wait().then(() => listenMemory(kv, ctx)),
      wait().then(async () => {
        await readyMemory(kv, ctx);
        await pressMemory(kv, ctx, 0, 60);
      }),
    ]);
    const state = await memoryState(kv, TODAY, TODAY, USER);
    if (state.status !== 'playing') assert.fail(state.status);
    assert.deepEqual(state.played, [60]);
  }
});

void test('settings lock: changing settings mid-attempt does not change the multiplier', async () => {
  const kv = createFakeKv();
  const melody = await startPlaying(kv, allOn);
  // The player flips every aid off after starting (as /api/settings would save).
  await saveSettings(kv, USER, allOff);
  value(await startMemory(kv, ctx, allOff));
  const done = value(await submitMemory(kv, ctx, notesOf(melody)));
  if (done.memory.status !== 'done') assert.fail(done.memory.status);
  assert.equal(done.memory.result.multiplier, 1);
  assert.equal(done.memory.result.points, 1000);
  assert.deepEqual(done.memory.result.settings, allOn);
  // Their saved preference still updates for next time.
  assert.deepEqual(await getSettings(kv, USER), allOff);
});

void test('settings lock: starting saves the chosen settings as the preference', async () => {
  const kv = createFakeKv();
  value(await startMemory(kv, ctx, allOff));
  assert.deepEqual(await getSettings(kv, USER), allOff);
});

void test('settings lock: Zen runs keep the settings they started with', async () => {
  const kv = createFakeKv();
  await startZen(kv, USER, TODAY, 'zen-seed', allOn);
  await saveSettings(kv, USER, allOff);
  const phrase = value(
    await zenPhrase(kv, USER, 0, notesOf(zenMelody('zen-seed', 0)))
  );
  assert.equal(phrase.points, 1000);
});

// ---------- Server-side marking ----------

void test('scoring: marks and points come from the server, whatever the browser sends', async () => {
  const kv = createFakeKv();
  const melody = await startPlaying(kv, allOff);
  const target = notesOf(melody);
  const sent = target.map((m, i) => (i < 2 ? wrong(m) : m));
  const done = value(await submitMemory(kv, ctx, sent));
  if (done.memory.status !== 'done') assert.fail(done.memory.status);
  const r = done.memory.result;
  assert.deepEqual(r.marks.slice(0, 2), ['red', 'red']);
  assert.ok(r.marks.slice(2).every((m) => m === 'green'));
  // 2 mistakes at 2.0x: 2 x 826.
  assert.equal(r.points, 1653);
  assert.equal(r.multiplier, 2);
});

void test('scoring: bad note lists are refused', async () => {
  const kv = createFakeKv();
  const melody = await startPlaying(kv);
  const target = notesOf(melody);
  for (const bad of [
    target.slice(1),
    [...target, 60],
    target.map((m, i) => (i === 0 ? 100 : m)),
    target.map((m, i) => (i === 0 ? String(m) : m)),
    'all green',
    null,
  ]) {
    const outcome = await submitMemory(kv, ctx, bad);
    assert.equal(outcome.ok, false, JSON.stringify(bad));
  }
  assert.equal((await getStats(kv, USER, TODAY)).played, 0);
});

void test('scoring: Zen phrases are marked on the server and must come in order', async () => {
  const kv = createFakeKv();
  await startZen(kv, USER, TODAY, 'z', allOn);
  assert.equal(
    (await zenPhrase(kv, USER, 1, notesOf(zenMelody('z', 1)))).ok,
    false
  );
  const target = notesOf(zenMelody('z', 0));
  const [a, b] = await Promise.all([
    zenPhrase(kv, USER, 0, target),
    zenPhrase(kv, USER, 0, target),
  ]);
  // Marked once; a phrase sent again gets the same marks back.
  assert.deepEqual(value(a), value(b));
  assert.equal(value(a).score, 1000);
  const best = (await getStats(kv, USER, TODAY)).zenBest;
  assert.equal(best, 1000);
});

void test('zen: losing all lives ends the run and only the best run is kept', async () => {
  const kv = createFakeKv();
  const playRun = async (seed: string, rightPhrases: number) => {
    await startZen(kv, USER, TODAY, seed, allOn);
    for (let i = 0; ; i++) {
      const target = notesOf(zenMelody(seed, i));
      const played = i < rightPhrases ? target : target.map(wrong);
      const step = value(await zenPhrase(kv, USER, i, played));
      if (step.gameOver) return step;
    }
  };
  const good = await playRun('good', 4);
  assert.equal(good.lives, 0);
  assert.equal(good.score, 4000);
  assert.equal((await getStats(kv, USER, TODAY)).zenBest, 4000);
  const worse = await playRun('worse', 1);
  assert.equal(worse.score, 1000);
  assert.equal(worse.newBest, false);
  assert.equal((await getStats(kv, USER, TODAY)).zenBest, 4000);
  assert.equal(await kv.zScore(keys.zenBoard(), USER), 4000);
  // If the last phrase's reply got lost, sending it again still shows how the run ended.
  const again = await zenPhrase(kv, USER, worse.nextIndex - 1, []);
  assert.deepEqual(value(again), worse);
  assert.equal((await zenPhrase(kv, USER, worse.nextIndex, [])).ok, false);
  // Whatever is left of a run is gone within a day.
  const at = kv.expiresAt(keys.zenRun(USER));
  assert.ok(at !== undefined && at <= Date.now() + 24 * 60 * 60 * 1000);
});

// ---------- Comments ----------

const finish = async (kv: FakeKv) => {
  const melody = await startPlaying(kv, allOn);
  value(await submitMemory(kv, ctx, notesOf(melody)));
};

void test('comment: needs a finished result, posts once, with the stats line', async () => {
  const kv = createFakeKv();
  const posted: string[] = [];
  const post = async (text: string) => {
    posted.push(text);
    return { permalink: '/r/PitchedGame/comments/abc/x/def/' };
  };
  assert.equal(
    (await commentOnResult(kv, USER, TODAY, 12, 'memory', 'hi', post)).ok,
    false
  );
  await finish(kv);
  const first = value(
    await commentOnResult(kv, USER, TODAY, 12, 'memory', ' hi ', post)
  );
  assert.equal(
    first.url,
    'https://www.reddit.com/r/PitchedGame/comments/abc/x/def/'
  );
  assert.equal(posted.length, 1);
  assert.match(
    posted[0] ?? '',
    /^hi\n\n\^\(Pitched #12 \| Memory \| Score: 1,000\/2,000/
  );
  assert.equal(
    (await commentOnResult(kv, USER, TODAY, 12, 'memory', 'again', post)).ok,
    false
  );
  assert.equal(posted.length, 1);
});

void test('comment: a blank comment is just the stats line', async () => {
  const kv = createFakeKv();
  await finish(kv);
  let text = '';
  value(
    await commentOnResult(
      kv,
      USER,
      TODAY,
      12,
      'memory',
      undefined,
      async (t) => {
        text = t;
        return {};
      }
    )
  );
  assert.match(text, /^\^\(Pitched #12 /);
});

void test('comment: over 500 characters or not text is refused, nothing posted', async () => {
  const kv = createFakeKv();
  await finish(kv);
  let calls = 0;
  const post = async () => {
    calls++;
    return {};
  };
  const tooLong = 'x'.repeat(COMMENT_MAX_LENGTH + 1);
  const long = await commentOnResult(
    kv,
    USER,
    TODAY,
    12,
    'memory',
    tooLong,
    post
  );
  assert.equal(long.ok, false);
  if (!long.ok) assert.equal(long.status, 400);
  assert.equal(
    (await commentOnResult(kv, USER, TODAY, 12, 'memory', { text: 'x' }, post))
      .ok,
    false
  );
  assert.equal(calls, 0);
  // Exactly 500 is fine.
  value(
    await commentOnResult(
      kv,
      USER,
      TODAY,
      12,
      'memory',
      'x'.repeat(COMMENT_MAX_LENGTH),
      post
    )
  );
  assert.equal(calls, 1);
});

void test('comment: a double tap posts one comment', async () => {
  const kv = createFakeKv();
  await finish(kv);
  let calls = 0;
  const post = async () => {
    calls++;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return {};
  };
  await Promise.all([
    commentOnResult(kv, USER, TODAY, 12, 'memory', 'a', post),
    commentOnResult(kv, USER, TODAY, 12, 'memory', 'b', post),
  ]);
  assert.equal(calls, 1);
});

void test('comment: if Reddit fails, the player can try again', async () => {
  const kv = createFakeKv();
  await finish(kv);
  const failed = await commentOnResult(
    kv,
    USER,
    TODAY,
    12,
    'memory',
    'a',
    async () => {
      throw new Error('reddit down');
    }
  );
  assert.deepEqual(failed, {
    ok: false,
    status: 502,
    message: COMMENT_FAILED_MESSAGE,
  });
  const commented = async () => {
    const state = await memoryState(kv, TODAY, TODAY, USER);
    return state.status === 'done' ? state.result.commented : undefined;
  };
  assert.equal(await commented(), false);
  value(
    await commentOnResult(kv, USER, TODAY, 12, 'memory', 'a', async () => ({}))
  );
  assert.equal(await commented(), true);
});

void test('comment: marking a result commented keeps its original expiry', async () => {
  const kv = createFakeKv();
  await finish(kv);
  const key = keys.result(TODAY, 'memory', USER);
  const before = kv.expiresAt(key);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  value(
    await commentOnResult(kv, USER, TODAY, 12, 'memory', '', async () => ({}))
  );
  const after = kv.expiresAt(key);
  assert.ok(before !== undefined && after !== undefined);
  assert.ok(Math.abs(after - before) < 1000, `${before} -> ${after}`);
});

// ---------- Posting ----------

const postDeps = (kv: FakeKv) => {
  let made = 0;
  const deps: PostDeps = {
    kv,
    subredditName: 'PitchedGame',
    launch: TODAY - 11,
    submitPost: async ({ puzzle }) => {
      made++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return {
        id: `t3_p${puzzle}_${made}`,
        permalink: `/r/PitchedGame/comments/p${puzzle}_${made}/`,
      };
    },
    startScoreThread: async (postId) => `t1_${postId}`,
  };
  return { deps, made: () => made };
};

void test('posting: scheduler, install, upgrade and menu all at once make one post', async () => {
  const kv = createFakeKv();
  const { deps, made } = postDeps(kv);
  const results = await Promise.all([
    ensureDailyPost(deps, TODAY),
    ensureDailyPost(deps, TODAY),
    ensureDailyPost(deps, TODAY),
    ensureDailyPost(deps, TODAY, true),
  ]);
  assert.equal(made(), 1);
  // Later calls (every hour) find it and make nothing.
  for (let i = 0; i < 5; i++) {
    const again = await ensureDailyPost(deps, TODAY);
    assert.equal(again?.created, false);
  }
  assert.equal(made(), 1);
  const created = results.filter((r) => r?.created);
  assert.equal(created.length, 1);
  const again = await ensureDailyPost(deps, TODAY);
  assert.equal(again?.postId, created[0]?.postId);
});

void test('posting: a new day gets its own post', async () => {
  const kv = createFakeKv();
  const { deps, made } = postDeps(kv);
  await ensureDailyPost(deps, TODAY);
  await ensureDailyPost(deps, TODAY + 1);
  assert.equal(made(), 2);
});

void test('posting: a post a moderator deleted is not remade by the hourly job, only by the menu', async () => {
  const kv = createFakeKv();
  const { deps, made } = postDeps(kv);
  const first = await ensureDailyPost(deps, TODAY);
  assert.ok(first);
  await forgetPost(kv, first.postId);
  assert.equal(await todayUrl(kv, 'PitchedGame', TODAY), null);
  assert.equal(await ensureDailyPost(deps, TODAY), undefined);
  assert.equal(made(), 1);
  const forced = await ensureDailyPost(deps, TODAY, true);
  assert.equal(forced?.created, true);
  assert.equal(made(), 2);
  assert.equal(
    await ensureDailyPost(deps, TODAY, true).then((p) => p?.created),
    false
  );
});

void test('posting: a post knows its puzzle from post data or the stored mapping', async () => {
  const kv = createFakeKv();
  const { deps } = postDeps(kv);
  const post = await ensureDailyPost(deps, 7);
  assert.ok(post);
  assert.equal(await puzzleForPost(kv, post.postId, undefined, 99), 7);
  assert.equal(await puzzleForPost(kv, 't3_other', { puzzle: 5 }, 99), 5);
  assert.equal(await puzzleForPost(kv, 't3_other', { puzzle: 'x' }, 99), 99);
  assert.equal(await puzzleForPost(kv, undefined, undefined, 99), 99);
});

// ---------- Pinning ----------

void test('pinning: each new daily takes over the pin from the one before', async () => {
  const kv = createFakeKv();
  const { deps } = postDeps(kv);
  const log: string[] = [];
  let until = 0;
  const pinning: PostDeps = {
    ...deps,
    pins: {
      pin: async (id, end) => {
        until = end.getTime();
        log.push(`pin ${id}`);
      },
      unpin: async (id) => void log.push(`unpin ${id}`),
    },
  };
  const first = await ensureDailyPost(pinning, TODAY);
  // The hourly job runs again: nothing is pinned twice, even if a moderator unpinned it.
  await ensureDailyPost(pinning, TODAY);
  const second = await ensureDailyPost(pinning, TODAY + 1);
  assert.deepEqual(log, [
    `pin ${first?.postId}`,
    `unpin ${first?.postId}`,
    `pin ${second?.postId}`,
  ]);
  // The pin outlives its own day, so there's no gap before the next post.
  assert.equal(until, puzzleDate(TODAY + 3).getTime());
});

void test('pinning: if Reddit refuses the pin or the scores comment, the post still stands', async () => {
  const kv = createFakeKv();
  const { deps, made } = postDeps(kv);
  const refuse = async () => {
    throw new Error('no permission');
  };
  const post = await ensureDailyPost(
    {
      ...deps,
      pins: { pin: refuse, unpin: refuse },
      startScoreThread: refuse,
    },
    TODAY
  );
  assert.ok(post?.created);
  assert.equal(await kv.get(keys.dayPost(TODAY)), post.postId);
  await ensureDailyPost(deps, TODAY);
  assert.equal(made(), 1);
});

// ---------- The pinned scores comment ----------

void test('scores comment: made once per post, even when players share at the same time', async () => {
  const kv = createFakeKv();
  let made = 0;
  const create = async () => {
    made++;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return `t1_${made}`;
  };
  await Promise.allSettled([
    ensureScoreThread(kv, 't3_a', create),
    ensureScoreThread(kv, 't3_a', create),
  ]);
  assert.equal(await ensureScoreThread(kv, 't3_a', create), 't1_1');
  assert.equal(made, 1);
  // Another post gets its own.
  assert.equal(await ensureScoreThread(kv, 't3_b', create), 't1_2');
});

void test('scores comment: ready with the daily post, and forgotten with it', async () => {
  const kv = createFakeKv();
  const { deps } = postDeps(kv);
  const pins = { pin: async () => {}, unpin: async () => {} };
  const post = await ensureDailyPost({ ...deps, pins }, TODAY);
  assert.ok(post);
  assert.equal(
    await kv.get(keys.scoreThread(post.postId)),
    `t1_${post.postId}`
  );
  await forgetPost(kv, post.postId);
  assert.deepEqual(
    kv.keys().filter((k) => k !== keys.dayPost(TODAY)),
    []
  );
});

void test('scores comment: if a moderator deletes it, the next share starts a new one', async () => {
  const kv = createFakeKv();
  let made = 0;
  const thread = () =>
    ensureScoreThread(kv, 't3_x', async () => `t1_scores${++made}`);
  assert.equal(await thread(), 't1_scores1');
  await forgetScoreThread(kv, 't3_x', 't1_someone_else');
  assert.equal(await thread(), 't1_scores1');
  await forgetScoreThread(kv, 't3_x', 't1_scores1');
  assert.equal(await thread(), 't1_scores2');
});

void test('scores comment: only results shared without words go there', async () => {
  for (const [text, scoreOnly] of [
    ['', true],
    ['   \n ', true],
    [undefined, true],
    ['Whew!', false],
  ] as const) {
    const kv = createFakeKv();
    await finish(kv);
    const seen: boolean[] = [];
    value(
      await commentOnResult(
        kv,
        USER,
        TODAY,
        12,
        'memory',
        text,
        async (_, bare) => {
          seen.push(bare);
          return {};
        }
      )
    );
    assert.deepEqual(seen, [scoreOnly], JSON.stringify(text));
  }
});

// ---------- Joining ----------

void test('joining: remembered per subreddit, and wiped with the account', async () => {
  const kv = createFakeKv();
  assert.equal(await hasJoined(kv, USER, 't5_a'), false);
  await saveJoined(kv, USER, 't5_a');
  assert.equal(await hasJoined(kv, USER, 't5_a'), true);
  assert.equal(await hasJoined(kv, USER, 't5_b'), false);
  await forgetUser(kv, USER, TODAY);
  assert.equal(await hasJoined(kv, USER, 't5_a'), false);
});

// ---------- TTLs ----------

void test('TTL: every per-puzzle key expires within 30 days', async () => {
  const kv = createFakeKv();
  const { deps } = postDeps(kv);
  const post = await ensureDailyPost(deps, TODAY);
  assert.ok(post);
  // Two players: one finishes and comments, one stops mid-game.
  await finish(kv);
  value(
    await commentOnResult(kv, USER, TODAY, 12, 'memory', 'hi', async () => ({}))
  );
  const bob: DailyCtx = { ...ctx, userId: 't2_bob' };
  await startPlaying(kv, DEFAULT_SETTINGS, bob);
  value(await pressMemory(kv, bob, 0, 60));
  await forgetPost(kv, 't3_unknown');

  const limit = Date.now() + PUZZLE_DATA_TTL * 1000 + 1000;
  const perPuzzle = kv.keys().filter((k) => k.startsWith('day:'));
  assert.ok(perPuzzle.includes(keys.result(TODAY, 'memory', USER)));
  assert.ok(perPuzzle.includes(keys.dayScores(TODAY, 'memory')));
  assert.ok(perPuzzle.includes(keys.attempt(TODAY, 'memory', 't2_bob')));
  assert.ok(perPuzzle.includes(keys.dayPost(TODAY)));
  for (const key of perPuzzle) {
    const at = kv.expiresAt(key);
    assert.ok(at !== undefined, `${key} never expires`);
    assert.ok(at <= limit, `${key} lives longer than 30 days`);
  }
  // The full 30 days for results and leaderboards.
  for (const key of [
    keys.result(TODAY, 'memory', USER),
    keys.dayScores(TODAY, 'memory'),
  ]) {
    const at = kv.expiresAt(key) ?? 0;
    assert.ok(at > Date.now() + (PUZZLE_DATA_TTL - 60) * 1000, key);
  }
});

// ---------- Deleted users ----------

void test('wipe: forgetting a user removes every trace of them', async () => {
  const kv = createFakeKv();
  const bob: DailyCtx = { ...ctx, userId: 't2_bob' };
  // Alice: yesterday's and today's dailies, a comment flag, a Zen run in progress, a cached name.
  const yesterday: DailyCtx = { ...ctx, puzzle: TODAY - 1, today: TODAY - 1 };
  const m1 = await startPlaying(kv, DEFAULT_SETTINGS, yesterday);
  value(await submitMemory(kv, yesterday, notesOf(m1)));
  await finish(kv);
  await startZen(kv, USER, TODAY, 's', allOff);
  value(await zenPhrase(kv, USER, 0, notesOf(zenMelody('s', 0))));
  await kv.set(keys.name(USER), 'alice');
  // Bob plays too, and must be untouched.
  const m2 = await startPlaying(kv, DEFAULT_SETTINGS, bob);
  value(await submitMemory(kv, bob, notesOf(m2)));

  await forgetUser(kv, USER, TODAY);

  // Only short request locks (60 seconds) may outlive the wipe briefly.
  const soon = Date.now() + 61_000;
  for (const key of kv.keys()) {
    if (!key.includes(USER)) continue;
    const at = kv.expiresAt(key);
    assert.ok(at !== undefined && at <= soon, `${key} still exists`);
  }
  for (const board of [
    keys.lifetime(),
    keys.zenBoard(),
    keys.dayScores(TODAY, 'memory'),
    keys.dayScores(TODAY - 1, 'memory'),
  ]) {
    assert.equal(await kv.zScore(board, USER), undefined, board);
  }
  assert.equal((await getStats(kv, USER, TODAY)).played, 0);
  assert.equal((await getStats(kv, 't2_bob', TODAY)).played, 1);
  assert.ok(
    (await kv.zScore(keys.dayScores(TODAY, 'memory'), 't2_bob')) !== undefined
  );
});

void test('wipe: the hourly account check wipes deleted accounts and keeps the rest', async () => {
  const kv = createFakeKv();
  const carol: DailyCtx = { ...ctx, userId: 't2_carol' };
  const dave: DailyCtx = { ...ctx, userId: 't2_dave' };
  for (const c of [ctx, carol, dave]) {
    const m = await startPlaying(kv, DEFAULT_SETTINGS, c);
    value(await submitMemory(kv, c, notesOf(m)));
  }
  // Everyone was just seen, so nobody is checked yet.
  const asked: string[] = [];
  const accounts: Record<string, AccountCheck> = {
    [USER]: 'gone',
    t2_carol: 'exists',
    t2_dave: 'unknown',
  };
  const lookup = async (id: string): Promise<AccountCheck> => {
    asked.push(id);
    return accounts[id] ?? 'unknown';
  };
  assert.equal(await sweepUsers(kv, lookup, TODAY), 0);
  assert.equal(asked.length, 0);
  // Two days later, all three are due.
  const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
  for (const id of [USER, 't2_carol', 't2_dave'])
    await kv.zAdd(keys.users(), { member: id, score: twoDaysAgo });
  assert.equal(await sweepUsers(kv, lookup, TODAY), 1);
  assert.deepEqual(asked.sort(), [USER, 't2_carol', 't2_dave']);
  assert.equal((await getStats(kv, USER, TODAY)).played, 0);
  assert.equal(await kv.zScore(keys.users(), USER), undefined);
  // A failed lookup never wipes anyone.
  assert.equal((await getStats(kv, 't2_dave', TODAY)).played, 1);
  assert.equal((await getStats(kv, 't2_carol', TODAY)).played, 1);
  // Carol was confirmed, so she isn't checked again for a day; Dave is retried.
  asked.length = 0;
  await sweepUsers(kv, lookup, TODAY);
  assert.deepEqual(asked, ['t2_dave']);
});

void test('wipe: the account check works through a big list in batches', async () => {
  const kv = createFakeKv();
  const old = Date.now() - 2 * 24 * 60 * 60 * 1000;
  for (let i = 0; i < 120; i++)
    await kv.zAdd(keys.users(), { member: `t2_u${i}`, score: old + i });
  let calls = 0;
  const lookup = async (): Promise<AccountCheck> => {
    calls++;
    return 'exists';
  };
  await sweepUsers(kv, lookup, TODAY, 50);
  assert.equal(calls, 50);
  await sweepUsers(kv, lookup, TODAY, 50);
  await sweepUsers(kv, lookup, TODAY, 50);
  assert.equal(calls, 120);
});

void test('wipe: accounts that can’t be checked don’t hold up the others', async () => {
  const kv = createFakeKv();
  const old = Date.now() - 2 * 24 * 60 * 60 * 1000;
  for (let i = 0; i < 60; i++)
    await kv.zAdd(keys.users(), { member: `t2_stuck${i}`, score: old + i });
  await kv.zAdd(keys.users(), { member: USER, score: old + 1000 });
  const lookup = async (id: string): Promise<AccountCheck> =>
    id === USER ? 'gone' : 'unknown';
  assert.equal(await sweepUsers(kv, lookup, TODAY, 50), 0);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(await sweepUsers(kv, lookup, TODAY, 50), 1);
});

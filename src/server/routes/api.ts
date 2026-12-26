import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import { isT2 } from '@devvit/web/shared';
import type {
  ClaimResponse,
  CommentResponse,
  MemoryStateResponse,
  ErrorResponse,
  InitResponse,
  JoinResponse,
  LeaderboardEntry,
  LeaderboardResponse,
  ListenResponse,
  PressResponse,
  RemindersResponse,
  SettingsResponse,
  SubmitResponse,
  TuningResponse,
  TuningSettingsResponse,
  TuningSubmitResponse,
  ZenPhraseResponse,
  ZenStartResponse,
} from '../../shared/api.ts';
import { cleanSettings, DEFAULT_SETTINGS } from '../../shared/game.ts';
import {
  cleanTuningSettings,
  DEFAULT_TUNING_SETTINGS,
} from '../../shared/tuning.ts';
import { displayNumber, puzzleNumber } from '../../shared/daily.ts';
import { GUEST_HEADER, guestUserId } from '../../shared/guest.ts';
import {
  commentAsPlayer,
  getLaunch,
  getPuzzleSecret,
  isOptedIn,
  remindersEnabled,
  setOptedIn,
  stores,
} from '../core/devvit.ts';
import type { Kv } from '../core/kv.ts';
import { storeFor } from '../core/launch.ts';
import {
  claimGuestGames,
  commentOnResult,
  memoryState,
  listenMemory,
  pressMemory,
  readyMemory,
  startMemory,
  startTuning,
  submitMemory,
  submitTuning,
  startZen,
  tuningState,
  zenPhrase,
  type DailyCtx,
  type Outcome,
} from '../core/play.ts';
import { puzzleForPost, todayUrl } from '../core/posts.ts';
import {
  cacheName,
  forgetUser,
  getSettings,
  getStats,
  getTuningSettings,
  hasJoined,
  keys,
  saveJoined,
  saveSettings,
  saveTuningSettings,
  adoptPuzzleSecret,
} from '../core/store.ts';
import { readReminderHour, saveReminderHour } from '../core/reminders.ts';

export const api = new Hono();

// ---------- Helpers ----------

const badRequest = (c: Context, message: string) =>
  c.json<ErrorResponse>({ status: 'error', message }, 400);

const needLogin = (c: Context) =>
  c.json<ErrorResponse>(
    { status: 'error', message: 'Log in to Reddit to play Pitched.' },
    401
  );

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const readBody = async (c: Context): Promise<Record<string, unknown>> => {
  try {
    const body: unknown = await c.req.json();
    return isObject(body) ? body : {};
  } catch {
    return {};
  }
};

/** Sends an Outcome: the value on success, an ErrorResponse otherwise. */
const reply = <T, R>(
  c: Context,
  outcome: Outcome<T>,
  toBody: (value: T) => R
) =>
  outcome.ok
    ? c.json<R>(toBody(outcome.value))
    : c.json<ErrorResponse>(
        { status: 'error', message: outcome.message },
        outcome.status
      );

type Now = {
  /** The puzzle this post belongs to, its number for players, and its data. */
  puzzle: number;
  number: number | null;
  puzzleKv: Kv;
  /** Today's puzzle, and the data that stats, settings and Zen use. */
  today: number;
  kv: Kv;
};

/** Works out which puzzle and which data a request is about. */
const getNow = async (): Promise<Now> => {
  const today = puzzleNumber();
  const [puzzle, launch, secret] = await Promise.all([
    puzzleForPost(redis, context.postId, context.postData, today),
    getLaunch(),
    getPuzzleSecret(),
  ]);
  const puzzleKv = storeFor(stores, puzzle, launch);
  await adoptPuzzleSecret(puzzleKv, secret);
  return {
    puzzle,
    number: displayNumber(puzzle, launch),
    puzzleKv,
    today,
    kv: storeFor(stores, today, launch),
  };
};

/** A logged-out player's ID from their browser (see shared/guest.ts), when not logged in. */
const guestOf = (c: Context): string | undefined =>
  context.userId ? undefined : guestUserId(c.req.header(GUEST_HEADER));

/**
 * Who is playing (logged in, or a guest), the puzzle this post belongs to, and where its data is.
 * Undefined if logged out and the browser sent no guest ID.
 */
const dailyCtx = async (
  c: Context
): Promise<{ kv: Kv; ctx: DailyCtx } | undefined> => {
  const guest = guestOf(c);
  const userId = context.userId ?? guest;
  if (!userId) return undefined;
  const { puzzle, puzzleKv, today } = await getNow();
  return {
    kv: puzzleKv,
    ctx: { userId, puzzle, today, guest: guest !== undefined },
  };
};

/** Whether reminders can be offered to this player, and whether they're on. */
const reminderState = async (
  userId: string | undefined
): Promise<{ available: boolean; on: boolean }> => {
  if (!userId || !(await remindersEnabled()))
    return { available: false, on: false };
  return { available: true, on: await isOptedIn(userId) };
};

// ---------- Init ----------

api.get('/init', async (c) => {
  const userId = context.userId;
  const player = userId ?? guestOf(c);
  const { puzzle, number, puzzleKv, today, kv } = await getNow();
  const [
    settings,
    tuningSettings,
    stats,
    memory,
    tuning,
    link,
    joined,
    reminders,
  ] = await Promise.all([
    userId ? getSettings(kv, userId) : Promise.resolve(DEFAULT_SETTINGS),
    userId
      ? getTuningSettings(kv, userId)
      : Promise.resolve(DEFAULT_TUNING_SETTINGS),
    userId
      ? getStats(kv, userId, today)
      : Promise.resolve({
          points: 0,
          played: 0,
          streak: 0,
          bestStreak: 0,
          zenBest: 0,
        }),
    memoryState(puzzleKv, puzzle, today, player),
    tuningState(puzzleKv, puzzle, today, player),
    puzzle === today
      ? Promise.resolve(null)
      : todayUrl(redis, context.subredditName, today),
    userId ? hasJoined(kv, userId, context.subredditId) : false,
    reminderState(userId),
  ]);
  return c.json<InitResponse>({
    type: 'init',
    puzzle,
    number,
    today,
    todayUrl: link,
    loggedIn: Boolean(userId),
    subreddit: context.subredditName,
    joined,
    reminders,
    settings,
    tuningSettings,
    stats,
    memory,
    tuning,
  });
});

/**
 * Saves the player's preferred Memory and Zen settings for next time.
 * A game already in progress keeps the settings it was started with.
 */
api.post('/settings', async (c) => {
  const userId = context.userId;
  if (!userId) return needLogin(c);
  const settings = cleanSettings((await readBody(c)).settings);
  const { kv } = await getNow();
  await saveSettings(kv, userId, settings);
  return c.json<SettingsResponse>({ settings });
});

// ---------- Memory ----------

/** Locks the player's settings for today and hands over the melody. */
api.post('/memory/start', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c);
  const body = await readBody(c);
  return reply(
    c,
    await startMemory(daily.kv, daily.ctx, body.settings),
    (state): MemoryStateResponse => ({ memory: state })
  );
});

/** Uses up one of the three listens. */
api.post('/memory/listen', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c);
  return reply<{ listens: number }, ListenResponse>(
    c,
    await listenMemory(daily.kv, daily.ctx),
    (v) => v
  );
});

/** Ends listening. From now on, every key press counts. */
api.post('/memory/ready', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c);
  return reply(
    c,
    await readyMemory(daily.kv, daily.ctx),
    (state): MemoryStateResponse => ({ memory: state })
  );
});

/** Saves one key press as it happens, so a wrong key can't be undone by reopening the post. */
api.post('/memory/press', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c);
  const body = await readBody(c);
  return reply<{ saved: number }, PressResponse>(
    c,
    await pressMemory(daily.kv, daily.ctx, body.index, body.midi),
    (v) => v
  );
});

api.post('/memory/submit', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c);
  const body = await readBody(c);
  return reply(
    c,
    await submitMemory(daily.kv, daily.ctx, body.played),
    (v): SubmitResponse => v
  );
});

// ---------- Tuning ----------

/** Saves whether the player prefers hard mode. A game already in progress keeps its own. */
api.post('/tuning/settings', async (c) => {
  const userId = context.userId;
  if (!userId) return needLogin(c);
  const settings = cleanTuningSettings((await readBody(c)).settings);
  const { kv } = await getNow();
  await saveTuningSettings(kv, userId, settings);
  return c.json<TuningSettingsResponse>({ settings });
});

/** Opens the case: locks hard mode, reveals the instrument and starts the clock. */
api.post('/tuning/start', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c);
  const body = await readBody(c);
  return reply(
    c,
    await startTuning(daily.kv, daily.ctx, body.settings),
    (state): TuningResponse => ({ tuning: state })
  );
});

/** Stops the clock and marks each string. */
api.post('/tuning/submit', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c);
  const body = await readBody(c);
  return reply(
    c,
    await submitTuning(daily.kv, daily.ctx, body.cents),
    (v): TuningSubmitResponse => v
  );
});

// ---------- After logging in ----------

/**
 * Moves the games this browser played logged out (on this post's puzzle) to the account
 * that's now logged in. The browser sends its guest ID once, right after logging in.
 */
api.post('/guest/claim', async (c) => {
  const userId = context.userId;
  if (!userId) return needLogin(c);
  const guest = guestUserId((await readBody(c)).guest);
  if (!guest) return badRequest(c, 'No guest games to keep.');
  const { puzzle, puzzleKv, today } = await getNow();
  const moved = await claimGuestGames(
    puzzleKv,
    { userId, puzzle, today },
    guest
  );
  return c.json<ClaimResponse>({ moved });
});

// ---------- Streak reminders ----------

/**
 * Turns the daily streak reminder on or off. `hour` is when to send it, in UTC: the browser
 * works out 6 pm where the player is. Only while the `reminders` app setting is on.
 */
api.post('/reminders', async (c) => {
  const userId = context.userId;
  if (!userId) return needLogin(c);
  if (!(await remindersEnabled()))
    return badRequest(c, 'Reminders aren’t available yet.');
  const body = await readBody(c);
  if (typeof body.on !== 'boolean') return badRequest(c, 'Say on or off.');
  try {
    if (!(await setOptedIn(body.on)))
      throw new Error('Reddit refused the change');
  } catch (error) {
    console.error('Changing reminders failed', error);
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'Reddit didn’t accept that. Try again in a moment.',
      },
      502
    );
  }
  const hour = readReminderHour(body.hour);
  if (body.on && hour !== undefined) {
    const { kv } = await getNow();
    await saveReminderHour(kv, userId, hour);
  }
  return c.json<RemindersResponse>({ on: body.on });
});

// ---------- Comment ----------

/**
 * Posts the player's result as a comment on this post, from their own account (runAs USER).
 * Only called when the player presses "Post comment"; Pitched never comments on its own.
 */
api.post('/comment', async (c) => {
  const userId = context.userId;
  const postId = context.postId;
  if (!userId) return needLogin(c);
  if (!postId)
    return badRequest(c, 'Open a Pitched post to share your result.');
  const body = await readBody(c);
  const { puzzle, number, puzzleKv } = await getNow();
  const outcome = await commentOnResult(
    puzzleKv,
    userId,
    puzzle,
    number,
    body.mode,
    body.text,
    (text, scoreOnly) => commentAsPlayer(postId, text, scoreOnly)
  );
  return reply(c, outcome, (v): CommentResponse => v);
});

// ---------- Joining the subreddit ----------

/**
 * Joins this subreddit from the player's own account.
 * Only called when the player presses "Join"; nothing in the game depends on it.
 */
api.post('/join', async (c) => {
  const userId = context.userId;
  if (!userId) return needLogin(c);
  try {
    await reddit.subscribeToCurrentSubreddit();
  } catch (error) {
    console.error('Joining the subreddit failed', error);
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'Reddit didn’t accept that. Try again in a moment.',
      },
      502
    );
  }
  const { kv } = await getNow();
  await saveJoined(kv, userId, context.subredditId);
  return c.json<JoinResponse>({ joined: true });
});

// ---------- Leaderboards ----------

/** Turns user IDs into usernames. Users Reddit no longer knows are removed from Pitched. */
const usernames = async (
  kv: Kv,
  ids: string[],
  today: number
): Promise<Map<string, string>> => {
  const names = new Map<string, string>();
  if (ids.length === 0) return names;
  const cached = await kv.mGet(ids.map((id) => keys.name(id)));
  await Promise.all(
    ids.map(async (id, i) => {
      const hit = cached[i];
      if (hit) {
        names.set(id, hit);
        return;
      }
      if (!isT2(id)) return;
      try {
        const user = await reddit.getUserById(id);
        if (!user) {
          await forgetUser(stores.live, id, today);
          await forgetUser(stores.preview, id, today);
          return;
        }
        names.set(id, user.username);
        await cacheName(kv, id, user.username);
      } catch (error) {
        // A failed lookup is not proof the account is gone: skip this row, keep the data.
        console.error('Username lookup failed', error);
      }
    })
  );
  return names;
};

api.get('/leaderboard', async (c) => {
  const { puzzle, number, puzzleKv, today, kv } = await getNow();
  const top = (from: Kv, key: string) =>
    from.zRange(key, 0, 9, { by: 'rank', reverse: true });
  const memoryKey = keys.dayScores(puzzle, 'memory');
  const tuningKey = keys.dayScores(puzzle, 'tuning');
  const [memory, tuning, allTime, zen, memoryPlayers, tuningPlayers] =
    await Promise.all([
      top(puzzleKv, memoryKey),
      top(puzzleKv, tuningKey),
      top(kv, keys.lifetime()),
      top(kv, keys.zenBoard()),
      puzzleKv.zCard(memoryKey),
      puzzleKv.zCard(tuningKey),
    ]);
  const names = await usernames(
    kv,
    [
      ...new Set(
        [...memory, ...tuning, ...allTime, ...zen].map((e) => e.member)
      ),
    ],
    today
  );
  const toEntries = (
    rows: { member: string; score: number }[]
  ): LeaderboardEntry[] =>
    rows
      .flatMap((row) => {
        const username = names.get(row.member);
        return username
          ? [
              {
                username,
                score: row.score,
                me: row.member === context.userId,
                rank: 0,
              },
            ]
          : [];
      })
      .map((entry, i) => ({ ...entry, rank: i + 1 }));
  return c.json<LeaderboardResponse>({
    puzzle,
    number,
    players: { memory: memoryPlayers, tuning: tuningPlayers },
    memory: toEntries(memory),
    tuning: toEntries(tuning),
    allTime: toEntries(allTime),
    zen: toEntries(zen),
  });
});

// ---------- Zen ----------

api.post('/zen/start', async (c) => {
  const userId = context.userId;
  if (!userId) return needLogin(c);
  const body = await readBody(c);
  const { kv, today } = await getNow();
  return c.json<ZenStartResponse>(
    await startZen(kv, userId, today, randomUUID(), body.settings)
  );
});

api.post('/zen/phrase', async (c) => {
  const userId = context.userId;
  if (!userId) return needLogin(c);
  const body = await readBody(c);
  const { kv } = await getNow();
  return reply(
    c,
    await zenPhrase(kv, userId, body.index, body.played),
    (v): ZenPhraseResponse => v
  );
});

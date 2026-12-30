import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import { isT2 } from '@devvit/web/shared';
import type {
  Board,
  CommentResponse,
  DeleteDataResponse,
  MemoryStateResponse,
  Mode,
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
import {
  displayNumber,
  msUntilNextPuzzle,
  puzzleNumber,
} from '../../shared/daily.ts';
import { GUEST_HEADER } from '../../shared/guest.ts';
import { readReminderHour } from '../../shared/reminders.ts';
import {
  commentAsPlayer,
  getLaunch,
  getPuzzleSecret,
  isOptedIn,
  remindersEnabled,
  setOptedIn,
  stores,
} from '../core/devvit.ts';
import { deletePlayer } from '../core/deleteData.ts';
import type { Kv } from '../core/kv.ts';
import { adoptGuestGames, guestIds } from '../core/guests.ts';
import { storeFor } from '../core/launch.ts';
import { readBoard, type BoardRow } from '../core/leaderboard.ts';
import {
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
import {
  hasReminder,
  removeReminder,
  saveReminder,
} from '../core/reminders.ts';

export const api = new Hono();

// ---------- Helpers ----------

const badRequest = (c: Context, message: string) =>
  c.json<ErrorResponse>({ status: 'error', message }, 400);

const needLogin = (c: Context, toDo: string) =>
  c.json<ErrorResponse>(
    { status: 'error', message: `Log in to Reddit to ${toDo}.` },
    401
  );

const redditRefused = (c: Context) =>
  c.json<ErrorResponse>(
    {
      status: 'error',
      message: 'Reddit didn’t go for that. Try again in a moment.',
    },
    502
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

/** Works out which puzzle and which data a request is about. The store may not have `secret` yet. */
const findNow = async (): Promise<Now & { secret: string | undefined }> => {
  const today = puzzleNumber();
  const [puzzle, launch, secret] = await Promise.all([
    puzzleForPost(redis, context.postId, context.postData, today),
    getLaunch(),
    getPuzzleSecret(),
  ]);
  return {
    puzzle,
    number: displayNumber(puzzle, launch),
    puzzleKv: storeFor(stores, puzzle, launch),
    today,
    kv: storeFor(stores, today, launch),
    secret,
  };
};

/** `findNow`, once the store makes its puzzles from the app's secret. */
const getNow = async (): Promise<Now> => {
  const { secret, ...now } = await findNow();
  await adoptPuzzleSecret(now.puzzleKv, secret);
  return now;
};

/** The IDs this visitor may have played under while logged out (see core/guests.ts). */
const guestsOf = (c: Context): string[] =>
  guestIds(context.loid, c.req.header(GUEST_HEADER));

type Player = {
  userId: string;
  /** Logged out: they can play, but nothing counts. */
  guest: boolean;
};

/** Who is playing. Undefined if they're logged out and nothing tells us which visitor this is. */
const playerOf = (c: Context): Player | undefined => {
  if (context.userId) return { userId: context.userId, guest: false };
  const [userId] = guestsOf(c);
  return userId ? { userId, guest: true } : undefined;
};

/** The player, the puzzle this post belongs to, and where its data is. */
const dailyCtx = async (
  c: Context
): Promise<{ kv: Kv; ctx: DailyCtx } | undefined> => {
  const player = playerOf(c);
  if (!player) return undefined;
  const { puzzle, puzzleKv, today } = await getNow();
  return { kv: puzzleKv, ctx: { ...player, puzzle, today } };
};

/** Whether reminders can be offered to this player, and whether they're on in this subreddit. */
const reminderState = async (
  kv: Kv,
  userId: string | undefined
): Promise<{ available: boolean; on: boolean }> => {
  if (!userId || !(await remindersEnabled()))
    return { available: false, on: false };
  const on = (await hasReminder(kv, userId)) && (await isOptedIn(userId));
  return { available: true, on };
};

// ---------- Init ----------

/**
 * If they've just logged in, brings along what they did on this puzzle before that. Never throws:
 * the game should still open, and it's tried again on their next visit.
 */
const bringGuestGames = async (
  c: Context,
  { puzzle, puzzleKv, today }: Now
): Promise<number> => {
  const userId = context.userId;
  if (!userId) return 0;
  try {
    return await adoptGuestGames(
      puzzleKv,
      { userId, puzzle, today },
      guestsOf(c)
    );
  } catch (error) {
    console.error('Keeping logged-out games failed', error);
    return 0;
  }
};

/** Everything the page needs to open. Players wait on this, so it asks Redis in few steps. */
api.get('/init', async (c) => {
  const userId = context.userId;
  const player = playerOf(c)?.userId;
  const { secret, ...now } = await findNow();
  const { puzzle, number, puzzleKv, today, kv } = now;
  // These don't depend on each other. Both finish before anything below, or before giving up.
  const bringing = bringGuestGames(c, now);
  try {
    await adoptPuzzleSecret(puzzleKv, secret);
  } finally {
    await bringing;
  }
  const kept = await bringing;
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
    reminderState(kv, userId),
  ]);
  return c.json<InitResponse>({
    type: 'init',
    puzzle,
    number,
    today,
    todayUrl: link,
    nextInMs: msUntilNextPuzzle(),
    loggedIn: Boolean(userId),
    needsGuestId: !player,
    kept,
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
  if (!userId) return needLogin(c, 'save your settings');
  const settings = cleanSettings((await readBody(c)).settings);
  const { kv } = await getNow();
  await saveSettings(kv, userId, settings);
  return c.json<SettingsResponse>({ settings });
});

// ---------- Memory ----------

/** Locks the player's settings for today and hands over the melody. */
api.post('/memory/start', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c, 'play');
  const body = await readBody(c);
  return reply(
    c,
    await startMemory(daily.kv, daily.ctx, body.settings),
    (state): MemoryStateResponse => ({ memory: state })
  );
});

/** Uses up one of the three listens. A listen sent twice (same ID) uses up one. */
api.post('/memory/listen', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c, 'play');
  const body = await readBody(c);
  return reply<{ listens: number }, ListenResponse>(
    c,
    await listenMemory(daily.kv, daily.ctx, body.id),
    (v) => v
  );
});

/** Ends listening. From now on, every key press counts. */
api.post('/memory/ready', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c, 'play');
  return reply(
    c,
    await readyMemory(daily.kv, daily.ctx),
    (state): MemoryStateResponse => ({ memory: state })
  );
});

/** Saves one key press as it happens, so a wrong key can't be undone by reopening the post. */
api.post('/memory/press', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c, 'play');
  const body = await readBody(c);
  return reply<{ saved: number }, PressResponse>(
    c,
    await pressMemory(daily.kv, daily.ctx, body.index, body.midi),
    (v) => v
  );
});

api.post('/memory/submit', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c, 'play');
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
  if (!userId) return needLogin(c, 'save your settings');
  const settings = cleanTuningSettings((await readBody(c)).settings);
  const { kv } = await getNow();
  await saveTuningSettings(kv, userId, settings);
  return c.json<TuningSettingsResponse>({ settings });
});

/** Opens the case: locks hard mode, reveals the instrument and starts the clock. */
api.post('/tuning/start', async (c) => {
  const daily = await dailyCtx(c);
  if (!daily) return needLogin(c, 'play');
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
  if (!daily) return needLogin(c, 'play');
  const body = await readBody(c);
  return reply(
    c,
    await submitTuning(daily.kv, daily.ctx, body.cents),
    (v): TuningSubmitResponse => v
  );
});

// ---------- Reminders ----------

/**
 * Turns the player's daily reminder in this subreddit on or off. `hour` is when to send it, in UTC
 * (see shared/reminders.ts). Only while the `reminders` app setting is on.
 */
api.post('/reminders', async (c) => {
  const userId = context.userId;
  if (!userId) return needLogin(c, 'get reminders');
  if (!(await remindersEnabled()))
    return badRequest(c, 'Reminders aren’t ready yet.');
  const { on, hour: hourInput } = await readBody(c);
  const hour = readReminderHour(hourInput);
  if (typeof on !== 'boolean' || (on && hour === undefined))
    return badRequest(c, 'That didn’t work. Try again.');
  const { kv } = await getNow();
  // Off takes effect here first, so it sticks even if Reddit's side fails.
  if (!on) await removeReminder(kv, userId);
  try {
    if (!(await setOptedIn(on))) return redditRefused(c);
  } catch (error) {
    console.error('Changing reminders failed', error);
    return redditRefused(c);
  }
  if (on && hour !== undefined) await saveReminder(kv, userId, hour);
  return c.json<RemindersResponse>({ on });
});

// ---------- Comment ----------

/**
 * Posts the player's result as a comment on this post, from their own account (runAs USER).
 * Only called when the player presses "Post my score" or "Post comment"; Pitched never comments on
 * its own.
 */
api.post('/comment', async (c) => {
  const userId = context.userId;
  const postId = context.postId;
  if (!userId) return needLogin(c, 'share your score');
  if (!postId) return badRequest(c, 'Open a Pitched post to share your score.');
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
  if (!userId) return needLogin(c, 'join');
  try {
    await reddit.subscribeToCurrentSubreddit();
  } catch (error) {
    console.error('Joining the subreddit failed', error);
    return redditRefused(c);
  }
  const { kv } = await getNow();
  await saveJoined(kv, userId, context.subredditId);
  return c.json<JoinResponse>({ joined: true });
});

// ---------- Deleting your data ----------

/**
 * Deletes everything Pitched holds about this player in this subreddit, from before launch too.
 * Only called from the "Delete my data" page. Safe to send again, so it is if anything fails.
 */
api.post('/delete-my-data', async (c) => {
  const userId = context.userId;
  if (!userId) return needLogin(c, 'delete your data');
  const player = { userId, today: puzzleNumber(), guests: guestsOf(c) };
  const both = [stores.live, stores.preview];

  // Reddit keeps its own record that they want reminders. If that fails, theirs here still goes.
  const reminded = await Promise.all(both.map((kv) => hasReminder(kv, userId)));
  if (reminded.includes(true)) {
    try {
      await setOptedIn(false);
    } catch (error) {
      console.error('Turning reminders off failed', error);
    }
  }

  // Both get to finish, even if one fails: stopping halfway would leave its locks shut.
  const results = await Promise.allSettled(
    both.map((kv) => deletePlayer(kv, player))
  );
  for (const result of results)
    if (result.status === 'rejected') throw result.reason;
  if (results.some((r) => r.status === 'fulfilled' && !r.value))
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'Still saving your last move. Try again in a moment.',
      },
      409
    );
  return c.json<DeleteDataResponse>({ deleted: true });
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
  const me = context.userId;
  const daily = (mode: Mode) =>
    readBoard(puzzleKv, keys.dayScores(puzzle, mode), true, me);
  const [memory, tuning, allTime, zen] = await Promise.all([
    daily('memory'),
    daily('tuning'),
    readBoard(kv, keys.lifetime(), false, me),
    readBoard(kv, keys.zenBoard(), false, me),
  ]);
  const boards = { memory, tuning, allTime, zen };
  const names = await usernames(
    kv,
    [
      ...new Set(
        Object.values(boards).flatMap((b) => b.rows.map((r) => r.userId))
      ),
    ],
    today
  );
  const entries = (rows: BoardRow[]): LeaderboardEntry[] =>
    rows.flatMap(({ userId, ...row }) => {
      const username = names.get(userId);
      return username ? [{ ...row, username, me: userId === me }] : [];
    });
  const shown: Record<Board, LeaderboardEntry[]> = {
    memory: entries(memory.rows),
    tuning: entries(tuning.rows),
    allTime: entries(allTime.rows),
    zen: entries(zen.rows),
  };
  return c.json<LeaderboardResponse>({
    puzzle,
    number,
    players: { memory: memory.players, tuning: tuning.players },
    boards: shown,
  });
});

// ---------- Zen ----------

api.post('/zen/start', async (c) => {
  const player = playerOf(c);
  if (!player) return needLogin(c, 'play Zen');
  const body = await readBody(c);
  const { kv, today } = await getNow();
  return c.json<ZenStartResponse>(
    await startZen(kv, player.userId, today, randomUUID(), body.settings)
  );
});

api.post('/zen/phrase', async (c) => {
  const player = playerOf(c);
  if (!player) return needLogin(c, 'play Zen');
  const body = await readBody(c);
  const { kv } = await getNow();
  return reply(
    c,
    await zenPhrase(kv, player.userId, body.index, body.played, player.guest),
    (v): ZenPhraseResponse => v
  );
});

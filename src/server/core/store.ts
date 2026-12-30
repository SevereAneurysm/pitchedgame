// Everything Pitched keeps in Redis, in one place.
//
// Each subreddit has its own Redis, so its players, attempts, results and leaderboards are its own.
// The puzzles are the same everywhere (see `adoptPuzzleSecret`), and so is their number (see launch.ts,
// which also keeps data from before launch apart).
//
// What is stored:
// - per user (by Reddit user ID): lifetime points, games played, streaks, best Zen score, settings for
//   each game, whether they joined the subreddit with Pitched's Join button, and the last day they
//   were sent a reminder
// - who asked for a reminder here, and at what hour (see reminders.ts)
// - per puzzle and game: each player's attempt and result, and that day's leaderboard (deleted after
//   30 days)
// - leaderboards of user IDs (usernames are looked up live from Reddit and cached for a day)
// - a Zen run in progress (deleted after a day)
// - what logged-out players do, under an ID that isn't their name (2 days at most; see guests.ts)
// When Reddit says a user no longer exists, all of their data is removed (see forgetUser). Players can
// also delete it themselves (see deleteData.ts). Anything new that's stored about a player has to be
// added to forgetUser.

import { randomUUID } from 'node:crypto';
import type { Kv } from './kv.ts';
import { withLock } from './lock.ts';
import type { Mode, Standing, UserStats } from '../../shared/api.ts';
import { rankScore } from '../../shared/ranking.ts';
import {
  currentStreak,
  nextStreak,
  type StreakState,
} from '../../shared/streak.ts';
import {
  cleanSettings,
  DEFAULT_SETTINGS,
  type Settings,
} from '../../shared/game.ts';
import {
  cleanTuningSettings,
  type TuningSettings,
} from '../../shared/tuning.ts';

const DAY_SECONDS = 24 * 60 * 60;
export const PUZZLE_DATA_TTL = 30 * DAY_SECONDS;

// Per-puzzle keys all start with `day:` and every one of them expires (see the TTL test).
export const keys = {
  salt: () => 'salt',
  user: (userId: string) => `user:${userId}`,
  attempt: (puzzle: number, mode: Mode, userId: string) =>
    `day:${puzzle}:${mode}:attempt:${userId}`,
  result: (puzzle: number, mode: Mode, userId: string) =>
    `day:${puzzle}:${mode}:result:${userId}`,
  /** The player had started this game when they deleted their data, so they can't start it again. */
  closed: (puzzle: number, mode: Mode, userId: string) =>
    `day:${puzzle}:${mode}:closed:${userId}`,
  dayScores: (puzzle: number, mode: Mode) => `day:${puzzle}:${mode}:scores`,
  dayPost: (puzzle: number) => `day:${puzzle}:post`,
  dayPostLock: (puzzle: number) => `day:${puzzle}:post-lock`,
  postPuzzle: (postId: string) => `post:${postId}`,
  postUrl: (postId: string) => `post:${postId}:url`,
  /** The pinned comment on a post that score-only comments reply to. */
  scoreThread: (postId: string) => `post:${postId}:scores`,
  /** The daily post Pitched pinned last. */
  pinned: () => 'pinned',
  lifetime: () => 'lb:lifetime',
  zenBoard: () => 'lb:zen',
  zenRun: (userId: string) => `zen:${userId}`,
  name: (userId: string) => `name:${userId}`,
  /** Who asked for a daily reminder in this subreddit; score = the hour to send it (UTC). */
  reminders: () => 'reminders',
  /** Every user Pitched holds data for; score = when we last knew the account existed (ms). */
  users: () => 'users',
};

export const MODES: readonly Mode[] = ['memory', 'tuning'];

export const expiresIn = (seconds: number): Date =>
  new Date(Date.now() + seconds * 1000);

/**
 * Makes this store use the app-wide puzzle secret. Every subreddit gets the same one, so they all
 * get the same puzzles. Without a secret, the store keeps what it has (see `getSalt`).
 */
export const adoptPuzzleSecret = async (
  kv: Kv,
  secret: string | undefined
): Promise<void> => {
  if (secret && (await kv.get(keys.salt())) !== secret)
    await kv.set(keys.salt(), secret);
};

/**
 * What puzzles are made from, so they can't be worked out from the public code:
 * the app-wide puzzle secret, or a random one made for this subreddit if that isn't set.
 */
export const getSalt = async (kv: Kv): Promise<string> => {
  const existing = await kv.get(keys.salt());
  if (existing) return existing;
  await kv.set(keys.salt(), randomUUID(), { nx: true });
  return (await kv.get(keys.salt())) ?? 'pitched';
};

// ---------- Users ----------

/** Notes that Pitched holds data for this user, so the account check can find them later. */
const noteUser = async (kv: Kv, userId: string): Promise<void> => {
  await kv.zAdd(keys.users(), { member: userId, score: Date.now() });
};

export const toInt = (value: string | undefined): number => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : 0;
};

/** The streak on a user record. */
export const readStreak = (data: Record<string, string>): StreakState => ({
  lastDay: toInt(data.lastDay),
  streak: toInt(data.streak),
  bestStreak: toInt(data.bestStreak),
});

export const getStats = async (
  kv: Kv,
  userId: string,
  today: number
): Promise<UserStats> => {
  const data = await kv.hGetAll(keys.user(userId));
  return {
    points: toInt(data.points),
    played: toInt(data.played),
    streak: currentStreak(readStreak(data), today),
    bestStreak: toInt(data.bestStreak),
    zenBest: toInt(data.zenBest),
  };
};

/** Settings for Memory and Zen. */
export const getSettings = async (
  kv: Kv,
  userId: string
): Promise<Settings> => {
  const raw = await kv.hGet(keys.user(userId), 'settings');
  if (!raw) return DEFAULT_SETTINGS;
  try {
    return cleanSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_SETTINGS;
  }
};

export const getTuningSettings = async (
  kv: Kv,
  userId: string
): Promise<TuningSettings> =>
  cleanTuningSettings({
    hard: (await kv.hGet(keys.user(userId), 'tuningHard')) === '1',
  });

export const saveTuningSettings = async (
  kv: Kv,
  userId: string,
  settings: TuningSettings
): Promise<void> => {
  await kv.hSet(keys.user(userId), { tuningHard: settings.hard ? '1' : '0' });
  await noteUser(kv, userId);
};

export const saveSettings = async (
  kv: Kv,
  userId: string,
  settings: Settings
): Promise<void> => {
  await kv.hSet(keys.user(userId), { settings: JSON.stringify(settings) });
  await noteUser(kv, userId);
};

const joinedField = (subredditId: string) => `joined:${subredditId}`;

/** Remembers that the player joined this subreddit from Pitched, so it stops offering. */
export const saveJoined = async (
  kv: Kv,
  userId: string,
  subredditId: string
): Promise<void> => {
  await kv.hSet(keys.user(userId), { [joinedField(subredditId)]: '1' });
  await noteUser(kv, userId);
};

export const hasJoined = async (
  kv: Kv,
  userId: string,
  subredditId: string
): Promise<boolean> =>
  (await kv.hGet(keys.user(userId), joinedField(subredditId))) !== undefined;

/**
 * Counts a finished daily game: lifetime points, streak and leaderboards.
 * Each game counts once, however often this is called, so a request that failed halfway can
 * simply be sent again. (`counted` on the user record lists the games already counted.)
 */
export const recordGame = async (
  kv: Kv,
  userId: string,
  mode: Mode,
  puzzle: number,
  points: number,
  /** How long it took. The faster player wins a tie. */
  seconds?: number
): Promise<void> => {
  const userKey = keys.user(userId);
  // Both games can finish at once (two tabs), and they share this record.
  const total = await withLock(kv, `${userKey}:lock`, async () => {
    await noteUser(kv, userId);
    const data = await kv.hGetAll(userKey);
    const counted = (data.counted ?? '').split(',');
    const game = `${mode}:${puzzle}`;
    if (counted.includes(game)) return toInt(data.points);
    const sum = toInt(data.points) + points;
    const next = nextStreak(readStreak(data), puzzle);
    // One write, so it all counts or none of it does.
    await kv.hSet(userKey, {
      points: String(sum),
      played: String(toInt(data.played) + 1),
      lastDay: String(next.lastDay),
      streak: String(next.streak),
      bestStreak: String(next.bestStreak),
      // Only today's and yesterday's games can still finish.
      counted: [
        game,
        ...counted.filter((g) => Number(g.split(':')[1]) >= puzzle - 1),
      ].join(','),
    });
    return sum;
  });
  if (total === undefined) throw new Error('This player is busy elsewhere');
  await kv.zAdd(keys.lifetime(), { member: userId, score: total });
  const dayKey = keys.dayScores(puzzle, mode);
  await kv.zAdd(dayKey, { member: userId, score: rankScore(points, seconds) });
  await kv.expire(dayKey, PUZZLE_DATA_TTL);
};

/** A player's place on a daily leaderboard, or null if they aren't on it (logged out). */
export const standingFor = async (
  kv: Kv,
  puzzle: number,
  mode: Mode,
  userId: string
): Promise<Standing | null> => {
  const key = keys.dayScores(puzzle, mode);
  const [below, players] = await Promise.all([
    kv.zRank(key, userId),
    kv.zCard(key),
  ]);
  return below === undefined
    ? null
    : { rank: Math.max(1, players - below), players };
};

/** Saves a Zen score if it beats the player's best. Returns the best. */
export const recordZen = async (
  kv: Kv,
  userId: string,
  score: number
): Promise<{ best: number; newBest: boolean }> => {
  const best = toInt(await kv.hGet(keys.user(userId), 'zenBest'));
  if (score <= best) return { best, newBest: false };
  await kv.hSet(keys.user(userId), { zenBest: String(score) });
  await noteUser(kv, userId);
  await kv.zAdd(keys.zenBoard(), { member: userId, score });
  return { best: score, newBest: true };
};

// ---------- JSON helpers ----------

export const parseJson = <T>(
  raw: string | null | undefined,
  check: (value: unknown) => value is T
): T | undefined => {
  if (!raw) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    return check(value) ? value : undefined;
  } catch {
    return undefined;
  }
};

export const readJson = async <T>(
  kv: Kv,
  key: string,
  check: (value: unknown) => value is T
): Promise<T | undefined> => parseJson(await kv.get(key), check);

export const writeJson = async (
  kv: Kv,
  key: string,
  value: unknown,
  ttlSeconds: number
): Promise<void> => {
  await kv.set(key, JSON.stringify(value), {
    expiration: expiresIn(ttlSeconds),
  });
};

/**
 * When a key expires, in milliseconds since 1970, or undefined if it never does.
 *
 * Devvit documents `expireTime` as a Unix timestamp in seconds (like Redis EXPIRETIME),
 * but on Reddit it returns the seconds remaining (like Redis TTL). Reading a TTL as a
 * timestamp gives a date in 1970, and Devvit turns a past expiry into 1 second, so the
 * key vanished right after it was rewritten. Both answers are handled here: a live key
 * can't have a timestamp in the past, so a small number must be seconds remaining.
 */
export const keyExpiresAt = async (
  kv: Kv,
  key: string,
  now: number = Date.now()
): Promise<number | undefined> => {
  const raw = await kv.expireTime(key);
  if (!Number.isFinite(raw) || raw <= 0) return undefined;
  if (raw * 1000 > now) return raw * 1000; // a Unix timestamp
  if (raw <= 366 * DAY_SECONDS) return now + raw * 1000; // seconds remaining
  return undefined;
};

/**
 * Rewrites a JSON value without pushing back its expiry
 * (e.g. marking a result as commented keeps its original 30 days).
 */
export const rewriteJson = async (
  kv: Kv,
  key: string,
  value: unknown,
  fallbackTtlSeconds: number
): Promise<void> => {
  const expiresAt = await keyExpiresAt(kv, key);
  await kv.set(key, JSON.stringify(value), {
    expiration:
      expiresAt !== undefined
        ? new Date(expiresAt)
        : expiresIn(fallbackTtlSeconds),
  });
};

// ---------- Deleting a player ----------

/** A game finished just after midnight is kept 30 days from then, so look one day further back. */
const PUZZLE_DATA_DAYS = PUZZLE_DATA_TTL / DAY_SECONDS + 1;

/**
 * Removes every trace of a user. `keepClosed` leaves the notes that stop them from starting today's
 * games again, for a player who deletes their data but not their account (see deleteData.ts).
 * Few steps, because that player is waiting. Safe to call again if it fails halfway.
 */
export const forgetUser = async (
  kv: Kv,
  userId: string,
  today: number,
  { keepClosed = false } = {}
): Promise<void> => {
  // Per-puzzle data expires by itself anyway; remove it now.
  const games = Array.from(
    { length: PUZZLE_DATA_DAYS + 1 },
    (_, daysAgo) => today - daysAgo
  ).flatMap((puzzle) => MODES.map((mode) => ({ puzzle, mode })));
  await kv.del(
    keys.user(userId),
    keys.zenRun(userId),
    keys.name(userId),
    ...games.flatMap(({ puzzle, mode }) => [
      keys.attempt(puzzle, mode, userId),
      keys.result(puzzle, mode, userId),
      ...(keepClosed ? [] : [keys.closed(puzzle, mode, userId)]),
    ])
  );
  await Promise.all(
    [
      keys.lifetime(),
      keys.zenBoard(),
      keys.reminders(),
      ...games.map(({ puzzle, mode }) => keys.dayScores(puzzle, mode)),
    ].map((board) => kv.zRem(board, [userId]))
  );
  // Last, so the account check still finds them if anything above failed.
  await kv.zRem(keys.users(), [userId]);
};

/** What Reddit says about an account: it exists, it's gone, or the lookup failed. */
export type AccountCheck = 'exists' | 'gone' | 'unknown';

/**
 * Checks the accounts we haven't checked for longest (at most `batch`, and only ones
 * not seen for a day) and wipes any that Reddit no longer knows.
 * Runs from the scheduler. Returns how many users were wiped.
 */
export const sweepUsers = async (
  kv: Kv,
  lookup: (userId: string) => Promise<AccountCheck>,
  today: number,
  batch = 50
): Promise<number> => {
  const oldest = await kv.zRange(keys.users(), 0, batch - 1, { by: 'rank' });
  const dayAgo = Date.now() - DAY_SECONDS * 1000;
  let wiped = 0;
  for (const { member: userId, score } of oldest) {
    if (score > dayAgo) break;
    const check = await lookup(userId);
    if (check === 'gone') {
      await forgetUser(kv, userId, today);
      wiped++;
    } else if ((await kv.zScore(keys.users(), userId)) === undefined) {
      // They deleted their data during the lookup. Don't put them back on the list.
    } else if (check === 'exists') {
      await noteUser(kv, userId);
    } else {
      // The lookup failed. Still due, but behind the others, so accounts that keep failing
      // can't hold up the rest.
      await kv.zAdd(keys.users(), { member: userId, score: dayAgo });
    }
  }
  return wiped;
};

export const cacheName = async (
  kv: Kv,
  userId: string,
  username: string
): Promise<void> => {
  await kv.set(keys.name(userId), username, {
    expiration: expiresIn(DAY_SECONDS),
  });
};

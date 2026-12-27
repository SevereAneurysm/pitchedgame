// Daily posts: one post per puzzle in each subreddit, made by the app account.
// Everything here uses the subreddit's own Redis, because each subreddit has its own posts.

import {
  displayNumber,
  puzzleDate,
  puzzleDateLabel,
  puzzleName,
  puzzleNumber,
  type Launch,
} from '../../shared/daily.ts';
import type { Kv } from './kv.ts';
import { tryLock, withLock } from './lock.ts';
import { keys, PUZZLE_DATA_TTL } from './store.ts';

/** Marks a day whose post a moderator deleted, so the scheduler doesn't recreate it. */
const DELETED = 'deleted';

export type DailyPost = { postId: string; url: string; created: boolean };

export type PostDeps = {
  /** This subreddit's own Redis. */
  kv: Kv;
  subredditName: string;
  launch: Launch;
  /** Makes the Reddit post. Only called when there is no post for the day yet. */
  submitPost: (post: {
    puzzle: number;
    title: string;
    text: string;
  }) => Promise<{ id: string; permalink: string }>;
  /** Pins and unpins posts. Left out when the subreddit has turned pinning off. */
  pins?: {
    pin: (postId: string, until: Date) => Promise<void>;
    unpin: (postId: string) => Promise<void>;
  };
  /** Makes the pinned comment that score-only comments reply to. Returns its ID. */
  startScoreThread: (postId: string) => Promise<string>;
};

/** Runs something that's nice to have. If it fails, that's logged and the daily post stays up. */
const extra = async (what: string, task: () => Promise<unknown>) => {
  try {
    await task();
  } catch (error) {
    console.error(`${what} failed`, error);
  }
};

const expiresIn = (seconds: number): Date =>
  new Date(Date.now() + seconds * 1000);

const urlFor = async (
  kv: Kv,
  subredditName: string,
  postId: string
): Promise<string> =>
  (await kv.get(keys.postUrl(postId))) ??
  `https://www.reddit.com/r/${subredditName}/comments/${postId.replace(/^t3_/, '')}/`;

/**
 * Makes sure the puzzle has a post. Safe to call any number of times, from any number
 * of places at once (scheduler, install/upgrade triggers, moderator menu).
 * With `force`, a post is made even if a moderator deleted the earlier one.
 */
export const ensureDailyPost = async (
  deps: PostDeps,
  puzzle: number = puzzleNumber(),
  force = false
): Promise<DailyPost | undefined> => {
  const { kv, subredditName } = deps;
  const existingPost = async (): Promise<DailyPost | 'deleted' | undefined> => {
    const id = await kv.get(keys.dayPost(puzzle));
    if (!id) return undefined;
    if (id === DELETED) return 'deleted';
    return {
      postId: id,
      url: await urlFor(kv, subredditName, id),
      created: false,
    };
  };

  const before = await existingPost();
  if (before === 'deleted' && !force) return undefined;
  if (before && before !== 'deleted') return before;

  // Only one caller gets to make the post.
  const release = await tryLock(kv, keys.dayPostLock(puzzle));
  if (!release) return undefined;

  try {
    // Another caller may have made the post between our first check and our claim.
    const after = await existingPost();
    if (after === 'deleted' && !force) return undefined;
    if (after && after !== 'deleted') return after;

    const name = puzzleName(displayNumber(puzzle, deps.launch));
    const post = await deps.submitPost({
      puzzle,
      title: `${name}: ${puzzleDateLabel(puzzle)}`,
      text: `${name}: play back a short melody from memory, then tune a mystery instrument by ear. To play, open this post in the Reddit app or on new Reddit.`,
    });
    const url = `https://www.reddit.com${post.permalink}`;
    const expiration = expiresIn(PUZZLE_DATA_TTL);
    await kv.set(keys.dayPost(puzzle), post.id, { expiration });
    await kv.set(keys.postUrl(post.id), url, { expiration });
    // Kept without expiry: old posts must keep showing their own puzzle.
    await kv.set(keys.postPuzzle(post.id), String(puzzle));
    await extra('Starting the scores comment', () =>
      ensureScoreThread(kv, post.id, deps.startScoreThread)
    );
    await pinDaily(deps, post.id, puzzle);
    return { postId: post.id, url, created: true };
  } finally {
    await release();
  }
};

/** Pins today's post in place of the last one Pitched pinned. Other pinned posts are left alone. */
const pinDaily = async (
  { kv, pins }: PostDeps,
  postId: string,
  puzzle: number
): Promise<void> => {
  if (!pins) return;
  const previous = await kv.get(keys.pinned());
  if (previous)
    await extra('Unpinning the last daily post', () => pins.unpin(previous));
  await extra('Pinning the daily post', async () => {
    // Tomorrow's post takes over. If it never comes, the pin ends by itself a day later.
    await pins.pin(postId, puzzleDate(puzzle + 2));
    await kv.set(keys.pinned(), postId);
  });
};

/**
 * The pinned comment on a post that score-only comments reply to, made if it's missing.
 * Reddit rejects games that post bare scores as top-level comments.
 */
export const ensureScoreThread = async (
  kv: Kv,
  postId: string,
  create: PostDeps['startScoreThread']
): Promise<string> => {
  const key = keys.scoreThread(postId);
  const existing = await kv.get(key);
  if (existing) return existing;

  // Two players sharing at once must not make two pinned comments.
  const id = await withLock(kv, `${key}:lock`, async () => {
    const madeMeanwhile = await kv.get(key);
    if (madeMeanwhile) return madeMeanwhile;
    const commentId = await create(postId);
    await kv.set(key, commentId, { expiration: expiresIn(PUZZLE_DATA_TTL) });
    return commentId;
  });
  if (!id) throw new Error('The scores comment is still being made');
  return id;
};

/** Called when a comment is deleted. If it was the pinned scores one, the next share makes a new one. */
export const forgetScoreThread = async (
  kv: Kv,
  postId: string,
  commentId: string
): Promise<void> => {
  const key = keys.scoreThread(postId);
  if ((await kv.get(key)) === commentId) await kv.del(key);
};

/** The puzzle a post belongs to. Posts Pitched didn't make (old test posts) show today's puzzle. */
export const puzzleForPost = async (
  kv: Kv,
  postId: string | undefined,
  postData: unknown,
  today: number = puzzleNumber()
): Promise<number> => {
  const fromData =
    typeof postData === 'object' && postData !== null && 'puzzle' in postData
      ? postData.puzzle
      : undefined;
  if (typeof fromData === 'number' && Number.isInteger(fromData))
    return fromData;
  if (postId) {
    const stored = Number.parseInt(
      (await kv.get(keys.postPuzzle(postId))) ?? '',
      10
    );
    if (Number.isInteger(stored)) return stored;
  }
  return today;
};

export const todayUrl = async (
  kv: Kv,
  subredditName: string,
  today: number
): Promise<string | null> => {
  const postId = await kv.get(keys.dayPost(today));
  return postId && postId !== DELETED
    ? urlFor(kv, subredditName, postId)
    : null;
};

/** Called when a post is deleted, so it is no longer linked as today's puzzle. */
export const forgetPost = async (kv: Kv, postId: string): Promise<void> => {
  const puzzle = Number.parseInt(
    (await kv.get(keys.postPuzzle(postId))) ?? '',
    10
  );
  if (
    Number.isInteger(puzzle) &&
    (await kv.get(keys.dayPost(puzzle))) === postId
  ) {
    await kv.set(keys.dayPost(puzzle), DELETED, {
      expiration: expiresIn(PUZZLE_DATA_TTL),
    });
  }
  if ((await kv.get(keys.pinned())) === postId) await kv.del(keys.pinned());
  await kv.del(
    keys.postPuzzle(postId),
    keys.postUrl(postId),
    keys.scoreThread(postId)
  );
};

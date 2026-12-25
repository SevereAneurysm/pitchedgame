// Wires Pitched's server logic to the real Devvit clients.

import {
  context,
  notifications,
  reddit,
  redis,
  settings,
} from '@devvit/web/server';
import { isT1, isT2, isT3 } from '@devvit/web/shared';
import { parseLaunchDate, type Launch } from '../../shared/daily.ts';
import { storesFrom } from './launch.ts';
import { ensureScoreThread, type PostDeps } from './posts.ts';
import type { Notifier } from './reminders.ts';
import type { AccountCheck } from './store.ts';

/**
 * Players and scores, kept by each subreddit.
 * Don't use `redis.global` here: Reddit refuses it ("global redis is not supported on this app")
 * unless it has approved the app for it. Reddit's test kit doesn't show this.
 */
export const stores = storesFrom(redis);

/** Launch day, from the app's `launchDate` setting (`npx devvit settings set launchDate`). */
export const getLaunch = async (): Promise<Launch> => {
  const text = await settings.get<string>('launchDate');
  if (!text) return undefined;
  const launch = parseLaunchDate(text);
  if (launch === undefined)
    console.error(
      `launchDate "${text}" isn't a date like 2027-01-05, so Pitched stays in preview`
    );
  return launch;
};

/**
 * The secret every subreddit makes its puzzles from, so they all get the same ones.
 * App settings are shared by every install (`npx devvit settings set puzzleSecret`).
 */
export const getPuzzleSecret = async (): Promise<string | undefined> =>
  (await settings.get<string>('puzzleSecret'))?.trim() || undefined;

const getPost = async (postId: string) => {
  if (!isT3(postId)) throw new Error(`Not a post ID: ${postId}`);
  return reddit.getPostById(postId);
};

const pins: PostDeps['pins'] = {
  pin: async (postId, until) =>
    (await getPost(postId)).highlight({ highlightUntil: until }),
  unpin: async (postId) => (await getPost(postId)).unhighlight(),
};

/** Posts the pinned comment that score-only comments reply to, from the app's account. */
export const startScoreThread = async (postId: string): Promise<string> => {
  if (!isT3(postId)) throw new Error(`Not a post ID: ${postId}`);
  const comment = await reddit.submitComment({
    id: postId,
    text: 'Scores go here. If you share your result without adding any words, Pitched posts it as a reply to this comment.',
    runAs: 'APP',
  });
  try {
    await comment.distinguish(true); // true: pin it to the top
  } catch (error) {
    // Still use this comment: making another on every try would fill the post with them.
    console.error('Pinning the scores comment failed', error);
  }
  return comment.id;
};

/** Comments as the player: under the pinned scores comment, or on the post itself. */
export const commentAsPlayer = async (
  postId: string,
  text: string,
  scoreOnly: boolean
) => {
  const id = scoreOnly
    ? await ensureScoreThread(redis, postId, startScoreThread)
    : postId;
  if (!isT1(id) && !isT3(id)) throw new Error(`Can't comment on ${id}`);
  return reddit.submitComment({ id, text, runAs: 'USER' });
};

export const postDeps = async (): Promise<PostDeps> => {
  const [launch, secret, pinDaily] = await Promise.all([
    getLaunch(),
    getPuzzleSecret(),
    settings.get<boolean>('pinDaily'),
  ]);
  if (launch !== undefined && !secret)
    console.warn(
      'puzzleSecret isn’t set, so each subreddit gets different puzzles'
    );
  return {
    kv: redis,
    subredditName: context.subredditName,
    launch,
    startScoreThread,
    // On unless a moderator turned it off in the app's settings for their subreddit.
    ...(pinDaily === false ? {} : { pins }),
    submitPost: async ({ puzzle, title, text }) => {
      const post = await reddit.submitCustomPost({
        subredditName: context.subredditName,
        title,
        entry: 'default',
        postData: { puzzle },
        textFallback: { text },
      });
      return { id: post.id, permalink: post.permalink };
    },
  };
};

/** Asks Reddit whether an account still exists. A failed call is 'unknown', never 'gone'. */
export const checkAccount = async (userId: string): Promise<AccountCheck> => {
  if (!isT2(userId)) return 'unknown';
  try {
    return (await reddit.getUserById(userId)) ? 'exists' : 'gone';
  } catch (error) {
    console.error('Account check failed', error);
    return 'unknown';
  }
};

/**
 * Whether streak reminders are switched on (`npx devvit settings set reminders`).
 * Leave it off until Reddit has approved Pitched for push notifications and its wording.
 */
export const remindersEnabled = async (): Promise<boolean> =>
  (await settings.get<boolean>('reminders')) === true;

/** Whether Reddit has this player down for push notifications. A failed check reads as no. */
export const isOptedIn = async (userId: string): Promise<boolean> => {
  if (!isT2(userId)) return false;
  try {
    return await notifications.isOptedIn(userId);
  } catch (error) {
    console.error('Checking reminders failed', error);
    return false;
  }
};

/** Turns push notifications on or off for the player making this request. */
export const setOptedIn = async (on: boolean): Promise<boolean> => {
  const res = on
    ? await notifications.optInCurrentUser()
    : await notifications.optOutCurrentUser();
  return res.success;
};

export const notifier: Notifier = {
  listOptedIn: (after, limit) =>
    notifications.listOptedInUsers({ after, limit }),
  send: async ({ title, body, recipients }) => {
    const valid = recipients.flatMap((r) =>
      isT2(r.userId) && isT3(r.link)
        ? [{ userId: r.userId, link: r.link, data: r.data }]
        : []
    );
    if (valid.length === 0) return;
    const res = await notifications.enqueue({ title, body, recipients: valid });
    if (res.failureCount > 0)
      console.error(`${res.failureCount} reminder(s) failed`, res.errors);
  },
};

// Streak reminders: one push notification a day, in the evening where the player lives, to players
// who turned reminders on and haven't played today.
//
// Push notifications are a Reddit beta that Reddit has to approve an app for, and Reddit approves
// every notification's wording. Until then, the `reminders` app setting stays off and none of this
// runs (see routes/api.ts and routes/scheduler.ts).
//
// Whether a player is opted in is kept by Reddit, never here. Pitched only keeps the hour (UTC) to
// send at, and the last day it sent one, on the player's user record.

import { currentStreak } from '../../shared/streak.ts';
import type { Kv } from './kv.ts';
import { keys } from './store.ts';

/** Reddit's limits: title up to 60 characters, body up to 100. Reddit reviews this wording. */
export const REMINDER_TITLE = 'Today’s Pitched is ready';
export const STREAK_BODY = 'Play now to keep your {{streak}}-day streak going.';
export const FRESH_BODY = 'A new melody and a mystery instrument are waiting.';

/** 6 pm in the player's time zone, as their browser works it out, in UTC. 6 pm UTC if unknown. */
export const DEFAULT_REMINDER_HOUR = 18;

/** Reddit takes up to 1000 recipients per call and lists up to 1000 users per page. */
const PAGE_SIZE = 1000;
/** Enough pages for 50,000 opted-in players in one hourly run. */
const MAX_PAGES = 50;

/** A whole hour of the day, 0 to 23, or undefined. */
export const readReminderHour = (value: unknown): number | undefined =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= 23
    ? value
    : undefined;

export const saveReminderHour = async (
  kv: Kv,
  userId: string,
  hour: number
): Promise<void> => {
  await kv.hSet(keys.user(userId), { remindHour: String(hour) });
};

export type Recipient = {
  userId: string;
  link: string;
  data: Record<string, string>;
};

/** The parts of Reddit's notifications client that reminders use. */
export type Notifier = {
  listOptedIn: (
    after: string | undefined,
    limit: number
  ) => Promise<{ userIds: string[]; next?: string | undefined }>;
  send: (message: {
    title: string;
    body: string;
    recipients: Recipient[];
  }) => Promise<void>;
};

const toInt = (value: string | undefined): number => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};

/**
 * Sends today's reminders that are due this hour. `link` is today's post.
 * Skips players who have no record in this subreddit, have played today, chose another hour,
 * or already got today's reminder. Returns how many were sent.
 */
export const sendReminders = async (
  kv: Kv,
  notifier: Notifier,
  opts: { today: number; hourUtc: number; link: string }
): Promise<number> => {
  const { today, hourUtc, link } = opts;
  let sent = 0;
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { userIds, next } = await notifier.listOptedIn(after, PAGE_SIZE);
    const withStreak: Recipient[] = [];
    const fresh: Recipient[] = [];
    for (const userId of userIds) {
      const data = await kv.hGetAll(keys.user(userId));
      // Opted in, but never played in this subreddit: leave them to the subreddit they play in.
      if (Object.keys(data).length === 0) continue;
      const hour =
        data.remindHour === undefined
          ? DEFAULT_REMINDER_HOUR
          : (readReminderHour(toInt(data.remindHour)) ?? DEFAULT_REMINDER_HOUR);
      if (hour !== hourUtc) continue;
      if (toInt(data.lastDay) >= today) continue;
      if (toInt(data.remindedDay) >= today) continue;
      const streak = currentStreak(
        {
          lastDay: toInt(data.lastDay),
          streak: toInt(data.streak),
          bestStreak: toInt(data.bestStreak),
        },
        today
      );
      if (streak > 0)
        withStreak.push({ userId, link, data: { streak: String(streak) } });
      else fresh.push({ userId, link, data: {} });
    }
    for (const [body, recipients] of [
      [STREAK_BODY, withStreak],
      [FRESH_BODY, fresh],
    ] as const) {
      if (recipients.length === 0) continue;
      try {
        await notifier.send({ title: REMINDER_TITLE, body, recipients });
      } catch (error) {
        console.error('Sending reminders failed', error);
        continue;
      }
      for (const r of recipients) {
        await kv.hSet(keys.user(r.userId), { remindedDay: String(today) });
      }
      sent += recipients.length;
    }
    if (!next) break;
    after = next;
  }
  return sent;
};

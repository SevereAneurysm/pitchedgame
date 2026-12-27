// Daily reminders: at most one push notification a day, to players who asked for one in this
// subreddit, have a streak to lose and haven't played yet today.
//
// Push notifications are a Reddit beta. Reddit has to approve Pitched for it, and the wording below
// too. Until then the `reminders` app setting stays off and none of this runs.
//
// Reddit keeps its own list of who has notifications on for Pitched, and refuses to send to anyone
// else. Pitched keeps who asked in each subreddit, so someone who plays in three of them isn't
// reminded three times a day.

import { LAST_UTC_HOUR } from '../../shared/reminders.ts';
import { currentStreak } from '../../shared/streak.ts';
import type { Kv } from './kv.ts';
import { tryLock } from './lock.ts';
import { keys, readStreak, toInt } from './store.ts';

/** Reddit's limits are 60 characters for the title and 100 for the body. */
export const REMINDER_TITLE = 'Keep your {{streak}}-day streak going';
export const REMINDER_BODY =
  'You haven’t played today’s Pitched yet. It only takes a few minutes.';

/** The most Reddit takes in one go. */
const BATCH = 1000;
/** If an hourly run is missed, later ones still send its reminders, up to this late. */
const HOURS_LATE = 2;

export const saveReminder = async (
  kv: Kv,
  userId: string,
  hour: number
): Promise<void> => {
  await kv.zAdd(keys.reminders(), { member: userId, score: hour });
  // So their data is found and deleted if their account goes.
  await kv.zAdd(keys.users(), { member: userId, score: Date.now() });
};

export const removeReminder = async (kv: Kv, userId: string): Promise<void> => {
  await kv.zRem(keys.reminders(), [userId]);
};

export const hasReminder = async (kv: Kv, userId: string): Promise<boolean> =>
  (await kv.zScore(keys.reminders(), userId)) !== undefined;

export type Recipient = {
  userId: string;
  link: string;
  data: Record<string, string>;
};

/** Sends one message to many players. Returns the ones Reddit refused. */
export type SendReminders = (message: {
  title: string;
  body: string;
  recipients: Recipient[];
}) => Promise<string[]>;

/** Sends the reminders due by this hour, linking to today's post. Returns how many were sent. */
export const sendReminders = async (
  kv: Kv,
  send: SendReminders,
  opts: { today: number; hourUtc: number; link: string }
): Promise<number> => {
  // Two runs at once could both find the same player waiting.
  const release = await tryLock(kv, 'reminders:lock');
  if (!release) return 0;
  try {
    return await sendDue(kv, send, opts);
  } finally {
    await release();
  }
};

const sendDue = async (
  kv: Kv,
  send: SendReminders,
  { today, hourUtc, link }: { today: number; hourUtc: number; link: string }
): Promise<number> => {
  let sent = 0;
  for (let offset = 0; ; offset += BATCH) {
    const due = await kv.zRange(
      keys.reminders(),
      hourUtc - HOURS_LATE,
      Math.min(hourUtc, LAST_UTC_HOUR),
      { by: 'score', limit: { offset, count: BATCH } }
    );
    const waiting = await Promise.all(
      due.map(async ({ member }): Promise<Recipient | undefined> => {
        const data = await kv.hGetAll(keys.user(member));
        if (toInt(data.lastDay) >= today) return undefined; // Played already.
        if (toInt(data.remindedDay) >= today) return undefined;
        const streak = currentStreak(readStreak(data), today);
        return streak > 0
          ? { userId: member, link, data: { streak: String(streak) } }
          : undefined;
      })
    );
    const recipients = waiting.filter((r) => r !== undefined);
    if (recipients.length > 0) {
      // Marked before sending: if something goes wrong halfway, missing a reminder is better
      // than getting it twice.
      const mark = (userId: string, day: number) =>
        kv.hSet(keys.user(userId), { remindedDay: String(day) });
      await Promise.all(recipients.map((r) => mark(r.userId, today)));
      try {
        const refused = await send({
          title: REMINDER_TITLE,
          body: REMINDER_BODY,
          recipients,
        });
        await Promise.all(refused.map((id) => mark(id, today - 1)));
        sent += recipients.length - refused.length;
      } catch (error) {
        console.error('Sending reminders failed', error);
      }
    }
    if (due.length < BATCH) return sent;
  }
};

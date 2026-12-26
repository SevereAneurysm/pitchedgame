import { Hono } from 'hono';
import { redis } from '@devvit/web/server';
import { isT3 } from '@devvit/web/shared';
import { puzzleNumber } from '../../shared/daily.ts';
import {
  checkAccount,
  getLaunch,
  notify,
  postDeps,
  remindersEnabled,
  stores,
} from '../core/devvit.ts';
import { storeFor } from '../core/launch.ts';
import { ensureDailyPost } from '../core/posts.ts';
import { sendReminders } from '../core/reminders.ts';
import { keys, sweepUsers } from '../core/store.ts';

export const scheduler = new Hono();

/**
 * Runs every 10 minutes (see devvit.json).
 * - The first run after 00:00 UTC posts the new puzzle. Later runs do nothing, unless that failed:
 *   then the puzzle is 10 minutes late, not an hour.
 * - Each run also checks a few player accounts and wipes the data of any
 *   that Reddit no longer knows (deleted accounts).
 */
scheduler.post('/daily-post', async (c) => {
  try {
    await ensureDailyPost(await postDeps());
  } catch (error) {
    console.error('Scheduled daily post failed', error);
  }
  try {
    for (const kv of [stores.live, stores.preview]) {
      const wiped = await sweepUsers(kv, checkAccount, puzzleNumber());
      if (wiped > 0)
        console.log(`Removed data for ${wiped} deleted account(s)`);
    }
  } catch (error) {
    console.error('Account check failed', error);
  }
  return c.json({}, 200);
});

/** Runs every hour, a quarter past (see devvit.json). Sends the reminders due by now. */
scheduler.post('/reminders', async (c) => {
  try {
    if (!(await remindersEnabled())) return c.json({}, 200);
    const now = Date.now();
    const today = puzzleNumber(now);
    const link = await redis.get(keys.dayPost(today));
    // No post today, or a moderator deleted it: there's nothing to link to.
    if (!link || !isT3(link)) return c.json({}, 200);
    const sent = await sendReminders(
      storeFor(stores, today, await getLaunch()),
      notify,
      { today, hourUtc: new Date(now).getUTCHours(), link }
    );
    if (sent > 0) console.log(`Sent ${sent} reminder(s)`);
  } catch (error) {
    console.error('Reminders failed', error);
  }
  return c.json({}, 200);
});

import { Hono } from 'hono';
import { redis } from '@devvit/web/server';
import { isT3 } from '@devvit/web/shared';
import { puzzleNumber } from '../../shared/daily.ts';
import {
  checkAccount,
  getLaunch,
  notifier,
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
 * Runs every hour (see devvit.json).
 * - The first run after 00:00 UTC posts the new puzzle; later runs do nothing
 *   unless an earlier attempt failed.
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

/**
 * Runs every hour (see devvit.json), a quarter past. Sends the streak reminders due this hour.
 * Does nothing unless the `reminders` app setting is on and today's post is up.
 */
scheduler.post('/streak-reminders', async (c) => {
  try {
    if (!(await remindersEnabled())) return c.json({}, 200);
    const today = puzzleNumber();
    const link = await redis.get(keys.dayPost(today));
    if (!link || !isT3(link)) return c.json({}, 200);
    const kv = storeFor(stores, today, await getLaunch());
    const sent = await sendReminders(kv, notifier, {
      today,
      hourUtc: new Date().getUTCHours(),
      link,
    });
    if (sent > 0) console.log(`Sent ${sent} streak reminder(s)`);
  } catch (error) {
    console.error('Streak reminders failed', error);
  }
  return c.json({}, 200);
});

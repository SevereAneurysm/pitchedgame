import { Hono } from 'hono';
import { puzzleNumber } from '../../shared/daily.ts';
import { checkAccount, postDeps, stores } from '../core/devvit.ts';
import { ensureDailyPost } from '../core/posts.ts';
import { sweepUsers } from '../core/store.ts';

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

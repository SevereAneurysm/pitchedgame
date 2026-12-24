import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { postDeps } from '../core/devvit.ts';
import { ensureDailyPost } from '../core/posts.ts';

export const menu = new Hono();

/** Moderator menu: post today's Pitched now (or open it, if it already exists). */
menu.post('/post-daily', async (c) => {
  try {
    const post = await ensureDailyPost(await postDeps(), undefined, true);
    if (!post) {
      return c.json<UiResponse>(
        { showToast: 'Today’s Pitched is being posted. Refresh in a moment.' },
        200
      );
    }
    return c.json<UiResponse>(
      {
        showToast: post.created
          ? 'Posted today’s Pitched'
          : 'Today’s Pitched is already posted',
        navigateTo: post.url,
      },
      200
    );
  } catch (error) {
    console.error('Error posting daily Pitched', error);
    return c.json<UiResponse>(
      { showToast: 'Couldn’t post today’s Pitched. Try again in a minute.' },
      400
    );
  }
});

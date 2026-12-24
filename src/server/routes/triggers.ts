import { Hono } from 'hono';
import type { OnPostDeleteRequest, TriggerResponse } from '@devvit/web/shared';
import { redis } from '@devvit/web/server';
import { postDeps } from '../core/devvit.ts';
import { ensureDailyPost, forgetPost } from '../core/posts.ts';

export const triggers = new Hono();

const postToday = async () => {
  try {
    await ensureDailyPost(await postDeps());
  } catch (error) {
    console.error('Error posting daily Pitched', error);
  }
};

/** Installing (or updating) the app posts today's puzzle straight away. */
triggers.post('/on-app-install', async (c) => {
  await postToday();
  return c.json<TriggerResponse>({}, 200);
});

triggers.post('/on-app-upgrade', async (c) => {
  await postToday();
  return c.json<TriggerResponse>({}, 200);
});

/** A deleted daily post stops being linked as today's puzzle. */
triggers.post('/on-post-delete', async (c) => {
  const input = await c.req.json<OnPostDeleteRequest>();
  if (input.postId) await forgetPost(redis, input.postId);
  return c.json<TriggerResponse>({}, 200);
});

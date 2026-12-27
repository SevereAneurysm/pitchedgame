// One request at a time. Two tabs, a double tap and a retry can all reach the server at once,
// so anything that reads something, changes it and writes it back does so under a lock.

import type { Kv } from './kv.ts';

/** Longer than Reddit lets a request run, so a lock never outlives its owner by much. */
const LOCK_SECONDS = 40;
/** How long to wait for someone else's lock: 40 tries, 50 ms apart. */
const TRIES = 40;
const WAIT_MS = 50;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Takes the lock if it's free. Returns how to give it back, or undefined if it's taken. */
export const tryLock = async (
  kv: Kv,
  key: string
): Promise<(() => Promise<void>) | undefined> => {
  if ((await kv.incrBy(key, 1)) !== 1) {
    // Only the owner sets the expiry. If it stopped before it could, set it now,
    // or the lock would never open again.
    if ((await kv.expireTime(key)) <= 0) await kv.expire(key, LOCK_SECONDS);
    return undefined;
  }
  const release = async () => {
    try {
      await kv.del(key);
    } catch (error) {
      // Whatever it was for is over; the lock opens by itself soon.
      console.error('Opening a lock failed', error);
    }
  };
  try {
    await kv.expire(key, LOCK_SECONDS);
  } catch (error) {
    await release();
    throw error;
  }
  return release;
};

/** Runs `task` once the lock is free. Undefined if it stayed taken, and then `task` never ran. */
export const withLock = async <T>(
  kv: Kv,
  key: string,
  task: () => Promise<T>,
  tries = TRIES
): Promise<T | undefined> => {
  for (let i = 0; i < tries; i++) {
    if (i > 0) await sleep(WAIT_MS);
    const release = await tryLock(kv, key);
    if (!release) continue;
    try {
      return await task();
    } finally {
      await release();
    }
  }
  return undefined;
};

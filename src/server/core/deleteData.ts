// "Delete my data": removes everything Pitched holds about a player in this subreddit, because they
// asked. (When a whole Reddit account is deleted, the account check does it: see sweepUsers.)
//
// One thing stays for two days: a note of which of the latest games they'd already started. Without
// it, deleting your data would be a way to play the same puzzle twice.

import type { Mode } from '../../shared/api.ts';
import type { Kv } from './kv.ts';
import { withLock } from './lock.ts';
import { ATTEMPT_TTL } from './play.ts';
import { expiresIn, forgetUser, keys, MODES } from './store.ts';

export type Player = {
  userId: string;
  today: number;
  /** The IDs they may have played under while logged out (see guests.ts). */
  guests: readonly string[];
};

type Game = { puzzle: number; mode: Mode };

/** Today's games, and yesterday's, which can still be finished or brought along by logging in. */
const openGames = (today: number): Game[] =>
  [today, today - 1].flatMap((puzzle) =>
    MODES.map((mode) => ({ puzzle, mode }))
  );

/** Runs `task` holding every lock. Undefined if one stayed taken, and then `task` never ran. */
const withLocks = <T>(
  kv: Kv,
  [first, ...rest]: readonly string[],
  task: () => Promise<T>
): Promise<T | undefined> =>
  first === undefined
    ? task()
    : withLock(kv, first, () => withLocks(kv, rest, task));

/**
 * Deletes the player. False if something of theirs is still being saved, and then nothing changed.
 * Safe to call again if it fails halfway: it carries on from there.
 */
export const deletePlayer = async (
  kv: Kv,
  { userId, today, guests }: Player
): Promise<boolean> => {
  const games = openGames(today);
  // A game being finished or shared in another tab would put data back after it was deleted. So
  // this waits for all of those first.
  const locks = [
    ...games.flatMap(({ puzzle, mode }) => [
      `${keys.attempt(puzzle, mode, userId)}:lock`,
      `${keys.result(puzzle, mode, userId)}:comment-lock`,
    ]),
    `${keys.zenRun(userId)}:lock`,
  ];
  const done = await withLocks(kv, locks, async () => {
    // Before anything is deleted, or a failure in between would open those games again.
    await closeStarted(kv, games, userId, [userId, ...guests]);
    await Promise.all(guests.map((guest) => forgetGuest(kv, guest, today)));
    await forgetUser(kv, userId, today, { keepClosed: true });
    return true;
  });
  return done ?? false;
};

/** Notes which games were started, by the account or while logged out. */
const closeStarted = async (
  kv: Kv,
  games: readonly Game[],
  userId: string,
  ids: readonly string[]
): Promise<void> => {
  await Promise.all(
    games.map(async ({ puzzle, mode }) => {
      const found = await kv.mGet(
        ids.flatMap((id) => [
          keys.result(puzzle, mode, id),
          keys.attempt(puzzle, mode, id),
        ])
      );
      if (found.some(Boolean))
        await kv.set(keys.closed(puzzle, mode, userId), '1', {
          expiration: expiresIn(ATTEMPT_TTL),
        });
    })
  );
};

/** What a logged-out player left. It only lasts two days, so there's little to look for. */
const forgetGuest = (kv: Kv, guest: string, today: number): Promise<void> =>
  kv.del(
    keys.zenRun(guest),
    ...[...openGames(today), ...openGames(today - 2)].flatMap(
      ({ puzzle, mode }) => [
        keys.result(puzzle, mode, guest),
        keys.attempt(puzzle, mode, guest),
      ]
    )
  );

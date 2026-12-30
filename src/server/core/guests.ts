// Logged-out players ("guests"). They can play both daily games and Zen, but nothing counts: no
// streak, points, leaderboards or saved settings. When they log in, what they did on that puzzle
// moves to their account and counts like any other game.
//
// Reddit gives every visitor an ID that stays the same when they log in (`context.loid`), so that's
// what a guest's games are kept under. It's an experimental part of Devvit, so if it's missing, a
// random ID from the browser is used instead.

import { createHash } from 'node:crypto';
import type { Mode } from '../../shared/api.ts';
import type { Kv } from './kv.ts';
import { withLock } from './lock.ts';
import {
  ATTEMPT_TTL,
  countMemory,
  countTuning,
  isAttempt,
  isMemoryResult,
  isTuningAttempt,
  isTuningResult,
  puzzleIsOpen,
  type DailyCtx,
} from './play.ts';
import { keys, MODES, PUZZLE_DATA_TTL, writeJson } from './store.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every ID this visitor may have played under while logged out, the one to use now first.
 * Hashed, so Reddit's ID itself is never stored and a browser can't pick someone else's.
 */
export const guestIds = (
  loid: string | undefined,
  browserId: string | undefined
): string[] => {
  const hash = (kind: string, id: string) =>
    `guest_${createHash('sha256').update(`${kind}:${id}`).digest('hex').slice(0, 32)}`;
  return [
    ...(loid ? [hash('reddit', loid)] : []),
    ...(browserId && UUID.test(browserId)
      ? [hash('browser', browserId.toLowerCase())]
      : []),
  ];
};

const parse = (raw: string | null | undefined): unknown => {
  try {
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Moves what a guest did on this puzzle to the account they've logged in with, finished or not, so
 * logging in never costs them a game, and never gives them a second go at one they've heard.
 * If the account has already started that game itself, its own one stays and the guest's is dropped,
 * even if the account has since deleted it (see deleteData.ts).
 * Safe to call on every visit: it's one read when there's nothing to move.
 */
export const adoptGuestGames = async (
  kv: Kv,
  ctx: DailyCtx,
  guests: readonly string[]
): Promise<number> => {
  const { userId, puzzle, today } = ctx;
  if (guests.length === 0 || !puzzleIsOpen(puzzle, today, true)) return 0;
  const guestKeys = (mode: Mode) =>
    guests.flatMap((g) => [
      keys.result(puzzle, mode, g),
      keys.attempt(puzzle, mode, g),
    ]);
  const found = await kv.mGet(MODES.flatMap(guestKeys));
  if (found.every((raw) => !raw)) return 0;

  let moved = 0;
  for (const mode of MODES) {
    const did = await withLock(
      kv,
      `${keys.attempt(puzzle, mode, userId)}:lock`,
      () => adoptGame(kv, ctx, mode, guestKeys(mode))
    );
    if (did) moved++;
  }
  return moved;
};

const adoptGame = async (
  kv: Kv,
  { userId, puzzle }: DailyCtx,
  mode: Mode,
  from: string[]
): Promise<boolean> => {
  const resultKey = keys.result(puzzle, mode, userId);
  const attemptKey = keys.attempt(puzzle, mode, userId);
  const [ownResult, ownAttempt, closed, ...theirs] = await kv.mGet([
    resultKey,
    attemptKey,
    keys.closed(puzzle, mode, userId),
    ...from,
  ]);
  const values = theirs.map(parse);

  // Counting comes after saving. If it failed last time, the guest's copy is still here.
  const count = async (value: unknown) => {
    if (mode === 'memory' && isMemoryResult(value))
      await countMemory(kv, userId, value);
    if (mode === 'tuning' && isTuningResult(value))
      await countTuning(kv, userId, value);
  };

  let moved = false;
  const result = values.find(
    mode === 'memory' ? isMemoryResult : isTuningResult
  );
  const attempt = values.find(mode === 'memory' ? isAttempt : isTuningAttempt);
  if (ownResult) {
    if (theirs.includes(ownResult)) await count(parse(ownResult));
  } else if (!closed && !ownAttempt && result) {
    await writeJson(kv, resultKey, result, PUZZLE_DATA_TTL);
    await count(result);
    moved = true;
  } else if (!closed && !ownAttempt && attempt) {
    await writeJson(kv, attemptKey, attempt, ATTEMPT_TTL);
    moved = true;
  }
  await kv.del(...from);
  return moved;
};

// The games themselves, on the server: Memory, Tuning, comments and Zen runs.
// Routes in ../routes/api.ts are thin wrappers around these functions.
// Everything here takes a `Kv` so it can be tested without Devvit (see tests/server.test.ts).
//
// The server is the referee: it keeps the puzzle, the locked settings, every key press in Memory and
// the clock in Tuning, and works out marks and points itself. Nothing the browser says about its
// score is used. (Where each string ended up in Tuning does come from the browser.)

import type {
  MemoryResult,
  MemoryState,
  Mode,
  TuningResult,
  TuningState,
  UserStats,
  ZenPhraseResponse,
  ZenStartResponse,
} from '../../shared/api.ts';
import {
  advanceZen,
  buildComment,
  cleanSettings,
  COMMENT_MAX_LENGTH,
  gradeAttempt,
  MEMORY_LISTENS,
  multiplier,
  pointsFor,
  resultLine,
  ZEN_LIVES,
  type Settings,
} from '../../shared/game.ts';
import { MEMORY_LENGTH, memoryMelody, zenMelody } from '../../shared/melody.ts';
import { isOnKeyboard } from '../../shared/music.ts';
import {
  cleanTuningSettings,
  gradeTuning,
  readCents,
  tuningPuzzle,
  tuningResultLine,
  tuningTitle,
  type TuningSettings,
} from '../../shared/tuning.ts';
import { isGuestId } from '../../shared/guest.ts';
import type { Kv } from './kv.ts';
import {
  getSalt,
  getStats,
  keys,
  percentileFor,
  PUZZLE_DATA_TTL,
  readJson,
  recordClaimedGame,
  recordGame,
  recordZen,
  rewriteJson,
  saveSettings,
  saveTuningSettings,
  writeJson,
} from './store.ts';

/** HTTP statuses a core function can fail with (502: Reddit refused a call made for the player). */
export type FailStatus = 400 | 401 | 409 | 502;

/** A finished request, or an error with its HTTP status. */
export type Outcome<T> =
  { ok: true; value: T } | { ok: false; status: FailStatus; message: string };

const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const fail = <T>(status: FailStatus, message: string): Outcome<T> => ({
  ok: false,
  status,
  message,
});

/** An attempt (and its saved key presses) lives two days: long enough to finish after midnight. */
export const ATTEMPT_TTL = 2 * 24 * 60 * 60;
const ZEN_RUN_TTL = 24 * 60 * 60;
const LOCK_SECONDS = 60;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

type Attempt = {
  settings: Settings;
  listens: number;
  playing: boolean;
  played?: number[];
};

const isAttempt = (v: unknown): v is Attempt =>
  isObject(v) &&
  isObject(v.settings) &&
  typeof v.listens === 'number' &&
  typeof v.playing === 'boolean';

const isMemoryResult = (v: unknown): v is MemoryResult =>
  isObject(v) &&
  typeof v.puzzle === 'number' &&
  Array.isArray(v.marks) &&
  typeof v.points === 'number';

type ZenRun = {
  seed: string;
  settings: Settings;
  index: number;
  score: number;
  lives: number;
};

type TuningAttempt = { settings: TuningSettings; startedAt: number };

const isTuningAttempt = (v: unknown): v is TuningAttempt =>
  isObject(v) && isObject(v.settings) && typeof v.startedAt === 'number';

const isTuningResult = (v: unknown): v is TuningResult =>
  isObject(v) &&
  typeof v.puzzle === 'number' &&
  typeof v.tuning === 'string' &&
  isObject(v.settings) &&
  isObject(v.grade) &&
  Array.isArray(v.grade.marks) &&
  typeof v.grade.points === 'number';

const isZenRun = (v: unknown): v is ZenRun =>
  isObject(v) &&
  typeof v.seed === 'string' &&
  typeof v.index === 'number' &&
  typeof v.lives === 'number' &&
  typeof v.score === 'number';

/** Played notes must be a list of keys on the keyboard, exactly as long as the melody. */
export const readPlayed = (
  value: unknown,
  length: number
): number[] | undefined => {
  if (!Array.isArray(value) || value.length !== length) return undefined;
  const notes: number[] = [];
  for (const v of value) {
    if (typeof v !== 'number' || !isOnKeyboard(v)) return undefined;
    notes.push(v);
  }
  return notes;
};

/** Takes a short lock. True for exactly one caller until it expires or is released. */
const claim = async (kv: Kv, key: string): Promise<boolean> => {
  const count = await kv.incrBy(key, 1);
  await kv.expire(key, LOCK_SECONDS);
  return count === 1;
};

// ---------- Both daily games ----------

/**
 * Who is playing which puzzle, and what day it is now.
 * A guest is a logged-out player (see shared/guest.ts): they can play, but their game isn't
 * added to any streak, points or leaderboard, and their settings aren't saved.
 */
export type DailyCtx = {
  userId: string;
  puzzle: number;
  today: number;
  guest?: boolean;
};

/** A guest's result only needs to last until they log in (see claimGuestGames). */
const resultTtl = (ctx: DailyCtx): number =>
  ctx.guest ? ATTEMPT_TTL : PUZZLE_DATA_TTL;

/** Today's puzzle is open; yesterday's only for finishing an attempt started before midnight. */
export const puzzleIsOpen = (
  puzzle: number,
  today: number,
  allowYesterday: boolean
): boolean => puzzle === today || (allowYesterday && puzzle === today - 1);

// ---------- Memory ----------

export const memoryState = async (
  kv: Kv,
  puzzle: number,
  today: number,
  userId: string | undefined
): Promise<MemoryState> => {
  const melody = memoryMelody(await getSalt(kv), puzzle);
  if (userId) {
    const result = await readJson(
      kv,
      keys.result(puzzle, 'memory', userId),
      isMemoryResult
    );
    if (result) return { status: 'done', result, melody };
  }
  // An attempt started just before midnight UTC can still be finished afterwards.
  const attempt =
    userId && puzzle >= today - 1
      ? await readJson(kv, keys.attempt(puzzle, 'memory', userId), isAttempt)
      : undefined;
  if (attempt?.playing) {
    return {
      status: 'playing',
      settings: cleanSettings(attempt.settings),
      melody,
      played: attempt.played ?? [],
    };
  }
  if (attempt) {
    return {
      status: 'listening',
      settings: cleanSettings(attempt.settings),
      listens: attempt.listens,
      melody,
    };
  }
  if (puzzle < today) return { status: 'missed', melody };
  return { status: 'new' };
};

/**
 * Starts Memory: locks the player's settings for this puzzle and hands over the melody.
 * If the puzzle is already started or finished, nothing changes.
 */
export const startMemory = async (
  kv: Kv,
  ctx: DailyCtx,
  settingsInput: unknown
): Promise<Outcome<MemoryState>> => {
  const { userId, puzzle, today } = ctx;
  if (!puzzleIsOpen(puzzle, today, false))
    return fail(
      400,
      'This puzzle has finished. Today’s Pitched is a new post.'
    );
  const current = await memoryState(kv, puzzle, today, userId);
  if (current.status !== 'new') return ok(current);

  // Two tabs pressing Start at once: only the first one's settings count.
  if (
    !(await claim(kv, `${keys.attempt(puzzle, 'memory', userId)}:start-lock`))
  ) {
    const again = await memoryState(kv, puzzle, today, userId);
    return again.status === 'new'
      ? fail(409, 'Today’s puzzle is already starting.')
      : ok(again);
  }
  const settings = cleanSettings(settingsInput);
  await writeJson(
    kv,
    keys.attempt(puzzle, 'memory', userId),
    { settings, listens: 0, playing: false },
    ATTEMPT_TTL
  );
  if (!ctx.guest) await saveSettings(kv, userId, settings);
  return ok(await memoryState(kv, puzzle, today, userId));
};

/** Uses up one of the three listens. */
export const listenMemory = async (
  kv: Kv,
  ctx: DailyCtx
): Promise<Outcome<{ listens: number }>> => {
  if (!puzzleIsOpen(ctx.puzzle, ctx.today, true))
    return fail(400, 'This puzzle has finished.');
  const key = keys.attempt(ctx.puzzle, 'memory', ctx.userId);
  const attempt = await readJson(kv, key, isAttempt);
  if (!attempt || attempt.playing)
    return fail(400, 'Listening is over for today.');
  if (attempt.listens >= MEMORY_LISTENS)
    return fail(400, 'You have used all three listens.');
  // Two tabs listening at once use up one listen, not two.
  if (!(await claim(kv, `${key}:listen:${attempt.listens}`)))
    return ok({ listens: attempt.listens + 1 });
  const listens = attempt.listens + 1;
  await rewriteJson(kv, key, { ...attempt, listens }, ATTEMPT_TTL);
  return ok({ listens });
};

/** Ends listening. From now on, every key press counts. */
export const readyMemory = async (
  kv: Kv,
  ctx: DailyCtx
): Promise<Outcome<MemoryState>> => {
  if (!puzzleIsOpen(ctx.puzzle, ctx.today, true))
    return fail(400, 'This puzzle has finished.');
  const key = keys.attempt(ctx.puzzle, 'memory', ctx.userId);
  const attempt = await readJson(kv, key, isAttempt);
  if (attempt && !attempt.playing) {
    await rewriteJson(kv, key, { ...attempt, playing: true }, ATTEMPT_TTL);
  }
  return ok(await memoryState(kv, ctx.puzzle, ctx.today, ctx.userId));
};

/**
 * Saves one key press as it happens, so a wrong key can't be undone by reopening the post.
 * A press is only saved if it is the next one in order; the reply says how many are saved.
 */
export const pressMemory = async (
  kv: Kv,
  ctx: DailyCtx,
  index: unknown,
  midi: unknown
): Promise<Outcome<{ saved: number }>> => {
  if (!puzzleIsOpen(ctx.puzzle, ctx.today, true))
    return fail(400, 'This puzzle has finished.');
  const key = keys.attempt(ctx.puzzle, 'memory', ctx.userId);
  const attempt = await readJson(kv, key, isAttempt);
  if (!attempt || !attempt.playing) return fail(400, 'Not playing right now.');
  const played = attempt.played ?? [];
  if (
    index === played.length &&
    played.length < MEMORY_LENGTH &&
    typeof midi === 'number' &&
    isOnKeyboard(midi) &&
    // Two tabs pressing at once: the first press for each position wins.
    (await claim(kv, `${key}:press:${played.length}`))
  ) {
    await rewriteJson(
      kv,
      key,
      { ...attempt, played: [...played, midi] },
      ATTEMPT_TTL
    );
    return ok({ saved: played.length + 1 });
  }
  return ok({ saved: played.length });
};

/**
 * Marks the attempt. Notes already saved press by press win over what the browser sends,
 * and marks and points are always worked out here. Only one result per player per puzzle.
 */
export const submitMemory = async (
  kv: Kv,
  ctx: DailyCtx,
  playedInput: unknown
): Promise<Outcome<{ memory: MemoryState; stats: UserStats }>> => {
  const { userId, today, puzzle } = ctx;
  if (!puzzleIsOpen(puzzle, today, true))
    return fail(400, 'This puzzle has finished.');

  const current = await memoryState(kv, puzzle, today, userId);
  if (current.status === 'done') {
    return ok({ memory: current, stats: await getStats(kv, userId, today) });
  }
  if (current.status !== 'listening' && current.status !== 'playing') {
    return fail(400, 'Start today’s puzzle first.');
  }

  const melody = current.melody;
  const sent = readPlayed(playedInput, melody.notes.length);
  if (!sent) return fail(400, `Play exactly ${melody.notes.length} notes.`);
  const saved =
    current.status === 'playing' ? current.played.slice(0, sent.length) : [];
  const played = [...saved, ...sent.slice(saved.length)];

  if (!(await claim(kv, `${keys.result(puzzle, 'memory', userId)}:lock`))) {
    // A second submit (double tap, second tab): hand back the first one's result if it's in.
    const again = await memoryState(kv, puzzle, today, userId);
    if (again.status === 'done')
      return ok({ memory: again, stats: await getStats(kv, userId, today) });
    return fail(409, 'Your answer is already being marked.');
  }

  const grade = gradeAttempt(
    melody.notes.map((n) => n.midi),
    played
  );
  const mult = multiplier(current.settings);
  const result: MemoryResult = {
    puzzle,
    played,
    marks: grade.marks,
    points: pointsFor(grade.fraction, mult),
    accuracy: grade.accuracy,
    multiplier: mult,
    settings: current.settings,
    commented: false,
  };
  await writeJson(
    kv,
    keys.result(puzzle, 'memory', userId),
    result,
    resultTtl(ctx)
  );
  await kv.del(keys.attempt(puzzle, 'memory', userId));
  if (!ctx.guest) await recordGame(kv, userId, 'memory', puzzle, result.points);

  return ok({
    memory: { status: 'done', result, melody },
    stats: await getStats(kv, userId, today),
  });
};

// ---------- Tuning ----------

export const tuningState = async (
  kv: Kv,
  puzzle: number,
  today: number,
  userId: string | undefined,
  now: number = Date.now()
): Promise<TuningState> => {
  const day = tuningPuzzle(await getSalt(kv), puzzle);
  if (userId) {
    const result = await readJson(
      kv,
      keys.result(puzzle, 'tuning', userId),
      isTuningResult
    );
    if (result) {
      return {
        status: 'done',
        result,
        puzzle: day,
        percentile: await percentileFor(
          kv,
          puzzle,
          'tuning',
          result.grade.points
        ),
      };
    }
  }
  // Like Memory, a game started just before midnight UTC can still be finished afterwards.
  const attempt =
    userId && puzzle >= today - 1
      ? await readJson(
          kv,
          keys.attempt(puzzle, 'tuning', userId),
          isTuningAttempt
        )
      : undefined;
  if (attempt) {
    return {
      status: 'playing',
      puzzle: day,
      settings: cleanTuningSettings(attempt.settings),
      elapsedMs: Math.max(0, now - attempt.startedAt),
    };
  }
  if (puzzle < today) return { status: 'missed', puzzle: day };
  return { status: 'new' };
};

/**
 * Starts Tuning: locks hard mode, opens the case and starts the clock.
 * If it's already started or finished, nothing changes.
 */
export const startTuning = async (
  kv: Kv,
  ctx: DailyCtx,
  settingsInput: unknown,
  now: number = Date.now()
): Promise<Outcome<TuningState>> => {
  const { userId, puzzle, today } = ctx;
  if (!puzzleIsOpen(puzzle, today, false))
    return fail(
      400,
      'This puzzle has finished. Today’s Pitched is a new post.'
    );
  const current = await tuningState(kv, puzzle, today, userId, now);
  if (current.status !== 'new') return ok(current);

  const key = keys.attempt(puzzle, 'tuning', userId);
  if (!(await claim(kv, `${key}:start-lock`))) {
    const again = await tuningState(kv, puzzle, today, userId, now);
    return again.status === 'new'
      ? fail(409, 'Today’s puzzle is already starting.')
      : ok(again);
  }
  const settings = cleanTuningSettings(settingsInput);
  await writeJson(kv, key, { settings, startedAt: now }, ATTEMPT_TTL);
  if (!ctx.guest) await saveTuningSettings(kv, userId, settings);
  return ok(await tuningState(kv, puzzle, today, userId, now));
};

/** Stops the clock and marks each string. Only one result per player per puzzle. */
export const submitTuning = async (
  kv: Kv,
  ctx: DailyCtx,
  centsInput: unknown,
  now: number = Date.now()
): Promise<Outcome<{ tuning: TuningState; stats: UserStats }>> => {
  const { userId, puzzle, today } = ctx;
  if (!puzzleIsOpen(puzzle, today, true))
    return fail(400, 'This puzzle has finished.');
  const current = await tuningState(kv, puzzle, today, userId, now);
  if (current.status === 'done')
    return ok({ tuning: current, stats: await getStats(kv, userId, today) });
  if (current.status !== 'playing')
    return fail(400, 'Open today’s case first.');
  const cents = readCents(centsInput, current.puzzle.strings.length);
  if (!cents) return fail(400, 'Send where each string ended up.');

  const resultKey = keys.result(puzzle, 'tuning', userId);
  if (!(await claim(kv, `${resultKey}:lock`))) {
    const again = await tuningState(kv, puzzle, today, userId, now);
    if (again.status === 'done')
      return ok({ tuning: again, stats: await getStats(kv, userId, today) });
    return fail(409, 'Your tuning is already being marked.');
  }

  const { instrument, tuning } = current.puzzle;
  const result: TuningResult = {
    puzzle,
    instrument: instrument.id,
    tuning: tuningTitle(instrument, tuning),
    settings: current.settings,
    grade: gradeTuning(cents, current.elapsedMs / 1000, current.settings),
    commented: false,
  };
  await writeJson(kv, resultKey, result, resultTtl(ctx));
  await kv.del(keys.attempt(puzzle, 'tuning', userId));
  if (!ctx.guest)
    await recordGame(kv, userId, 'tuning', puzzle, result.grade.points);
  return ok({
    tuning: await tuningState(kv, puzzle, today, userId, now),
    stats: await getStats(kv, userId, today),
  });
};

// ---------- Logging in after playing logged out ----------

/**
 * Moves the games a guest finished on this puzzle to the account they just logged in with.
 * A game only moves if the account hasn't started that game itself; either way the guest's copy
 * is deleted. Moved games keep the streak going (see recordClaimedGame). Returns how many moved.
 */
export const claimGuestGames = async (
  kv: Kv,
  ctx: DailyCtx,
  guestId: string
): Promise<number> => {
  const { userId, puzzle, today } = ctx;
  if (ctx.guest || !isGuestId(guestId) || isGuestId(userId)) return 0;
  if (!puzzleIsOpen(puzzle, today, true)) return 0;
  let moved = 0;
  for (const mode of ['memory', 'tuning'] as const) {
    const guestKey = keys.result(puzzle, mode, guestId);
    const raw = await kv.get(guestKey);
    if (!raw) continue;
    // Only one request may move this game.
    if (!(await claim(kv, `${guestKey}:claim`))) continue;
    const userKey = keys.result(puzzle, mode, userId);
    const [own, started] = await Promise.all([
      kv.get(userKey),
      kv.get(keys.attempt(puzzle, mode, userId)),
    ]);
    const valid =
      mode === 'memory'
        ? isMemoryResult(safeParse(raw))
        : isTuningResult(safeParse(raw));
    if (!own && !started && valid) {
      await kv.set(userKey, raw, { expiration: expiresIn(PUZZLE_DATA_TTL) });
      await recordClaimedGame(kv, userId, puzzle);
      moved++;
    }
    await kv.del(guestKey);
  }
  return moved;
};

const safeParse = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

const expiresIn = (seconds: number): Date =>
  new Date(Date.now() + seconds * 1000);

// ---------- Comment ----------

/** Shown when Reddit refuses the player's comment; nothing is marked as shared. */
export const COMMENT_FAILED_MESSAGE =
  "Reddit didn't accept the comment. Try again in a moment.";

const isMode = (v: unknown): v is Mode => v === 'memory' || v === 'tuning';

/** A finished game: its result line, and what to save once it's shared. */
const finishedGame = async (
  kv: Kv,
  key: string,
  mode: Mode,
  number: number | null
): Promise<
  { line: string; result: MemoryResult | TuningResult } | undefined
> => {
  if (mode === 'memory') {
    const result = await readJson(kv, key, isMemoryResult);
    if (!result) return undefined;
    const settings = cleanSettings(result.settings);
    return { line: resultLine({ ...result, number, settings }), result };
  }
  const result = await readJson(kv, key, isTuningResult);
  return result && { line: tuningResultLine({ ...result, number }), result };
};

/**
 * Posts the player's result as a comment, through `post` (which runs as the user).
 * Only ever called from the player's explicit "Post comment" button.
 * At most one comment per finished game; text over the limit is refused, not cut.
 * If Reddit refuses, the error is logged and returned as a 502 so the player can retry.
 */
export const commentOnResult = async (
  kv: Kv,
  userId: string,
  puzzle: number,
  /** The number players see, or null before launch. */
  number: number | null,
  mode: unknown,
  textInput: unknown,
  /** `scoreOnly`: the player added no words, so it must go under the pinned scores comment. */
  post: (
    text: string,
    scoreOnly: boolean
  ) => Promise<{ permalink?: string | undefined }>
): Promise<Outcome<{ url: string | null }>> => {
  if (!isMode(mode)) return fail(400, 'Share a Memory or a Tuning result.');
  const key = keys.result(puzzle, mode, userId);
  const finished = await finishedGame(kv, key, mode, number);
  if (!finished)
    return fail(400, 'Finish the puzzle before sharing your result.');
  if (finished.result.commented)
    return fail(400, 'You have already shared this result.');
  if (textInput !== undefined && typeof textInput !== 'string')
    return fail(400, 'Your comment must be text.');
  const text = typeof textInput === 'string' ? textInput : '';
  if (text.length > COMMENT_MAX_LENGTH)
    return fail(
      400,
      `Keep your comment to ${COMMENT_MAX_LENGTH} characters or fewer.`
    );

  const lockKey = `${key}:comment-lock`;
  if (!(await claim(kv, lockKey)))
    return fail(409, 'Your comment is already being posted.');

  let comment: { permalink?: string | undefined };
  try {
    comment = await post(buildComment(text, finished.line), text.trim() === '');
  } catch (error) {
    // Reddit refused (no comment permission, rate limit, locked post, outage).
    // Free the lock so the player can try again, and say so plainly.
    await kv.del(lockKey);
    console.error(`Comment for puzzle ${puzzle} failed:`, error);
    return fail(502, COMMENT_FAILED_MESSAGE);
  }
  await rewriteJson(
    kv,
    key,
    { ...finished.result, commented: true },
    PUZZLE_DATA_TTL
  );
  return ok({
    url: comment.permalink
      ? `https://www.reddit.com${comment.permalink}`
      : null,
  });
};

// ---------- Zen ----------

export const startZen = async (
  kv: Kv,
  userId: string,
  today: number,
  seed: string,
  settingsInput: unknown
): Promise<ZenStartResponse> => {
  const run: ZenRun = {
    seed,
    settings: cleanSettings(settingsInput),
    index: 0,
    score: 0,
    lives: ZEN_LIVES,
  };
  await writeJson(kv, keys.zenRun(userId), run, ZEN_RUN_TTL);
  const stats = await getStats(kv, userId, today);
  return {
    seed: run.seed,
    lives: run.lives,
    score: 0,
    index: 0,
    best: stats.zenBest,
  };
};

export const zenPhrase = async (
  kv: Kv,
  userId: string,
  index: unknown,
  playedInput: unknown
): Promise<Outcome<ZenPhraseResponse>> => {
  const run = await readJson(kv, keys.zenRun(userId), isZenRun);
  if (!run) return fail(400, 'Start a new Zen run.');
  if (index !== run.index)
    return fail(400, 'That phrase is out of order. Start a new Zen run.');

  const melody = zenMelody(run.seed, run.index);
  const played = readPlayed(playedInput, melody.notes.length);
  if (!played) return fail(400, `Play exactly ${melody.notes.length} notes.`);

  // Each phrase is marked once, even if it's sent twice.
  if (!(await claim(kv, `${keys.zenRun(userId)}:${run.seed}:${run.index}`)))
    return fail(409, 'That phrase was already marked.');

  const grade = gradeAttempt(
    melody.notes.map((n) => n.midi),
    played
  );
  const points = pointsFor(
    grade.fraction,
    multiplier(cleanSettings(run.settings))
  );
  const step = advanceZen(run, grade.accuracy, points);
  const next: ZenRun = {
    ...run,
    index: step.index,
    score: step.score,
    lives: step.lives,
  };
  // Only the best run is kept: the score is saved whenever it beats the best so far.
  const { best, newBest } = await recordZen(kv, userId, next.score);
  if (step.gameOver) await kv.del(keys.zenRun(userId));
  else await writeJson(kv, keys.zenRun(userId), next, ZEN_RUN_TTL);

  return ok({
    marks: grade.marks,
    accuracy: grade.accuracy,
    points,
    score: next.score,
    lives: next.lives,
    lostLife: step.lostLife,
    gameOver: step.gameOver,
    nextIndex: next.index,
    best,
    newBest,
  });
};

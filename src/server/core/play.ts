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
import type { Kv } from './kv.ts';
import { tryLock, withLock } from './lock.ts';
import {
  getSalt,
  getStats,
  keys,
  parseJson,
  PUZZLE_DATA_TTL,
  readJson,
  recordGame,
  recordZen,
  rewriteJson,
  saveSettings,
  saveTuningSettings,
  standingFor,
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

const PUZZLE_OVER = 'This puzzle is over. Today’s Pitched is in a new post.';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

type Attempt = {
  settings: Settings;
  listens: number;
  playing: boolean;
  /** When listening ended, which starts the clock. */
  playingAt?: number;
  played?: number[];
  /** The browser's ID for the last listen, so sending it twice uses up one. */
  lastListen?: string;
};

export const isAttempt = (v: unknown): v is Attempt =>
  isObject(v) &&
  isObject(v.settings) &&
  typeof v.listens === 'number' &&
  typeof v.playing === 'boolean';

export const isMemoryResult = (v: unknown): v is MemoryResult =>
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
  /** The last phrase's marks, in case the reply never arrived and it's sent again. */
  last?: { index: number; reply: ZenPhraseResponse };
};

type TuningAttempt = { settings: TuningSettings; startedAt: number };

export const isTuningAttempt = (v: unknown): v is TuningAttempt =>
  isObject(v) && isObject(v.settings) && typeof v.startedAt === 'number';

export const isTuningResult = (v: unknown): v is TuningResult =>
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

// ---------- Both daily games ----------

/**
 * Who is playing which puzzle, and what day it is now.
 * A guest is logged out (see guests.ts). They can play, but nothing counts until they log in.
 */
export type DailyCtx = {
  userId: string;
  puzzle: number;
  today: number;
  guest?: boolean;
};

/** A guest's result only has to last until they log in. */
const resultTtl = (ctx: DailyCtx): number =>
  ctx.guest ? ATTEMPT_TTL : PUZZLE_DATA_TTL;

/** Runs one change to an attempt at a time, whatever other tabs and retries are doing. */
export const withAttempt = async <T>(
  kv: Kv,
  { puzzle, userId }: DailyCtx,
  mode: Mode,
  task: () => Promise<Outcome<T>>
): Promise<Outcome<T>> =>
  (await withLock(kv, `${keys.attempt(puzzle, mode, userId)}:lock`, task)) ??
  fail(409, 'Still saving your last move. Try again in a moment.');

/** Today's puzzle is open; yesterday's only for finishing an attempt started before midnight. */
export const puzzleIsOpen = (
  puzzle: number,
  today: number,
  allowYesterday: boolean
): boolean => puzzle === today || (allowYesterday && puzzle === today - 1);

/** What a player has saved for one game, and what its puzzle is made from, all read at once. */
const readGame = async <R, A>(
  kv: Kv,
  puzzle: number,
  mode: Mode,
  userId: string | undefined,
  isResultOf: (value: unknown) => value is R,
  isAttemptOf: (value: unknown) => value is A
): Promise<{ salt: string; result?: R; attempt?: A; closed: boolean }> => {
  const [salt, [result, attempt, closed] = []] = await Promise.all([
    getSalt(kv),
    userId
      ? kv.mGet([
          keys.result(puzzle, mode, userId),
          keys.attempt(puzzle, mode, userId),
          keys.closed(puzzle, mode, userId),
        ])
      : undefined,
  ]);
  return {
    salt,
    result: parseJson(result, isResultOf),
    attempt: parseJson(attempt, isAttemptOf),
    closed: Boolean(closed),
  };
};

// ---------- Memory ----------

export const memoryState = async (
  kv: Kv,
  puzzle: number,
  today: number,
  userId: string | undefined
): Promise<MemoryState> => {
  const saved = await readGame(
    kv,
    puzzle,
    'memory',
    userId,
    isMemoryResult,
    isAttempt
  );
  const melody = memoryMelody(saved.salt, puzzle);
  if (userId && saved.result)
    return {
      status: 'done',
      result: saved.result,
      melody,
      standing: await standingFor(kv, puzzle, 'memory', userId),
    };
  // An attempt started just before midnight UTC can still be finished afterwards.
  const attempt = puzzle >= today - 1 ? saved.attempt : undefined;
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
  return { status: saved.closed ? 'deleted' : 'new' };
};

/**
 * Starts Memory: locks the player's settings for this puzzle and hands over the melody.
 * If the puzzle is already started or finished (even if that was deleted), nothing changes.
 */
export const startMemory = async (
  kv: Kv,
  ctx: DailyCtx,
  settingsInput: unknown
): Promise<Outcome<MemoryState>> => {
  const { userId, puzzle, today } = ctx;
  if (!puzzleIsOpen(puzzle, today, false)) return fail(400, PUZZLE_OVER);
  return withAttempt(kv, ctx, 'memory', async () => {
    const current = await memoryState(kv, puzzle, today, userId);
    if (current.status !== 'new') return ok(current);
    const settings = cleanSettings(settingsInput);
    await writeJson(
      kv,
      keys.attempt(puzzle, 'memory', userId),
      { settings, listens: 0, playing: false },
      ATTEMPT_TTL
    );
    if (!ctx.guest) await saveSettings(kv, userId, settings);
    return ok(await memoryState(kv, puzzle, today, userId));
  });
};

/** Uses up one of the three listens. `listenId` is the browser's own ID for this listen. */
export const listenMemory = async (
  kv: Kv,
  ctx: DailyCtx,
  listenId?: unknown
): Promise<Outcome<{ listens: number }>> => {
  if (!puzzleIsOpen(ctx.puzzle, ctx.today, true)) return fail(400, PUZZLE_OVER);
  const key = keys.attempt(ctx.puzzle, 'memory', ctx.userId);
  const id =
    typeof listenId === 'string' && listenId.length <= 64
      ? listenId
      : undefined;
  return withAttempt(kv, ctx, 'memory', async () => {
    const attempt = await readJson(kv, key, isAttempt);
    if (!attempt || attempt.playing)
      return fail(400, 'You’ve finished listening. Time to play!');
    if (id && attempt.lastListen === id)
      return ok({ listens: attempt.listens });
    if (attempt.listens >= MEMORY_LISTENS)
      return fail(400, 'That was your last listen. Time to play!');
    const listens = attempt.listens + 1;
    await rewriteJson(
      kv,
      key,
      { ...attempt, listens, ...(id ? { lastListen: id } : {}) },
      ATTEMPT_TTL
    );
    return ok({ listens });
  });
};

/** Ends listening and starts the clock. From now on, every key press counts. */
export const readyMemory = async (
  kv: Kv,
  ctx: DailyCtx,
  now: number = Date.now()
): Promise<Outcome<MemoryState>> => {
  if (!puzzleIsOpen(ctx.puzzle, ctx.today, true)) return fail(400, PUZZLE_OVER);
  const key = keys.attempt(ctx.puzzle, 'memory', ctx.userId);
  return withAttempt(kv, ctx, 'memory', async () => {
    const attempt = await readJson(kv, key, isAttempt);
    if (attempt && !attempt.playing) {
      await rewriteJson(
        kv,
        key,
        { ...attempt, playing: true, playingAt: now },
        ATTEMPT_TTL
      );
    }
    return ok(await memoryState(kv, ctx.puzzle, ctx.today, ctx.userId));
  });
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
  if (!puzzleIsOpen(ctx.puzzle, ctx.today, true)) return fail(400, PUZZLE_OVER);
  const key = keys.attempt(ctx.puzzle, 'memory', ctx.userId);
  return withAttempt(kv, ctx, 'memory', async () => {
    const attempt = await readJson(kv, key, isAttempt);
    if (!attempt || !attempt.playing)
      return fail(400, 'It isn’t your turn to play yet.');
    const played = attempt.played ?? [];
    if (
      index !== played.length ||
      played.length >= MEMORY_LENGTH ||
      typeof midi !== 'number' ||
      !isOnKeyboard(midi)
    )
      return ok({ saved: played.length });
    await rewriteJson(
      kv,
      key,
      { ...attempt, played: [...played, midi] },
      ATTEMPT_TTL
    );
    return ok({ saved: played.length + 1 });
  });
};

/** Adds a finished game to the player's points, streak and leaderboards, once. */
export const countMemory = (
  kv: Kv,
  userId: string,
  result: MemoryResult
): Promise<void> =>
  recordGame(
    kv,
    userId,
    'memory',
    result.puzzle,
    result.points,
    result.seconds
  );

/**
 * Marks the attempt. Notes already saved press by press win over what the browser sends,
 * and marks and points are always worked out here. Only one result per player per puzzle.
 */
export const submitMemory = async (
  kv: Kv,
  ctx: DailyCtx,
  playedInput: unknown,
  now: number = Date.now()
): Promise<Outcome<{ memory: MemoryState; stats: UserStats }>> => {
  const { userId, today, puzzle } = ctx;
  if (!puzzleIsOpen(puzzle, today, true)) return fail(400, PUZZLE_OVER);
  const attemptKey = keys.attempt(puzzle, 'memory', userId);

  return withAttempt(kv, ctx, 'memory', async () => {
    const finish = async (result: MemoryResult) => {
      // Also on a repeat submit: the first one may have failed before it counted.
      if (!ctx.guest) await countMemory(kv, userId, result);
      return ok({
        memory: await memoryState(kv, puzzle, today, userId),
        stats: await getStats(kv, userId, today),
      });
    };

    const current = await memoryState(kv, puzzle, today, userId);
    if (current.status === 'done') return finish(current.result);
    if (current.status !== 'playing')
      return fail(400, 'Listen to today’s melody first.');

    const { melody } = current;
    const sent = readPlayed(playedInput, melody.notes.length);
    if (!sent) return fail(400, `Play all ${melody.notes.length} notes first.`);
    const saved = current.played.slice(0, sent.length);
    const played = [...saved, ...sent.slice(saved.length)];

    const attempt = await readJson(kv, attemptKey, isAttempt);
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
      ...(attempt?.playingAt === undefined
        ? {}
        : { seconds: Math.max(0, (now - attempt.playingAt) / 1000) }),
      commented: false,
    };
    await writeJson(
      kv,
      keys.result(puzzle, 'memory', userId),
      result,
      resultTtl(ctx)
    );
    await kv.del(attemptKey);
    return finish(result);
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
  const saved = await readGame(
    kv,
    puzzle,
    'tuning',
    userId,
    isTuningResult,
    isTuningAttempt
  );
  const day = tuningPuzzle(saved.salt, puzzle);
  if (userId && saved.result)
    return {
      status: 'done',
      result: saved.result,
      puzzle: day,
      standing: await standingFor(kv, puzzle, 'tuning', userId),
    };
  // Like Memory, a game started just before midnight UTC can still be finished afterwards.
  const attempt = puzzle >= today - 1 ? saved.attempt : undefined;
  if (attempt) {
    return {
      status: 'playing',
      puzzle: day,
      settings: cleanTuningSettings(attempt.settings),
      elapsedMs: Math.max(0, now - attempt.startedAt),
    };
  }
  if (puzzle < today) return { status: 'missed', puzzle: day };
  return { status: saved.closed ? 'deleted' : 'new' };
};

/**
 * Starts Tuning: locks hard mode, opens the case and starts the clock.
 * If it's already started or finished (even if that was deleted), nothing changes.
 */
export const startTuning = async (
  kv: Kv,
  ctx: DailyCtx,
  settingsInput: unknown,
  now: number = Date.now()
): Promise<Outcome<TuningState>> => {
  const { userId, puzzle, today } = ctx;
  if (!puzzleIsOpen(puzzle, today, false)) return fail(400, PUZZLE_OVER);
  return withAttempt(kv, ctx, 'tuning', async () => {
    const current = await tuningState(kv, puzzle, today, userId, now);
    if (current.status !== 'new') return ok(current);
    const settings = cleanTuningSettings(settingsInput);
    await writeJson(
      kv,
      keys.attempt(puzzle, 'tuning', userId),
      { settings, startedAt: now },
      ATTEMPT_TTL
    );
    if (!ctx.guest) await saveTuningSettings(kv, userId, settings);
    return ok(await tuningState(kv, puzzle, today, userId, now));
  });
};

/** Adds a finished game to the player's points, streak and leaderboards, once. */
export const countTuning = (
  kv: Kv,
  userId: string,
  { puzzle, grade }: TuningResult
): Promise<void> =>
  recordGame(kv, userId, 'tuning', puzzle, grade.points, grade.seconds);

/** Stops the clock and marks each string. Only one result per player per puzzle. */
export const submitTuning = async (
  kv: Kv,
  ctx: DailyCtx,
  centsInput: unknown,
  now: number = Date.now()
): Promise<Outcome<{ tuning: TuningState; stats: UserStats }>> => {
  const { userId, puzzle, today } = ctx;
  if (!puzzleIsOpen(puzzle, today, true)) return fail(400, PUZZLE_OVER);

  return withAttempt(kv, ctx, 'tuning', async () => {
    const finish = async (result: TuningResult) => {
      // Also on a repeat submit: the first one may have failed before it counted.
      if (!ctx.guest) await countTuning(kv, userId, result);
      return ok({
        tuning: await tuningState(kv, puzzle, today, userId, now),
        stats: await getStats(kv, userId, today),
      });
    };

    const current = await tuningState(kv, puzzle, today, userId, now);
    if (current.status === 'done') return finish(current.result);
    if (current.status !== 'playing')
      return fail(400, 'Open today’s case first.');
    const cents = readCents(centsInput, current.puzzle.strings.length);
    if (!cents) return fail(400, 'That tuning didn’t come through. Try again.');

    const { instrument, tuning } = current.puzzle;
    const result: TuningResult = {
      puzzle,
      instrument: instrument.id,
      tuning: tuningTitle(instrument, tuning),
      settings: current.settings,
      grade: gradeTuning(cents, current.elapsedMs / 1000, current.settings),
      commented: false,
    };
    await writeJson(
      kv,
      keys.result(puzzle, 'tuning', userId),
      result,
      resultTtl(ctx)
    );
    await kv.del(keys.attempt(puzzle, 'tuning', userId));
    return finish(result);
  });
};

// ---------- Comment ----------

/** Shown when Reddit refuses the player's comment; nothing is marked as shared. */
export const COMMENT_FAILED_MESSAGE =
  'Reddit didn’t take the comment. Try again in a moment.';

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
  if (!isMode(mode)) return fail(400, 'You can share Memory or Tuning.');
  const key = keys.result(puzzle, mode, userId);
  const finished = await finishedGame(kv, key, mode, number);
  if (!finished) return fail(400, 'Finish the puzzle first, then share it.');
  if (finished.result.commented)
    return fail(400, 'You’ve already shared this one.');
  if (textInput !== undefined && typeof textInput !== 'string')
    return fail(400, 'Comments can only be text.');
  const text = typeof textInput === 'string' ? textInput : '';
  if (text.length > COMMENT_MAX_LENGTH)
    return fail(
      400,
      `That’s too long. Keep it to ${COMMENT_MAX_LENGTH} characters.`
    );

  const release = await tryLock(kv, `${key}:comment-lock`);
  if (!release) return fail(409, 'Your comment is already on its way.');
  try {
    // Another tab may have shared it since the first check.
    const latest = await finishedGame(kv, key, mode, number);
    if (latest?.result.commented)
      return fail(400, 'You’ve already shared this one.');

    let comment: { permalink?: string | undefined };
    try {
      comment = await post(
        buildComment(text, finished.line),
        text.trim() === ''
      );
    } catch (error) {
      // Reddit refused (no comment permission, rate limit, locked post, outage).
      console.error(`Comment for puzzle ${puzzle} failed:`, error);
      return fail(502, COMMENT_FAILED_MESSAGE);
    }
    try {
      await rewriteJson(
        kv,
        key,
        { ...finished.result, commented: true },
        PUZZLE_DATA_TTL
      );
    } catch (error) {
      // The comment is up, so say so. An error here would only get it posted twice.
      console.error(`Marking puzzle ${puzzle} as shared failed:`, error);
    }
    return ok({
      url: comment.permalink
        ? `https://www.reddit.com${comment.permalink}`
        : null,
    });
  } finally {
    await release();
  }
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
  const save = () => writeJson(kv, keys.zenRun(userId), run, ZEN_RUN_TTL);
  // Not while a phrase of the last run is being marked: that would bring the old run back.
  await withLock(kv, `${keys.zenRun(userId)}:lock`, save);
  const stats = await getStats(kv, userId, today);
  return {
    seed: run.seed,
    lives: run.lives,
    score: 0,
    index: 0,
    best: stats.zenBest,
  };
};

/** Marks one phrase. A phrase sent twice is marked once, and gets the same reply both times. */
export const zenPhrase = async (
  kv: Kv,
  userId: string,
  index: unknown,
  playedInput: unknown,
  /** Logged out: the run works the same, but no best score is kept. */
  guest = false
): Promise<Outcome<ZenPhraseResponse>> => {
  const key = keys.zenRun(userId);
  const outcome = await withLock(
    kv,
    `${key}:lock`,
    async (): Promise<Outcome<ZenPhraseResponse>> => {
      const run = await readJson(kv, key, isZenRun);
      if (!run) return fail(400, 'That run has ended. Start a new one.');
      if (run.last && index === run.last.index) return ok(run.last.reply);
      if (index !== run.index || run.lives <= 0)
        return fail(400, 'This run moved on in another tab. Start a new one.');

      const melody = zenMelody(run.seed, run.index);
      const played = readPlayed(playedInput, melody.notes.length);
      if (!played)
        return fail(400, `Play all ${melody.notes.length} notes first.`);

      const grade = gradeAttempt(
        melody.notes.map((n) => n.midi),
        played
      );
      const points = pointsFor(
        grade.fraction,
        multiplier(cleanSettings(run.settings))
      );
      const step = advanceZen(run, grade.accuracy, points);
      // Only the best run is kept: the score is saved whenever it beats the best so far.
      const { best, newBest } = guest
        ? { best: step.score, newBest: false }
        : await recordZen(kv, userId, step.score);
      const reply: ZenPhraseResponse = {
        marks: grade.marks,
        accuracy: grade.accuracy,
        points,
        score: step.score,
        lives: step.lives,
        lostLife: step.lostLife,
        gameOver: step.gameOver,
        nextIndex: step.index,
        best,
        newBest,
      };
      const next: ZenRun = {
        ...run,
        index: step.index,
        score: step.score,
        lives: step.lives,
        last: { index: run.index, reply },
      };
      await writeJson(kv, key, next, ZEN_RUN_TTL);
      return ok(reply);
    }
  );
  return outcome ?? fail(409, 'Still marking that phrase. Try again.');
};

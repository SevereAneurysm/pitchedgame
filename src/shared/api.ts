// Request and response shapes shared by the browser and the server.

import type { Mark, Settings } from './game.ts';
import type { Melody } from './melody.ts';
import type {
  InstrumentId,
  TuningGrade,
  TuningPuzzle,
  TuningSettings,
} from './tuning.ts';

/** The two daily games. */
export type Mode = 'memory' | 'tuning';

export type UserStats = {
  /** Lifetime points from both daily games. */
  points: number;
  /** Daily games finished (a day with both counts twice). */
  played: number;
  /** Days in a row with at least one daily game finished, counting today or yesterday. */
  streak: number;
  bestStreak: number;
  /** Best Zen run. */
  zenBest: number;
};

export type MemoryResult = {
  puzzle: number;
  played: number[];
  marks: Mark[];
  points: number;
  accuracy: number;
  multiplier: number;
  settings: Settings;
  commented: boolean;
};

export type MemoryState =
  /** Not started yet. Settings can still change. */
  | { status: 'new' }
  /** Settings locked; listening (up to 3 times). */
  | { status: 'listening'; settings: Settings; listens: number; melody: Melody }
  /** Listening is over; every key press now counts. */
  | { status: 'playing'; settings: Settings; melody: Melody; played: number[] }
  | { status: 'done'; result: MemoryResult; melody: Melody }
  /** An earlier puzzle that this player didn't play. */
  | { status: 'missed'; melody: Melody };

export type TuningResult = {
  puzzle: number;
  instrument: InstrumentId;
  /** e.g. "Viola", or "Bass guitar in Drop D". */
  tuning: string;
  settings: TuningSettings;
  grade: TuningGrade;
  commented: boolean;
};

export type TuningState =
  /** The case is still closed. Hard mode can still change. */
  | { status: 'new' }
  | {
      status: 'playing';
      puzzle: TuningPuzzle;
      settings: TuningSettings;
      /** How long the clock has been running, as of this response. */
      elapsedMs: number;
    }
  | {
      status: 'done';
      result: TuningResult;
      puzzle: TuningPuzzle;
      /** Share of the other players today that this score beats (0..1), when there are any. */
      percentile: number | null;
    }
  /** An earlier puzzle that this player didn't play. */
  | { status: 'missed'; puzzle: TuningPuzzle };

export type InitResponse = {
  type: 'init';
  /** The puzzle this post belongs to (internal number; use for dates). */
  puzzle: number;
  /** "Pitched #number", the same in every subreddit. Null before launch (a preview). */
  number: number | null;
  /** Today's puzzle number. */
  today: number;
  /** Link to today's post, when this post is an older puzzle. */
  todayUrl: string | null;
  loggedIn: boolean;
  /** The subreddit this post is in, without the r/. */
  subreddit: string;
  /** Whether the player has already joined it with Pitched's Join button. */
  joined: boolean;
  /**
   * Streak reminders. `available` is false until Reddit approves Pitched for push notifications
   * (the `reminders` app setting) and for logged-out players. `on` is Reddit's own record.
   */
  reminders: { available: boolean; on: boolean };
  /** For Memory and Zen. */
  settings: Settings;
  tuningSettings: TuningSettings;
  stats: UserStats;
  memory: MemoryState;
  tuning: TuningState;
};

export type MemoryStateResponse = { memory: MemoryState };
export type ListenResponse = { listens: number };
export type PressResponse = { saved: number };

export type SubmitRequest = { played: number[] };
export type SubmitResponse = { memory: MemoryState; stats: UserStats };

export type TuningResponse = { tuning: TuningState };
export type TuningSubmitRequest = { cents: number[] };
export type TuningSubmitResponse = { tuning: TuningState; stats: UserStats };

export type CommentRequest = { mode: Mode; text: string };
export type CommentResponse = { url: string | null };

export type SettingsRequest = { settings: Settings };
export type SettingsResponse = { settings: Settings };
export type TuningSettingsRequest = { settings: TuningSettings };
export type TuningSettingsResponse = { settings: TuningSettings };

export type JoinResponse = { joined: true };

export type LeaderboardEntry = {
  rank: number;
  username: string;
  score: number;
  me: boolean;
};
export type LeaderboardResponse = {
  puzzle: number;
  /** "Pitched #number", or null before launch (a preview). */
  number: number | null;
  /** How many have finished each of this puzzle's games. */
  players: Record<Mode, number>;
  memory: LeaderboardEntry[];
  tuning: LeaderboardEntry[];
  allTime: LeaderboardEntry[];
  zen: LeaderboardEntry[];
};

export type ZenStartRequest = { settings: Settings };
export type ZenStartResponse = {
  seed: string;
  lives: number;
  score: number;
  index: number;
  best: number;
};

export type ZenPhraseRequest = { index: number; played: number[] };
export type ZenPhraseResponse = {
  marks: Mark[];
  accuracy: number;
  points: number;
  score: number;
  lives: number;
  lostLife: boolean;
  gameOver: boolean;
  nextIndex: number;
  best: number;
  newBest: boolean;
};

export type ErrorResponse = { status: 'error'; message: string };

/** After turning streak reminders on or off. */
export type RemindersResponse = { on: boolean };

/** After logging in: how many games played logged out were moved to the account. */
export type ClaimResponse = { moved: number };

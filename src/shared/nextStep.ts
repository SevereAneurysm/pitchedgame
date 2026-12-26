// The one thing a finished game suggests doing next. There's a single main button on that screen,
// so this decides what it's for.

export type NextStep =
  /** Logged out: keep this game and start a streak. */
  | 'log-in'
  /** The day's other game is still to play. */
  | 'other-game'
  /** This is an old post. */
  | 'today'
  | 'join'
  | 'remind'
  /** All done: come back tomorrow. */
  | 'none';

export type NextStepInput = {
  loggedIn: boolean;
  /** This puzzle, by day. */
  puzzle: number;
  today: number;
  /** Whether this player finished this game (not just missed it). */
  finished: boolean;
  /** Whether the other game can still be played or finished. */
  otherOpen: boolean;
  /** Whether today's post is up, for a link from an old one. */
  todayPosted: boolean;
  joined: boolean;
  /** Reminders are on offer and still off. */
  canRemind: boolean;
};

export const nextStep = (s: NextStepInput): NextStep => {
  // Logged-out games are only kept until the day after (see server/core/guests.ts).
  if (!s.loggedIn && s.finished && s.puzzle >= s.today - 1) return 'log-in';
  if (s.otherOpen) return 'other-game';
  if (s.puzzle !== s.today) return s.todayPosted ? 'today' : 'none';
  if (!s.loggedIn) return 'none';
  if (!s.joined) return 'join';
  return s.canRemind ? 'remind' : 'none';
};

// Day streaks. Pure functions so the rules can be tested without Redis.

export type StreakState = {
  /** The highest puzzle number finished (0 if none). */
  lastDay: number;
  streak: number;
  bestStreak: number;
};

/**
 * The streak after finishing `puzzle`.
 * Finishing the next puzzle in a row adds one; a gap starts again at 1.
 * A puzzle finished late (an attempt started before 00:00 UTC, finished after
 * a later puzzle) never moves the streak backwards.
 */
export const nextStreak = (prev: StreakState, puzzle: number): StreakState => {
  if (puzzle <= prev.lastDay) return prev;
  const streak = prev.lastDay === puzzle - 1 ? prev.streak + 1 : 1;
  return {
    lastDay: puzzle,
    streak,
    bestStreak: Math.max(streak, prev.bestStreak),
  };
};

/** The streak shown today: it survives until the end of the day after your last game. */
export const currentStreak = (s: StreakState, today: number): number =>
  s.lastDay >= today - 1 ? s.streak : 0;

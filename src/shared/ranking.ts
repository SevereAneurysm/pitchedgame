// The order of a daily leaderboard: most points first, and the faster player wins a tie.
//
// Redis sorts by one number, so both go into it: points before the decimal point, speed after it.
// A whole number means no time was kept, and it ranks below everyone with the same points.

/** The longest a game can take: an attempt is deleted after two days. */
const SLOWEST_SECONDS = 2 * 24 * 60 * 60;
/** Keeps the speed part clear of both whole numbers. */
const EDGE = 0.0005;

export const rankScore = (points: number, seconds?: number): number => {
  if (seconds === undefined || !Number.isFinite(seconds)) return points;
  const slow = Math.min(1, Math.max(0, seconds / SLOWEST_SECONDS));
  return points + EDGE + (1 - slow) * (1 - 2 * EDGE);
};

export const readRankScore = (
  score: number
): { points: number; seconds: number | null } => {
  const points = Math.floor(score);
  const speed = score - points;
  if (speed < EDGE / 2) return { points, seconds: null };
  const slow = 1 - (speed - EDGE) / (1 - 2 * EDGE);
  return { points, seconds: Math.max(0, slow * SLOWEST_SECONDS) };
};

/** How many players a leaderboard shows. Yours comes after them if you're further down. */
export const TOP_PLAYERS = 10;

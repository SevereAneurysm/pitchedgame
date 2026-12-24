// Daily puzzle numbers. A new Pitched starts at 00:00 UTC (10:30 am in Adelaide).

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Puzzles are counted internally from 16 December 2026 (UTC). This internal number is what
 * the game stores things under, so don't change it.
 * What players see is counted from launch day, the same in every subreddit: see `displayNumber`.
 */
export const FIRST_PUZZLE_UTC = Date.UTC(2026, 11, 16);

/** The puzzle of launch day (Pitched #1), or undefined while no launch date is set. */
export type Launch = number | undefined;

/** The number players see: launch day is #1. Null before launch, when it's a preview. */
export const displayNumber = (puzzle: number, launch: Launch): number | null =>
  launch === undefined || puzzle < launch ? null : puzzle - launch + 1;

/** "Pitched #12", or "Pitched preview" before launch. */
export const puzzleName = (number: number | null): string =>
  number === null ? 'Pitched preview' : `Pitched #${number}`;

export const puzzleNumber = (now: number = Date.now()): number =>
  Math.floor((now - FIRST_PUZZLE_UTC) / DAY_MS) + 1;

export const puzzleDate = (puzzle: number): Date =>
  new Date(FIRST_PUZZLE_UTC + (puzzle - 1) * DAY_MS);

export const msUntilNextPuzzle = (now: number = Date.now()): number =>
  DAY_MS - ((((now - FIRST_PUZZLE_UTC) % DAY_MS) + DAY_MS) % DAY_MS);

/** Reads a launch date like "2027-01-05" (UTC). Undefined if it isn't a real date in that form. */
export const parseLaunchDate = (text: string): Launch => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (!match) return undefined;
  const [year, month, day] = match.slice(1).map(Number);
  if (year === undefined || month === undefined || day === undefined)
    return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  // 31 February would quietly become 3 March.
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    return undefined;
  return puzzleNumber(date.getTime());
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** e.g. "17 December 2026" */
export const puzzleDateLabel = (puzzle: number): string => {
  const d = puzzleDate(puzzle);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ''} ${d.getUTCFullYear()}`;
};

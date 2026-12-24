// Small, deterministic random number tools.
// The same seed always gives the same numbers, on the server and in the browser,
// which is how everyone gets the same daily puzzles.

export type Rng = {
  /** A number in [0, 1). */
  next: () => number;
  /** An integer in [0, max). */
  int: (max: number) => number;
  /** One item from a non-empty list. */
  pick: <T>(items: readonly T[]) => T;
  /** One item, chosen in proportion to its weight. Returns undefined if every weight is 0. */
  weighted: <T>(
    items: readonly { value: T; weight: number }[]
  ) => T | undefined;
};

/** Turns any string into a 32-bit seed (FNV-1a). */
export const hashString = (text: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

/** Mulberry32: tiny, fast, good enough for music. */
export const createRng = (seed: string): Rng => {
  let state = hashString(seed);
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (max: number): number => Math.floor(next() * max);
  const pick = <T>(items: readonly T[]): T => {
    const item = items[int(items.length)];
    if (item === undefined) throw new Error('pick() needs a non-empty list');
    return item;
  };
  const weighted = <T>(
    items: readonly { value: T; weight: number }[]
  ): T | undefined => {
    const total = items.reduce(
      (sum, item) => sum + Math.max(0, item.weight),
      0
    );
    if (total <= 0) return undefined;
    let roll = next() * total;
    for (const item of items) {
      roll -= Math.max(0, item.weight);
      if (roll < 0) return item.value;
    }
    return items[items.length - 1]?.value;
  };
  return { next, int, pick, weighted };
};

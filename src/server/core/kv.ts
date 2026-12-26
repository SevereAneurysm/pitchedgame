// The slice of Devvit's Redis client that Pitched uses.
// Server code takes a `Kv` instead of importing `redis` directly, so the game logic
// can be tested against an in-memory fake (see src/server/tests/fakeKv.ts).
// Devvit's `redis` object satisfies this type as-is.

export type Kv = {
  get(key: string): Promise<string | undefined>;
  mGet(keys: string[]): Promise<(string | null)[]>;
  set(
    key: string,
    value: string,
    options?: { nx?: boolean; expiration?: Date }
  ): Promise<string>;
  del(...keys: string[]): Promise<void>;
  incrBy(key: string, value: number): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  /**
   * Documented as Unix seconds when the key expires, but Devvit returns seconds remaining.
   * Negative if it has no expiry or doesn't exist. Read it through `keyExpiresAt` in store.ts.
   */
  expireTime(key: string): Promise<number>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<number>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  zAdd(
    key: string,
    ...members: { member: string; score: number }[]
  ): Promise<number>;
  zRem(key: string, members: string[]): Promise<number>;
  zScore(key: string, member: string): Promise<number | undefined>;
  /** 0 for the lowest score. */
  zRank(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  /** By score, Devvit returns at most 1,000 members unless `limit` says otherwise. */
  zRange(
    key: string,
    start: number,
    stop: number,
    options?:
      | { by: 'rank'; reverse?: boolean }
      | { by: 'score'; limit?: { offset: number; count: number } }
  ): Promise<{ member: string; score: number }[]>;
};

/** The same store with every key moved under `prefix`, so two sets of data can't mix. */
export const withPrefix = (kv: Kv, prefix: string): Kv => {
  const at = (key: string) => prefix + key;
  return {
    get: (key) => kv.get(at(key)),
    mGet: (keys) => kv.mGet(keys.map(at)),
    set: (key, value, options) => kv.set(at(key), value, options),
    del: (...keys) => kv.del(...keys.map(at)),
    incrBy: (key, value) => kv.incrBy(at(key), value),
    expire: (key, seconds) => kv.expire(at(key), seconds),
    expireTime: (key) => kv.expireTime(at(key)),
    hGet: (key, field) => kv.hGet(at(key), field),
    hGetAll: (key) => kv.hGetAll(at(key)),
    hSet: (key, fieldValues) => kv.hSet(at(key), fieldValues),
    hIncrBy: (key, field, value) => kv.hIncrBy(at(key), field, value),
    zAdd: (key, ...members) => kv.zAdd(at(key), ...members),
    zRem: (key, members) => kv.zRem(at(key), members),
    zScore: (key, member) => kv.zScore(at(key), member),
    zRank: (key, member) => kv.zRank(at(key), member),
    zCard: (key) => kv.zCard(at(key)),
    zRange: (key, start, stop, options) =>
      kv.zRange(at(key), start, stop, options),
  };
};

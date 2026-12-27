// An in-memory stand-in for Devvit's Redis, covering the `Kv` slice Pitched uses.
// Each call yields to the event loop first, so Promise.all in tests interleaves
// requests the way concurrent server calls would.

import type { Kv } from '../core/kv.ts';

type Entry =
  | { kind: 'string'; value: string }
  | { kind: 'hash'; value: Map<string, string> }
  | { kind: 'zset'; value: Map<string, number> };

export type FakeKv = Kv & {
  /** Every live key. */
  keys: () => string[];
  /** Milliseconds since epoch when the key expires, or undefined if it never does. */
  expiresAt: (key: string) => number | undefined;
};

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

export type FakeKvOptions = {
  /**
   * What `expireTime` returns: 'remaining' seconds (what Devvit does on Reddit, the default)
   * or a Unix 'timestamp' in seconds (what Devvit's docs and real Redis say).
   */
  expireTime?: 'remaining' | 'timestamp';
};

export const createFakeKv = (options: FakeKvOptions = {}): FakeKv => {
  const expireTimeStyle = options.expireTime ?? 'remaining';
  const data = new Map<string, Entry>();
  const expiry = new Map<string, number>();

  const live = (key: string): Entry | undefined => {
    const at = expiry.get(key);
    if (at !== undefined && at <= Date.now()) {
      data.delete(key);
      expiry.delete(key);
    }
    return data.get(key);
  };

  const hash = (key: string): Map<string, string> => {
    const entry = live(key);
    if (entry?.kind === 'hash') return entry.value;
    const value = new Map<string, string>();
    data.set(key, { kind: 'hash', value });
    return value;
  };

  const zset = (key: string): Map<string, number> => {
    const entry = live(key);
    if (entry?.kind === 'zset') return entry.value;
    const value = new Map<string, number>();
    data.set(key, { kind: 'zset', value });
    return value;
  };

  /** Lowest score first, and by name when scores are level, like Redis. */
  const sorted = (key: string): { member: string; score: number }[] => {
    const entry = live(key);
    if (entry?.kind !== 'zset') return [];
    return [...entry.value.entries()]
      .map(([member, score]) => ({ member, score }))
      .sort(
        (a, b) =>
          a.score - b.score ||
          (a.member < b.member ? -1 : a.member > b.member ? 1 : 0)
      );
  };

  return {
    async get(key) {
      await tick();
      const entry = live(key);
      return entry?.kind === 'string' ? entry.value : undefined;
    },
    async mGet(keys) {
      await tick();
      return keys.map((key) => {
        const entry = live(key);
        return entry?.kind === 'string' ? entry.value : null;
      });
    },
    async set(key, value, options) {
      await tick();
      if (options?.nx && live(key)) return '';
      data.set(key, { kind: 'string', value });
      if (options?.expiration) {
        // Like Devvit: the date becomes whole seconds from now, at least 1.
        const seconds = Math.max(
          1,
          Math.floor((options.expiration.getTime() - Date.now()) / 1000)
        );
        expiry.set(key, Date.now() + seconds * 1000);
      } else expiry.delete(key);
      return 'OK';
    },
    async del(...keys) {
      await tick();
      for (const key of keys) {
        data.delete(key);
        expiry.delete(key);
      }
    },
    async incrBy(key, by) {
      await tick();
      const entry = live(key);
      const next =
        (entry?.kind === 'string' ? Number.parseInt(entry.value, 10) : 0) + by;
      data.set(key, { kind: 'string', value: String(next) });
      return next;
    },
    async expire(key, seconds) {
      await tick();
      if (live(key)) expiry.set(key, Date.now() + seconds * 1000);
    },
    async expireTime(key) {
      await tick();
      if (!live(key)) return -2;
      const at = expiry.get(key);
      if (at === undefined) return -1;
      return expireTimeStyle === 'timestamp'
        ? Math.floor(at / 1000)
        : Math.max(0, Math.ceil((at - Date.now()) / 1000));
    },
    async hGet(key, field) {
      await tick();
      const entry = live(key);
      return entry?.kind === 'hash' ? entry.value.get(field) : undefined;
    },
    async hGetAll(key) {
      await tick();
      const entry = live(key);
      return entry?.kind === 'hash' ? Object.fromEntries(entry.value) : {};
    },
    async hSet(key, fieldValues) {
      await tick();
      const h = hash(key);
      let added = 0;
      for (const [field, value] of Object.entries(fieldValues)) {
        if (!h.has(field)) added++;
        h.set(field, value);
      }
      return added;
    },
    async hIncrBy(key, field, by) {
      await tick();
      const h = hash(key);
      const next = Number.parseInt(h.get(field) ?? '0', 10) + by;
      h.set(field, String(next));
      return next;
    },
    async zAdd(key, ...members) {
      await tick();
      const z = zset(key);
      let added = 0;
      for (const { member, score } of members) {
        if (!z.has(member)) added++;
        z.set(member, score);
      }
      return added;
    },
    async zRem(key, members) {
      await tick();
      const entry = live(key);
      if (entry?.kind !== 'zset') return 0;
      let removed = 0;
      for (const m of members) if (entry.value.delete(m)) removed++;
      return removed;
    },
    async zScore(key, member) {
      await tick();
      const entry = live(key);
      return entry?.kind === 'zset' ? entry.value.get(member) : undefined;
    },
    async zRank(key, member) {
      await tick();
      const at = sorted(key).findIndex((r) => r.member === member);
      return at < 0 ? undefined : at;
    },
    async zCard(key) {
      await tick();
      const entry = live(key);
      return entry?.kind === 'zset' ? entry.value.size : 0;
    },
    async zRange(key, start, stop, options) {
      await tick();
      const rows = sorted(key);
      if (options?.by === 'score') {
        // Like Devvit: by score, 1,000 rows at most unless asked for more.
        const { offset, count } = options.limit ?? { offset: 0, count: 1000 };
        return rows
          .filter((r) => r.score >= start && r.score <= stop)
          .slice(offset, offset + count);
      }
      if (options?.reverse) rows.reverse();
      const end = stop < 0 ? rows.length + stop : stop;
      return rows.slice(start, end + 1);
    },
    keys: () => [...data.keys()].filter((key) => live(key) !== undefined),
    expiresAt: (key) => (live(key) ? expiry.get(key) : undefined),
  };
};

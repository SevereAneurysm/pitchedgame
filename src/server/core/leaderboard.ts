// Reading a leaderboard: the top players, and where one player is if they're further down.

import { readRankScore } from '../../shared/ranking.ts';
import type { Kv } from './kv.ts';

export type BoardRow = {
  userId: string;
  rank: number;
  score: number;
  seconds: number | null;
};

export const TOP = 10;

export const readBoard = async (
  kv: Kv,
  key: string,
  /** Daily boards also keep how long each game took. */
  timed: boolean,
  userId: string | undefined
): Promise<{ players: number; rows: BoardRow[] }> => {
  const toRow = (member: string, raw: number, rank: number): BoardRow => {
    const { points, seconds } = timed
      ? readRankScore(raw)
      : { points: raw, seconds: null };
    return { userId: member, rank, score: points, seconds };
  };

  const [players, top] = await Promise.all([
    kv.zCard(key),
    kv.zRange(key, 0, TOP - 1, { by: 'rank', reverse: true }),
  ]);
  const rows = top.map((r, i) => toRow(r.member, r.score, i + 1));
  if (!userId || rows.length < TOP || rows.some((r) => r.userId === userId))
    return { players, rows };

  const [below, score] = await Promise.all([
    kv.zRank(key, userId),
    kv.zScore(key, userId),
  ]);
  if (below === undefined || score === undefined) return { players, rows };
  // New scores can arrive between the reads, so never put them inside the top 10 twice.
  const rank = Math.max(TOP + 1, players - below);
  return { players, rows: [...rows, toRow(userId, score, rank)] };
};

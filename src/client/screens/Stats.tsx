import { useEffect, useState } from 'react';
import type {
  LeaderboardEntry,
  LeaderboardResponse,
  UserStats,
} from '../../shared/api';
import { puzzleName } from '../../shared/daily';
import { formatPoints } from '../../shared/game';
import { errorText, request } from '../lib/api';

type Board = 'memory' | 'tuning' | 'allTime' | 'zen';

const BOARDS: { key: Board; label: string }[] = [
  { key: 'memory', label: 'Memory' },
  { key: 'tuning', label: 'Tuning' },
  { key: 'allTime', label: 'All time' },
  { key: 'zen', label: 'Zen' },
];

export const Stats = ({
  stats,
  loggedIn,
}: {
  stats: UserStats;
  loggedIn: boolean;
}) => {
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [board, setBoard] = useState<Board>('memory');

  useEffect(() => {
    request<LeaderboardResponse>('/api/leaderboard')
      .then(setData)
      .catch((e: unknown) => setError(errorText(e)));
  }, []);

  const rows: LeaderboardEntry[] = data ? data[board] : [];

  return (
    <div className="flex-1 overflow-y-auto px-4 pt-3 pb-6">
      <h1 className="display text-2xl mb-3">Your stats</h1>
      {loggedIn ? (
        <div className="stat-grid mb-6">
          <Stat value={formatPoints(stats.points)} label="Lifetime points" />
          <Stat value={String(stats.played)} label="Games played" />
          <Stat value={formatPoints(stats.zenBest)} label="Best Zen run" />
          <Stat value={String(stats.streak)} label="Day streak" />
          <Stat value={String(stats.bestStreak)} label="Best streak" />
        </div>
      ) : (
        <p className="muted mb-6">Log in to Reddit to keep stats.</p>
      )}

      <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
        <h2 className="display text-xl">Leaderboard</h2>
        <div className="tabs" role="tablist" aria-label="Leaderboards">
          {BOARDS.map((b) => (
            <button
              key={b.key}
              type="button"
              role="tab"
              className="tab"
              aria-selected={board === b.key}
              onClick={() => setBoard(b.key)}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>
      {(board === 'memory' || board === 'tuning') && data && (
        <p className="muted text-sm mb-1">
          {data.players[board] === 1
            ? '1 player'
            : `${data.players[board]} players`}{' '}
          on {puzzleName(data.number)} so far.
        </p>
      )}
      {data && data.number === null && (
        <p className="muted text-sm mb-1">
          Preview scores don’t count. Everyone starts from zero on launch day.
        </p>
      )}
      {error && <p style={{ color: 'var(--red)' }}>{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && rows.length === 0 && (
        <p className="muted py-3">No scores yet. Yours could be the first.</p>
      )}
      <ol>
        {rows.map((row) => (
          <li key={row.rank} className="board-row" data-me={row.me}>
            <span className="muted">{row.rank}</span>
            <span className="truncate">u/{row.username}</span>
            <span className="font-semibold tabular-nums">
              {formatPoints(row.score)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
};

const Stat = ({ value, label }: { value: string; label: string }) => (
  <div className="stat">
    <div className="stat-value">{value}</div>
    <div className="stat-label">{label}</div>
  </div>
);

import { useEffect, useState } from 'react';
import type {
  Board,
  LeaderboardEntry,
  LeaderboardResponse,
  UserStats,
} from '../../shared/api';
import { puzzleName } from '../../shared/daily';
import { TOP_PLAYERS } from '../../shared/ranking';
import { formatPoints } from '../../shared/game';
import { formatClock } from '../../shared/pitch';
import { logIn } from '../lib/login';
import { errorText, requestSafely } from '../lib/api';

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
    requestSafely<LeaderboardResponse>('/api/leaderboard')
      .then(setData)
      .catch((e: unknown) => setError(errorText(e)));
  }, []);

  const rows: LeaderboardEntry[] = data ? data.boards[board] : [];

  return (
    <div className="flex-1 overflow-y-auto px-4 pt-3 pb-6 w-full">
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
        <div className="panel mb-6 flex items-center justify-between gap-3">
          <p className="muted text-sm">
            Log in to keep a streak and get on the leaderboard.
          </p>
          <button type="button" className="btn btn-primary" onClick={logIn}>
            Log in
          </button>
        </div>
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
            ? '1 player has'
            : `${formatPoints(data.players[board])} players have`}{' '}
          finished {puzzleName(data.number)}. If it’s a tie, the faster one
          wins.
        </p>
      )}
      {data && data.number === null && (
        <p className="muted text-sm mb-1">
          This is a preview, so everyone goes back to zero on launch day.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && rows.length === 0 && (
        <p className="muted py-3">Nobody’s here yet. Be the first!</p>
      )}
      <ol>
        {rows.map((row) => (
          <li
            key={row.rank}
            className="board-row"
            data-me={row.me}
            data-below={row.rank > TOP_PLAYERS}
          >
            <span className="muted">{row.rank}</span>
            <span className="truncate">u/{row.username}</span>
            <span className="font-semibold tabular-nums">
              {formatPoints(row.score)}
            </span>
            <span className="muted text-right tabular-nums">
              {row.seconds === null ? '' : formatClock(row.seconds)}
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

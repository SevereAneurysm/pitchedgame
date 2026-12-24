// The bottom of a finished puzzle: the other daily game, and when the next puzzle comes.

import { useEffect, useState } from 'react';
import { navigateTo } from '@devvit/web/client';
import { msUntilNextPuzzle } from '../../shared/daily';

const useCountdown = (): string => {
  const [ms, setMs] = useState(() => msUntilNextPuzzle());
  useEffect(() => {
    const id = window.setInterval(() => setMs(msUntilNextPuzzle()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const minutes = Math.ceil(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
};

type NextUpProps = {
  puzzle: number;
  today: number;
  todayUrl: string | null;
  /** The other daily game, if there's still something to do there. */
  other: { label: string; onOpen: () => void } | null;
  goZen: () => void;
};

export const NextUp = ({
  puzzle,
  today,
  todayUrl,
  other,
  goZen,
}: NextUpProps) => {
  const countdown = useCountdown();
  return (
    <div className="flex flex-col items-center gap-2 text-sm w-full">
      {other && (
        <button
          type="button"
          className="btn btn-primary w-full"
          onClick={other.onOpen}
        >
          {other.label}
        </button>
      )}
      {puzzle === today ? (
        <p className="muted">Next Pitched in {countdown}.</p>
      ) : todayUrl ? (
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => navigateTo(todayUrl)}
        >
          Go to today’s Pitched
        </button>
      ) : (
        <p className="muted">Today’s Pitched is on its way.</p>
      )}
      <button
        type="button"
        className="underline decoration-dotted"
        onClick={goZen}
      >
        Practise in Zen mode
      </button>
    </div>
  );
};

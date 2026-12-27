import '@fontsource/young-serif/latin-400.css';
import './index.css';

import {
  StrictMode,
  useEffect,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import { navigateTo, requestExpandedMode } from '@devvit/web/client';
import type { InitResponse, MemoryState, TuningState } from '../shared/api';
import { formatPoints } from '../shared/game';
import { puzzleDateLabel } from '../shared/daily';
import type { TuningMark } from '../shared/pitch';
import { Slots } from './components/bits';
import { requestSafely, toast } from './lib/api';
import { KEPT_MESSAGE, makeGuestId } from './lib/guest';

// The little keyboard in the feed: one octave, with a short tune lighting up once.
const WHITE = 8;
const BLACK_AFTER = [0, 1, 3, 4, 5];
const TUNE = [0, 2, 4, 2, 5, 4];

const MiniKeys = () => (
  <div className="mini-keys" aria-hidden="true">
    {Array.from({ length: WHITE }, (_, i) => {
      const order = TUNE.indexOf(i);
      return (
        <span
          key={i}
          className="mini-white"
          data-lit={order >= 0}
          style={
            order >= 0
              ? { animationDelay: `${0.3 + order * 0.32}s` }
              : undefined
          }
        />
      );
    })}
    {BLACK_AFTER.map((i) => (
      <span
        key={i}
        className="mini-black"
        style={{ left: `calc(${((i + 1) * 100) / WHITE}% - 7.5px)` }}
      />
    ))}
  </div>
);

const playing = (s: MemoryState | TuningState): boolean =>
  s.status === 'listening' || s.status === 'playing';

/** One daily game's line: its marks and points, or that it's still to play. */
const GameLine = ({
  name,
  marks,
  points,
  started,
}: {
  name: string;
  marks: readonly TuningMark[] | null;
  points: number;
  started: boolean;
}) => (
  <div className="flex items-center justify-between gap-3">
    <span className="font-semibold">{name}</span>
    {marks ? (
      <span className="flex items-center gap-3">
        <Slots count={marks.length} marks={marks} />
        <span className="tabular-nums">{formatPoints(points)}</span>
      </span>
    ) : (
      <span className="muted">{started ? 'Started' : 'Not yet'}</span>
    )}
  </div>
);

export const Splash = () => {
  const [data, setData] = useState<InitResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let last = 0;
    const load = () => {
      // Once when it appears, then whenever the player comes back from the game.
      if (document.hidden || Date.now() - last < 2000) return;
      last = Date.now();
      requestSafely<InitResponse>('/api/init')
        .then((d) => {
          if (d.needsGuestId) makeGuestId();
          if (d.kept > 0) toast(KEPT_MESSAGE);
          setData(d);
          setFailed(false);
        })
        .catch(() => setFailed(true));
    };
    load();
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  const open = (event: MouseEvent) =>
    requestExpandedMode(event.nativeEvent, 'game');

  let status: ReactNode =
    'Play a melody back from memory, then tune a mystery instrument by ear.';
  let action = 'Play';
  let onAction: (event: MouseEvent) => void = open;

  if (data) {
    const { memory, tuning, todayUrl } = data;
    const memoryDone = memory.status === 'done' ? memory.result : null;
    const tuningDone = tuning.status === 'done' ? tuning.result : null;
    const started = playing(memory) || playing(tuning);
    if (memoryDone || tuningDone || started) {
      status = (
        <span className="flex flex-col gap-1.5" style={{ minWidth: 260 }}>
          <GameLine
            name="Memory"
            marks={memoryDone?.marks ?? null}
            points={memoryDone?.points ?? 0}
            started={playing(memory)}
          />
          <GameLine
            name="Tuning"
            marks={tuningDone?.grade.marks ?? null}
            points={tuningDone?.grade.points ?? 0}
            started={playing(tuning)}
          />
        </span>
      );
      action = started
        ? 'Continue'
        : memory.status === 'new'
          ? 'Play Memory'
          : tuning.status === 'new'
            ? 'Play Tuning'
            : 'See how you did';
    } else if (memory.status === 'missed') {
      if (todayUrl) {
        status = 'This one’s over, but there’s a new one today!';
        action = 'Play today’s Pitched';
        onAction = () => navigateTo(todayUrl);
      } else {
        status = 'This one’s over, but you can still play it for practice.';
        action = 'Have a go';
      }
    } else if (data.stats.streak > 0) {
      status = `You’re on a ${data.stats.streak}-day streak. Play today’s to keep it going!`;
    }
  }

  const puzzle = data?.puzzle;
  const number = data?.number;

  return (
    <div className="h-full flex flex-col items-center justify-center gap-3 px-4 text-center">
      <div className="flex items-baseline gap-2">
        <h1 className="display text-4xl">Pitched</h1>
        {number !== undefined && (
          <span className="display text-xl muted">
            {number === null ? 'preview' : `#${number}`}
          </span>
        )}
      </div>
      <MiniKeys />
      <div className="text-[0.95rem] max-w-xs" style={{ minHeight: '2.6em' }}>
        {failed ? 'Tap Play to open the game.' : status}
      </div>
      <button type="button" className="btn btn-primary" onClick={onAction}>
        {action}
      </button>
      {puzzle !== undefined && (
        <p className="muted text-xs">{puzzleDateLabel(puzzle)}</p>
      )}
    </div>
  );
};

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Splash />
    </StrictMode>
  );
}

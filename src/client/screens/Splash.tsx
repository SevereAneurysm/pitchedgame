import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { navigateTo, requestExpandedMode } from '@devvit/web/client';
import type {
  InitResponse,
  MemoryState,
  Mode,
  TuningState,
} from '../../shared/api';
import { formatPoints } from '../../shared/game';
import { puzzleDateLabel } from '../../shared/daily';
import type { TuningMark } from '../../shared/pitch';
import { Slots } from '../components/bits';
import { FeedShow } from '../components/FeedShow';
import { toast } from '../lib/api';
import { KEPT_MESSAGE, makeGuestId } from '../lib/guest';
import { askInit, earlyInit } from '../lib/init';

const playing = (s: MemoryState | TuningState): boolean =>
  s.status === 'listening' || s.status === 'playing';

const unfinished = (s: MemoryState | TuningState): boolean =>
  s.status === 'new' || playing(s);

/** The one game still to finish, or null when it's both or neither. */
const onlyLeft = (data: InitResponse | null): Mode | null => {
  if (!data) return null;
  const memory = unfinished(data.memory);
  if (memory === unfinished(data.tuning)) return null;
  return memory ? 'memory' : 'tuning';
};

/** One daily game's line: its marks and points, or how far they've got. */
const GameLine = ({
  name,
  marks,
  points,
  status,
}: {
  name: string;
  marks: readonly TuningMark[] | null;
  points: number;
  status: (MemoryState | TuningState)['status'];
}) => (
  <div className="flex items-center justify-between gap-3">
    <span className="font-semibold">{name}</span>
    {marks ? (
      <span className="flex items-center gap-3">
        <Slots count={marks.length} marks={marks} />
        <span className="tabular-nums">{formatPoints(points)}</span>
      </span>
    ) : (
      <span className="muted">
        {status === 'new'
          ? 'Not yet'
          : status === 'deleted'
            ? 'Deleted'
            : 'Started'}
      </span>
    )}
  </div>
);

export const Splash = () => {
  const [data, setData] = useState<InitResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let last = 0;
    const show = (answer: Promise<InitResponse>) => {
      last = Date.now();
      answer
        .then((d) => {
          if (d.needsGuestId) makeGuestId();
          if (d.kept > 0) toast(KEPT_MESSAGE);
          setData(d);
          setFailed(false);
        })
        .catch(() => setFailed(true));
    };
    const load = () => {
      if (document.hidden || Date.now() - last < 2000) return;
      show(askInit());
    };
    // Once when it appears, then whenever the player comes back from the game.
    const early = earlyInit();
    if (early) show(early);
    else load();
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
    'Play back a melody from memory, or tune an instrument by ear.';
  let action = 'Play';
  let onAction: (event: MouseEvent) => void = open;

  if (data) {
    const { memory, tuning, todayUrl } = data;
    const memoryDone = memory.status === 'done' ? memory.result : null;
    const tuningDone = tuning.status === 'done' ? tuning.result : null;
    const started = playing(memory) || playing(tuning);
    const oneDeleted =
      (memory.status === 'deleted') !== (tuning.status === 'deleted');
    if (memoryDone || tuningDone || started || oneDeleted) {
      status = (
        <span className="flex flex-col gap-1.5" style={{ minWidth: 260 }}>
          <GameLine
            name="Memory"
            marks={memoryDone?.marks ?? null}
            points={memoryDone?.points ?? 0}
            status={memory.status}
          />
          <GameLine
            name="Tuning"
            marks={tuningDone?.grade.marks ?? null}
            points={tuningDone?.grade.points ?? 0}
            status={tuning.status}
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
    } else if (memory.status === 'deleted' && tuning.status === 'deleted') {
      status = 'You’ve deleted your data. There’s a new Pitched tomorrow!';
      action = 'Open';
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
      <FeedShow only={onlyLeft(data)} />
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

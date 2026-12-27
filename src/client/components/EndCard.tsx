// The end of a finished (or missed) puzzle: your streak, and one thing to do next.

import { useEffect, useState, type ReactNode } from 'react';
import { navigateTo } from '@devvit/web/client';
import type { JoinResponse } from '../../shared/api';
import { nextStep } from '../../shared/nextStep';
import { errorText, request, toast } from '../lib/api';
import { mayActAsUser } from '../lib/asUser';
import { logIn } from '../lib/login';
import { ReminderOffer } from './ReminderButton';

/** "5 h 12 min" until `at` (milliseconds since 1970). */
const useCountdown = (at: number): string => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  const minutes = Math.max(1, Math.ceil((at - now) / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
};

type EndCardProps = {
  puzzle: number;
  today: number;
  todayUrl: string | null;
  /** When the next puzzle comes, by this device's clock. */
  nextAt: number;
  loggedIn: boolean;
  /** Whether this player finished this game, or just missed it. */
  finished: boolean;
  streak: number;
  subreddit: string;
  joined: boolean;
  onJoined: () => void;
  /** Reminders are on offer and still off. */
  canRemind: boolean;
  onReminders: (on: boolean) => void;
  /** The day's other game, if there's still something to do there. */
  other: { label: string; onOpen: () => void } | null;
  goZen: () => void;
};

export const EndCard = (props: EndCardProps) => {
  const { puzzle, today, todayUrl, loggedIn, finished, streak, other } = props;
  const countdown = useCountdown(props.nextAt);
  const step = nextStep({
    ...props,
    otherOpen: other !== null,
    todayPosted: todayUrl !== null,
  });
  const isToday = puzzle === today;

  let button: ReactNode = null;
  if (step === 'log-in')
    button = (
      <button type="button" className="btn btn-primary w-full" onClick={logIn}>
        Log in to keep it
      </button>
    );
  else if (step === 'other-game' && other)
    button = (
      <button
        type="button"
        className="btn btn-primary w-full"
        onClick={other.onOpen}
      >
        {other.label}
      </button>
    );
  else if (step === 'today' && todayUrl)
    button = (
      <button
        type="button"
        className="btn btn-primary w-full"
        onClick={() => navigateTo(todayUrl)}
      >
        Play today’s Pitched
      </button>
    );
  else if (step === 'join') button = <Join {...props} />;
  else if (step === 'remind')
    button = <ReminderOffer onChange={props.onReminders} main />;

  return (
    <section className="end-card" aria-label="What’s next">
      {step === 'log-in' ? (
        <div>
          <p className="font-semibold">Want to keep this score?</p>
          <p className="muted text-sm">
            Log in to save it, start a streak and get on the leaderboard.
          </p>
        </div>
      ) : (
        finished &&
        loggedIn &&
        streak > 0 && (
          <div className="flex items-center justify-center gap-3">
            <span className="display text-5xl leading-none lamp">{streak}</span>
            <div className="text-left">
              <p className="font-semibold">
                {streak === 1 ? 'day streak' : 'days in a row'}
              </p>
              <p className="muted text-sm">
                {isToday
                  ? 'Come back tomorrow to keep it going.'
                  : 'Play today’s to keep it going.'}
              </p>
            </div>
          </div>
        )
      )}
      {button}
      {step === 'log-in' && other && (
        <button
          type="button"
          className="btn btn-quiet w-full"
          onClick={other.onOpen}
        >
          {other.label}
        </button>
      )}
      {finished && isToday && props.canRemind && step !== 'remind' && (
        <ReminderOffer onChange={props.onReminders} main={false} />
      )}
      <p className="muted text-sm">
        {isToday
          ? `Next Pitched in ${countdown}.`
          : todayUrl
            ? null
            : 'Today’s Pitched will be up in a moment.'}{' '}
        <button
          type="button"
          className="underline decoration-dotted py-1"
          onClick={props.goZen}
        >
          Practise in Zen
        </button>
      </p>
    </section>
  );
};

/** Joins the subreddit from the player's own account. Optional, never automatic. */
const Join = ({
  subreddit,
  onJoined,
}: {
  subreddit: string;
  onJoined: () => void;
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const join = async (event: Event) => {
    setBusy(true);
    setError(null);
    try {
      if (!(await mayActAsUser(event))) {
        setError('Reddit needs your OK before Pitched can join for you.');
        return;
      }
      await request<JoinResponse>('/api/join', {});
      toast(`You’ve joined r/${subreddit}`);
      onJoined();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-1.5 w-full">
      <button
        type="button"
        className="btn btn-primary w-full"
        disabled={busy}
        onClick={(e) => void join(e.nativeEvent)}
      >
        {busy ? 'Joining…' : `Join r/${subreddit}`}
      </button>
      <p className="muted text-xs">
        New puzzles will show up in your Reddit feed.
      </p>
      {error && (
        <p className="error text-sm" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};

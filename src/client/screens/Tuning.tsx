import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  TuningResponse,
  TuningSettingsResponse,
  TuningState,
  TuningSubmitResponse,
  UserStats,
} from '../../shared/api';
import { puzzleName } from '../../shared/daily';
import { formatPercent, formatPoints } from '../../shared/game';
import {
  describeCents,
  formatClock,
  midiToHz,
  noteName,
  pitchClassName,
  shiftCents,
  type TuningMark,
} from '../../shared/pitch';
import { withRetry } from '../../shared/retry';
import {
  fullSpeedSeconds,
  HARD_MULTIPLIER,
  hasReference,
  INSTRUMENTS,
  MAX_PEG_CENTS,
  pegCents,
  TUNING_MAX_POINTS,
  tuningResultLine,
  type TuningPuzzle,
  type TuningSettings,
  type TuningString,
} from '../../shared/tuning';
import {
  KeepGuestGame,
  PuzzleHeader,
  Slots,
  SoundReminder,
  Stat,
} from '../components/bits';
import { CommentComposer } from '../components/CommentComposer';
import { ClosedCase, Instrument } from '../components/Instrument';
import { JoinButton } from '../components/JoinButton';
import { NextUp } from '../components/NextUp';
import { errorText, isRetryable, request } from '../lib/api';
import { clearPegs, loadPegs, pegsKey, savePegs } from '../lib/pegs';
import {
  pluck,
  unlockStrings,
  type Pluck,
  type PluckStyle,
} from '../lib/strings';

type TuningProps = {
  puzzle: number;
  /** "Pitched #number", or null before launch (a preview). */
  number: number | null;
  today: number;
  todayUrl: string | null;
  loggedIn: boolean;
  /** The offer to turn on streak reminders, shown under a finished game. */
  reminderOffer: ReactNode;
  subreddit: string;
  joined: boolean;
  onJoined: () => void;
  tuning: TuningState;
  setTuning: (tuning: TuningState) => void;
  settings: TuningSettings;
  setSettings: (settings: TuningSettings) => void;
  setStats: (stats: UserStats) => void;
  other: { label: string; onOpen: () => void } | null;
  goZen: () => void;
};

const styleFor = (day: TuningPuzzle): PluckStyle =>
  day.instrument.family === 'bowed' ? 'pizz' : 'guitar';

/** "a cello", "an electric guitar" */
const withArticle = (name: string) =>
  `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name.toLowerCase()}`;

const instrumentList = (): string => {
  const names = INSTRUMENTS.map((i) => i.name.toLowerCase());
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1] ?? ''}`;
};

export const Tuning = (props: TuningProps) => {
  const { puzzle, number, tuning, setTuning, settings, setSettings } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await unlockStrings();
      const res = await request<TuningResponse>('/api/tuning/start', {
        settings,
      });
      setTuning(res.tuning);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleHard = () => {
    const next = { hard: !settings.hard };
    setSettings(next);
    if (!props.loggedIn) return;
    request<TuningSettingsResponse>('/api/tuning/settings', {
      settings: next,
    }).catch(() => undefined);
  };

  /** True once the tuning is marked. */
  const submit = async (cents: number[]): Promise<boolean> => {
    setError(null);
    try {
      // The server hands back the first result on a repeat submit, so retrying is safe.
      const res = await withRetry(
        () => request<TuningSubmitResponse>('/api/tuning/submit', { cents }),
        isRetryable
      );
      props.setStats(res.stats);
      setTuning(res.tuning);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };

  let body: ReactNode;

  if (tuning.status === 'new') {
    body = (
      <>
        <Stage>
          <ClosedCase tag={number === null ? '?' : `#${number}`} />
        </Stage>
        <p className="text-lg text-center">
          Tune the day’s mystery instrument by ear.
        </p>
        <p className="muted text-center text-balance">
          It’s a {instrumentList()}, and every string is out of tune. Turn the
          pegs until each one matches its note. You score for accuracy and
          speed.
        </p>
        <div className="toggle-row w-full">
          <div>
            <p className="font-semibold">
              Hard mode{' '}
              <span style={{ color: 'var(--lamp)' }}>
                {HARD_MULTIPLIER.toFixed(1)}x
              </span>
            </p>
            <p className="muted text-sm">
              Only the lowest string has a note to match. Tune the rest to it.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={settings.hard}
            aria-label="Hard mode"
            onClick={toggleHard}
          />
        </div>
        <div className="flex flex-col items-center text-center">
          <SoundReminder />
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void start()}
          >
            Open the case
          </button>
          <p className="muted text-xs mt-3 text-balance">
            The clock starts when you open it. Headphones help with low strings.
          </p>
        </div>
      </>
    );
  } else if (tuning.status === 'playing') {
    const key = pegsKey(puzzle, tuning.puzzle);
    body = (
      <Playing
        key={key}
        day={tuning.puzzle}
        settings={tuning.settings}
        elapsedMs={tuning.elapsedMs}
        storageKey={key}
        onSubmit={submit}
      />
    );
  } else if (tuning.status === 'done') {
    const r = tuning.result;
    const g = r.grade;
    const { strings } = tuning.puzzle;
    body = (
      <>
        <Stage>
          <ResultInstrument
            day={tuning.puzzle}
            cents={g.cents}
            marks={g.marks}
          />
        </Stage>
        <p className="muted text-sm text-center">
          {r.tuning}
          {r.settings.hard ? ', hard mode' : ''}. Tap a string to hear where you
          left it.
        </p>
        <Slots count={g.marks.length} marks={g.marks} large />
        <div className="text-center">
          <div className="display text-5xl leading-none">
            {formatPoints(g.points)}
          </div>
          <div className="muted text-sm mt-1">
            points out of {formatPoints(TUNING_MAX_POINTS)}
          </div>
          {tuning.percentile !== 0 && (
            <p className="text-sm mt-2">
              {tuning.percentile === null
                ? 'You’re one of the first to finish it.'
                : `Better than ${formatPercent(tuning.percentile)} of players so far.`}
            </p>
          )}
        </div>
        <div className="stat-grid w-full">
          <Stat value={formatPercent(g.accuracy)} label="Accuracy" />
          <Stat value={formatClock(g.seconds)} label="Time" />
          <Stat value={`${g.speed.toFixed(2)}x`} label="Speed" />
        </div>
        <ul className="w-full text-sm" aria-label="How each string ended up">
          {strings
            .map((s, i) => ({ target: s.target, cents: g.cents[i] ?? 0 }))
            .reverse()
            .map(({ target, cents }, i) => (
              <li key={i} className="string-row">
                <span className="font-semibold">
                  {noteName(target, tuning.puzzle.tuning.flats)}
                </span>
                <span className="muted">{describeCents(cents)}</span>
              </li>
            ))}
        </ul>
        {!props.loggedIn && <KeepGuestGame />}
        {props.loggedIn && puzzle === props.today && (
          <div className="w-full">
            <CommentComposer
              mode="tuning"
              line={tuningResultLine({ ...r, number })}
              commented={r.commented}
              onPosted={() =>
                setTuning({ ...tuning, result: { ...r, commented: true } })
              }
            />
          </div>
        )}
        {props.loggedIn && !props.joined && (
          <JoinButton subreddit={props.subreddit} onJoined={props.onJoined} />
        )}
        {props.reminderOffer}
        <NextUp {...props} />
      </>
    );
  } else {
    const day = tuning.puzzle;
    body = (
      <>
        <Stage>
          <ResultInstrument day={day} cents={day.strings.map(() => 0)} />
        </Stage>
        <div className="text-center">
          <p className="display text-2xl mb-1">This puzzle has ended</p>
          <p className="muted">
            {puzzleName(number)} had {withArticle(day.instrument.name)}. Tap a
            string to hear it in tune.
          </p>
        </div>
        <NextUp {...props} />
      </>
    );
  }

  return (
    // The key starts each screen at the top, so the clock is in view once the case opens.
    <div
      key={tuning.status}
      className="flex-1 overflow-y-auto px-4 pt-3 pb-5 flex flex-col items-center"
    >
      {tuning.status !== 'playing' && (
        <PuzzleHeader puzzle={puzzle} number={number} />
      )}
      <div className="w-full max-w-md flex-1 flex flex-col items-center gap-4">
        {body}
      </div>
      {error && (
        <p
          className="text-sm mt-3 text-center"
          style={{ color: 'var(--red)' }}
          role="alert"
        >
          {error}
        </p>
      )}
    </div>
  );
};

/** The lamp-lit wall behind the instrument. */
const Stage = ({ children }: { children: ReactNode }) => (
  <div className="stage">{children}</div>
);

// ---------- A finished instrument: tap a string to hear where you left it ----------

const ResultInstrument = ({
  day,
  cents,
  marks,
}: {
  day: TuningPuzzle;
  cents: number[];
  marks?: TuningMark[];
}) => {
  const [ringing, setRinging] = useState<number[]>(() =>
    day.strings.map(() => 0)
  );
  const play = (i: number) => {
    void unlockStrings();
    const s = day.strings[i];
    if (!s) return;
    pluck(shiftCents(midiToHz(s.target), cents[i] ?? 0), styleFor(day));
    setRinging((prev) => prev.map((n, j) => (j === i ? n + 1 : n)));
  };
  return (
    <Instrument
      puzzle={day}
      degrees={day.strings.map(() => 0)}
      ringing={ringing}
      marks={marks}
      onPluck={play}
    />
  );
};

// ---------- Tuning the strings ----------

/** How far a peg can turn before its string hits the end of its range. */
const degreeLimits = (s: TuningString): [number, number] => {
  const a = (-MAX_PEG_CENTS - s.startCents) / s.centsPerDegree;
  const b = (MAX_PEG_CENTS - s.startCents) / s.centsPerDegree;
  return [Math.min(a, b), Math.max(a, b)];
};

type PlayingProps = {
  day: TuningPuzzle;
  settings: TuningSettings;
  elapsedMs: number;
  storageKey: string;
  onSubmit: (cents: number[]) => Promise<boolean>;
};

const Playing = ({
  day,
  settings,
  elapsedMs,
  storageKey,
  onSubmit,
}: PlayingProps) => {
  const count = day.strings.length;
  const [degrees, setDegrees] = useState<number[]>(() =>
    loadPegs(storageKey, count)
  );
  // The latest angles, even between renders: a fast drag sends several turns per frame.
  const latest = useRef(degrees);
  const [ringing, setRinging] = useState<number[]>(() =>
    Array.from({ length: count }, () => 0)
  );
  const [startedAt] = useState(() => Date.now() - elapsedMs);
  const [clock, setClock] = useState(elapsedMs / 1000);
  const [busy, setBusy] = useState(false);
  const plucks = useRef<(Pluck | null)[]>([]);
  const style = styleFor(day);
  const turned = degrees.some((d) => d !== 0);

  useEffect(() => {
    const timer = window.setInterval(
      () => setClock((Date.now() - startedAt) / 1000),
      250
    );
    return () => window.clearInterval(timer);
  }, [startedAt]);

  useEffect(() => savePegs(storageKey, degrees), [storageKey, degrees]);

  useEffect(
    () => () => {
      for (const p of plucks.current) p?.stop();
    },
    []
  );

  const hzOf = useCallback(
    (i: number, deg: number): number => {
      const s = day.strings[i];
      return s ? shiftCents(midiToHz(s.target), pegCents(s, deg)) : 440;
    },
    [day]
  );

  const turn = (i: number, delta: number) => {
    const s = day.strings[i];
    if (!s || busy) return;
    const [lo, hi] = degreeLimits(s);
    const next = Math.min(hi, Math.max(lo, (latest.current[i] ?? 0) + delta));
    latest.current = latest.current.map((d, j) => (j === i ? next : d));
    setDegrees(latest.current);
    plucks.current[i]?.setHz(hzOf(i, next));
  };

  const pluckString = (i: number) => {
    void unlockStrings();
    plucks.current[i]?.stop();
    plucks.current[i] = pluck(hzOf(i, latest.current[i] ?? 0), style);
    setRinging((prev) => prev.map((n, j) => (j === i ? n + 1 : n)));
  };

  const playReference = (i: number) => {
    void unlockStrings();
    const s = day.strings[i];
    if (s) pluck(midiToHz(s.target), style, 0.6);
  };

  const lockIn = async () => {
    setBusy(true);
    for (const p of plucks.current) p?.stop();
    const done = await onSubmit(
      day.strings.map((s, i) => pegCents(s, latest.current[i] ?? 0))
    );
    if (done) clearPegs(storageKey);
    else setBusy(false);
  };

  const { flats } = day.tuning;
  const fullSpeedLeft = Math.ceil(fullSpeedSeconds(count) - clock);

  return (
    <>
      <div className="w-full flex items-end justify-between gap-3">
        <div>
          <h1 className="display text-2xl">{day.instrument.name}</h1>
          <p className="muted text-sm">
            {day.tuning.name} tuning:{' '}
            {day.strings.map((s) => pitchClassName(s.target, flats)).join(' ')}
          </p>
        </div>
        <p
          className="text-3xl leading-none font-semibold tabular-nums"
          aria-label="Time"
        >
          {formatClock(clock)}
        </p>
      </div>
      <Stage>
        <Instrument
          puzzle={day}
          degrees={degrees}
          ringing={ringing}
          onTurn={turn}
          onGrab={pluckString}
          onPluck={pluckString}
          hint={!turned}
        />
      </Stage>
      <div className="w-full">
        <p className="muted text-sm mb-2">
          {settings.hard
            ? 'Hard mode: only the lowest string has a note to match'
            : 'Tap to hear how each string should sound'}
        </p>
        <div className="flex gap-1.5">
          {day.strings.map((s, i) => (
            <button
              key={i}
              type="button"
              className="note-btn"
              disabled={!hasReference(settings, i)}
              onClick={() => playReference(i)}
              aria-label={`Play ${noteName(s.target, flats)}`}
            >
              {noteName(s.target, flats)}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        className="btn btn-primary w-full"
        disabled={busy}
        onClick={() => void lockIn()}
      >
        {busy ? 'Marking…' : 'Lock in my tuning'}
      </button>
      <p className="muted text-sm text-center text-balance">
        Drag a peg up or down to turn it. Tap a string to pluck it.{' '}
        {fullSpeedLeft > 0
          ? `Full speed points for ${fullSpeedLeft} more seconds.`
          : 'Speed points are dropping, but accuracy counts most.'}
      </p>
    </>
  );
};

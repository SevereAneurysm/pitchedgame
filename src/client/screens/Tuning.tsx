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
import {
  fullSpeedSeconds,
  gradeTuning,
  HARD_MULTIPLIER,
  hasReference,
  INSTRUMENTS,
  MAX_PEG_CENTS,
  pegCents,
  TUNING_MAX_POINTS,
  tuningResultLine,
  type TuningGrade,
  type TuningPuzzle,
  type TuningSettings,
  type TuningString,
} from '../../shared/tuning';
import {
  DeletedNote,
  PracticeHeader,
  PuzzleHeader,
  Slots,
  SoundReminder,
  StandingLine,
  Stat,
} from '../components/bits';
import { ClosedCase, Instrument } from '../components/Instrument';
import { ShareCard } from '../components/ShareCard';
import { ApiError, errorText, request, requestSafely } from '../lib/api';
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
  loggedIn: boolean;
  tuning: TuningState;
  setTuning: (tuning: TuningState) => void;
  settings: TuningSettings;
  setSettings: (settings: TuningSettings) => void;
  setStats: (stats: UserStats) => void;
  /** Whether a finished game can be shared: logged in, and not an old puzzle. */
  canShare: boolean;
  /** What to do next, at the bottom of a finished or missed puzzle. */
  endCard: (finished: boolean) => ReactNode;
  /** The server says this puzzle has moved on (midnight passed): load it again. */
  onStale: () => void;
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
  const [practising, setPractising] = useState(false);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      // Not awaited: the clock is about to start, and strings wake the sound again when plucked.
      void unlockStrings().catch(() => undefined);
      const res = await requestSafely<TuningResponse>('/api/tuning/start', {
        settings,
      });
      setTuning(res.tuning);
    } catch (e) {
      setError(errorText(e));
      if (e instanceof ApiError && e.status === 400) props.onStale();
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
      // Sending it twice is safe: the server hands back the first result.
      const res = await requestSafely<TuningSubmitResponse>(
        '/api/tuning/submit',
        { cents }
      );
      props.setStats(res.stats);
      setTuning(res.tuning);
      return true;
    } catch (e) {
      setError(errorText(e));
      if (e instanceof ApiError && e.status === 400) props.onStale();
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
          There’s a mystery instrument in here, and it’s badly out of tune.
        </p>
        <p className="muted text-center text-balance">
          It could be a {instrumentList()}. Turn the pegs until every string
          sounds right. Be accurate first, then quick!
        </p>
        <div className="toggle-row w-full">
          <div>
            <p className="font-semibold">
              Hard mode{' '}
              <span className="lamp">{HARD_MULTIPLIER.toFixed(1)}x</span>
            </p>
            <p className="muted text-sm">
              You only get a note for the lowest string. Tune the rest from it.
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
            The clock starts as soon as you open it. Headphones help with the
            low strings.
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
    body = (
      <>
        <Stage small>
          <ResultInstrument
            day={tuning.puzzle}
            cents={g.cents}
            marks={g.marks}
          />
        </Stage>
        <p className="muted text-sm text-center text-balance">
          {r.tuning}
          {r.settings.hard ? ', hard mode' : ''}. Tap a string to hear how you
          left it.
        </p>
        <Slots count={g.marks.length} marks={g.marks} large />
        <div className="text-center">
          <div className="display text-5xl leading-none">
            {formatPoints(g.points)}
          </div>
          <div className="muted text-sm mt-1">
            out of {formatPoints(TUNING_MAX_POINTS)} points
          </div>
          <StandingLine standing={tuning.standing} />
        </div>
        <div className="stat-grid w-full">
          <Stat value={formatPercent(g.accuracy)} label="Accuracy" />
          <Stat value={`${g.speed.toFixed(2)}x`} label="Speed" />
          <Stat value={formatClock(g.seconds)} label="Time" />
        </div>
        {props.endCard(true)}
        {props.canShare && (
          <ShareCard
            mode="tuning"
            line={tuningResultLine({ ...r, number })}
            commented={r.commented}
            onPosted={() =>
              setTuning({ ...tuning, result: { ...r, commented: true } })
            }
          />
        )}
        <StringList day={tuning.puzzle} cents={g.cents} />
        <button
          type="button"
          className="btn btn-quiet w-full"
          onClick={() => setPractising(true)}
        >
          Practise it
        </button>
      </>
    );
  } else if (tuning.status === 'deleted') {
    body = (
      <>
        <Stage>
          <ClosedCase tag={number === null ? '?' : `#${number}`} />
        </Stage>
        <div className="text-center">
          <DeletedNote game="Tuning" />
        </div>
        {props.endCard(false)}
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
          <p className="display text-2xl mb-1">This one’s over</p>
          <p className="muted">
            {puzzleName(number)} had {withArticle(day.instrument.name)}. Tap a
            string to hear it in tune, or try tuning it for practice.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() => setPractising(true)}
        >
          Practise it
        </button>
        {props.endCard(false)}
      </>
    );
  }

  if (practising && (tuning.status === 'done' || tuning.status === 'missed'))
    return (
      <PracticeTuning
        day={tuning.puzzle}
        settings={tuning.status === 'done' ? tuning.result.settings : settings}
        onClose={() => setPractising(false)}
      />
    );

  return (
    // The key starts each screen at the top, so the clock is in view once the case opens.
    <div key={tuning.status} className="screen">
      {tuning.status !== 'playing' && (
        <PuzzleHeader puzzle={puzzle} number={number} />
      )}
      <div className="w-full max-w-md flex-1 flex flex-col items-center gap-4">
        {body}
      </div>
      {error && (
        <p className="error text-sm mt-3 text-center" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};

/** How far off each string ended up, highest string first. */
const StringList = ({ day, cents }: { day: TuningPuzzle; cents: number[] }) => (
  <ul className="w-full text-sm" aria-label="How each string ended up">
    {day.strings
      .map((s, i) => ({ target: s.target, off: cents[i] ?? 0 }))
      .reverse()
      .map(({ target, off }, i) => (
        <li key={i} className="string-row">
          <span className="font-semibold">
            {noteName(target, day.tuning.flats)}
          </span>
          <span className="muted">{describeCents(off)}</span>
        </li>
      ))}
  </ul>
);

/**
 * The day's instrument again, as often as you like. It's all worked out here in the browser and
 * never sent, so it can't touch a score, streak or leaderboard.
 */
const PracticeTuning = ({
  day,
  settings,
  onClose,
}: {
  day: TuningPuzzle;
  settings: TuningSettings;
  onClose: () => void;
}) => {
  const [round, setRound] = useState(0);
  const [grade, setGrade] = useState<TuningGrade | null>(null);
  return (
    <div key={grade ? 'marked' : round} className="screen">
      <PracticeHeader onClose={onClose} />
      <div className="w-full max-w-md flex-1 flex flex-col items-center gap-4">
        {grade ? (
          <>
            <Stage small>
              <ResultInstrument
                day={day}
                cents={grade.cents}
                marks={grade.marks}
              />
            </Stage>
            <Slots count={grade.marks.length} marks={grade.marks} large />
            <p className="text-lg text-center">
              {formatPercent(grade.accuracy)} accuracy in{' '}
              {formatClock(grade.seconds)}
            </p>
            <button
              type="button"
              className="btn btn-primary w-full"
              onClick={() => {
                setGrade(null);
                setRound(round + 1);
              }}
            >
              Try again
            </button>
            <StringList day={day} cents={grade.cents} />
          </>
        ) : (
          <Playing
            day={day}
            settings={settings}
            elapsedMs={0}
            onSubmit={async (cents, seconds) => {
              setGrade(gradeTuning(cents, seconds, settings));
              return true;
            }}
          />
        )}
      </div>
    </div>
  );
};

/** The lamp-lit wall behind the instrument. */
const Stage = ({
  small = false,
  children,
}: {
  /** Leaves room for the score under it. */
  small?: boolean;
  children: ReactNode;
}) => (
  <div className="stage" data-small={small}>
    {children}
  </div>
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

const secondsSince = (at: number): number => (Date.now() - at) / 1000;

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
  /** Where to keep the pegs, so reopening the post doesn't lose them. None for practice. */
  storageKey?: string;
  onSubmit: (cents: number[], seconds: number) => Promise<boolean>;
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
    storageKey === undefined
      ? Array.from({ length: count }, () => 0)
      : loadPegs(storageKey, count)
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
      () => setClock(secondsSince(startedAt)),
      250
    );
    return () => window.clearInterval(timer);
  }, [startedAt]);

  useEffect(() => {
    if (storageKey !== undefined) savePegs(storageKey, degrees);
  }, [storageKey, degrees]);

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
      day.strings.map((s, i) => pegCents(s, latest.current[i] ?? 0)),
      secondsSince(startedAt)
    );
    if (!done) setBusy(false);
    else if (storageKey !== undefined) clearPegs(storageKey);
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
            ? 'Hard mode: you only get a note for the lowest string'
            : 'Tap a note to hear how that string should sound'}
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
        // Nothing starts in tune, so this can only be a slip (like tapping "Open the case" twice).
        disabled={busy || !turned}
        onClick={() => void lockIn()}
      >
        {busy ? 'Marking…' : 'Lock in my tuning'}
      </button>
      <p className="muted text-sm text-center text-balance">
        Drag a peg up or down to turn it. Tap a string to pluck it.
        {storageKey === undefined
          ? ''
          : fullSpeedLeft > 0
            ? ` Full speed points for another ${fullSpeedLeft} s.`
            : ' Speed points are dropping, but accuracy still counts most.'}
      </p>
    </>
  );
};

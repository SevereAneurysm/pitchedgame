import { useEffect, useRef, useState } from 'react';
import type { ZenPhraseResponse, ZenStartResponse } from '../../shared/api';
import {
  formatPercent,
  formatPoints,
  showsGuideNote,
  showsKeyLabels,
  ZEN_LIVES,
  ZEN_PASS_ACCURACY,
  type Settings,
} from '../../shared/game';
import { zenMelody, type Melody } from '../../shared/melody';
import { Keyboard } from '../components/Keyboard';
import { Aids } from '../components/Aids';
import { Lives, SettingsLine, Slots, SoundReminder } from '../components/bits';
import { usePlayback } from '../hooks/usePlayback';
import { ApiError, errorText, requestSafely } from '../lib/api';
import { playKey, unlockAudio } from '../lib/audio';
import { logIn } from '../lib/login';
import { spellerFor } from '../lib/spelling';

type Phase =
  | 'intro'
  | 'listen'
  | 'count'
  | 'play'
  | 'marking'
  /** The phrase didn't reach the server. It can be sent again. */
  | 'stuck'
  | 'feedback'
  | 'over';

type Run = {
  seed: string;
  index: number;
  score: number;
  lives: number;
  best: number;
};

type ZenProps = {
  /**
   * Whether key presses should reach this screen. Hidden screens stay mounted, so a run survives
   * a tab switch.
   */
  active: boolean;
  loggedIn: boolean;
  settings: Settings;
  bestSoFar: number;
  onBest: (best: number) => void;
  onActiveChange: (active: boolean) => void;
  openSettings: () => void;
};

const SILENT_BEATS = 4;

export const Zen = ({
  active: listening,
  loggedIn,
  settings,
  bestSoFar,
  onBest,
  onActiveChange,
  openSettings,
}: ZenProps) => {
  const playback = usePlayback();
  const [phase, setPhase] = useState<Phase>('intro');
  const [run, setRun] = useState<Run | null>(null);
  const [melody, setMelody] = useState<Melody | null>(null);
  const [played, setPlayed] = useState<number[]>([]);
  const [count, setCount] = useState(0);
  const [last, setLast] = useState<ZenPhraseResponse | null>(null);
  const [runSettings, setRunSettings] = useState<Settings>(settings);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  // Quick key presses can arrive before the screen redraws.
  const latest = useRef<number[]>([]);
  const timers = useRef<number[]>([]);

  const active = phase !== 'intro' && phase !== 'over';
  useEffect(() => onActiveChange(active), [active, onActiveChange]);
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((t) => window.clearTimeout(t));
  }, []);

  const shown: Settings = active
    ? { ...runSettings, labels: settings.labels }
    : settings;
  const speller = spellerFor(melody);

  const playPhrase = async (seed: string, index: number, aids: Settings) => {
    const m = zenMelody(seed, index);
    setMelody(m);
    latest.current = [];
    setPlayed([]);
    setLast(null);
    setPhase('listen');
    await playback.play(m, { chord: true, light: aids.highlights });
    // One bar of silence, then it's your turn.
    setPhase('count');
    const beat = (60 / m.tempo) * 1000;
    for (let i = 0; i < SILENT_BEATS; i++) {
      timers.current.push(
        window.setTimeout(() => setCount(SILENT_BEATS - i), i * beat)
      );
    }
    timers.current.push(
      window.setTimeout(() => setPhase('play'), SILENT_BEATS * beat)
    );
  };

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      await unlockAudio();
      const res = await requestSafely<ZenStartResponse>('/api/zen/start', {
        settings,
      });
      const fresh = {
        seed: res.seed,
        index: res.index,
        score: res.score,
        lives: res.lives,
        best: res.best,
      };
      setRunSettings(settings);
      setRun(fresh);
      void playPhrase(fresh.seed, fresh.index, settings);
    } catch (e) {
      setError(errorText(e));
      setPhase('intro');
    } finally {
      setStarting(false);
    }
  };

  const submit = async (notes: number[]) => {
    if (!run) return;
    setPhase('marking');
    setError(null);
    try {
      // Sending it twice is safe: a phrase is only marked once.
      const res = await requestSafely<ZenPhraseResponse>('/api/zen/phrase', {
        index: run.index,
        played: notes,
      });
      setLast(res);
      setRun({
        ...run,
        index: res.nextIndex,
        score: res.score,
        lives: res.lives,
        best: res.best,
      });
      if (res.newBest) onBest(res.best);
      setPhase(res.gameOver ? 'over' : 'feedback');
    } catch (e) {
      setError(errorText(e));
      // A lost connection shouldn't cost them the run. A run the server has ended is over, though.
      setPhase(e instanceof ApiError && e.status === 400 ? 'intro' : 'stuck');
    }
  };

  const onPress = (midi: number) => {
    void unlockAudio().then(() => playKey(midi));
    if (phase !== 'play' || !melody) return;
    if (latest.current.length >= melody.notes.length) return;
    latest.current = [...latest.current, midi];
    setPlayed(latest.current);
    if (latest.current.length === melody.notes.length)
      void submit(latest.current);
  };

  const replay = async () => {
    if (!melody) return;
    await playback.play(melody, { chord: false, light: true });
  };

  const guide =
    melody &&
    (phase === 'listen' || phase === 'count' || phase === 'play') &&
    showsGuideNote(shown)
      ? (melody.notes[0]?.midi ?? null)
      : null;
  const keyLights =
    phase === 'listen'
      ? shown.highlights
        ? playback.lights
        : undefined
      : playback.lights;
  const keyboardEnabled =
    !playback.playing &&
    (phase === 'play' ||
      phase === 'intro' ||
      phase === 'feedback' ||
      phase === 'over');

  const best = loggedIn ? Math.max(bestSoFar, run?.best ?? 0) : 0;

  let body;
  if (phase === 'intro') {
    body = (
      <div className="flex flex-col items-center text-center">
        <p className="text-lg mb-1">Short phrases, for as long as you last.</p>
        <p className="muted mb-4">
          You hear each one once. Wait a bar, then play it back. Get less than{' '}
          {formatPercent(ZEN_PASS_ACCURACY)} right and you lose one of your{' '}
          {ZEN_LIVES} lives.
        </p>
        <div className="mb-5">
          <SettingsLine settings={settings} onOpen={openSettings} />
        </div>
        <SoundReminder />
        <button
          type="button"
          className="btn btn-primary"
          disabled={starting}
          onClick={() => void start()}
        >
          Start Zen
        </button>
        <p className="muted text-xs mt-3">
          {best > 0 ? `Your best run is ${formatPoints(best)}. ` : ''}
          Zen doesn’t count toward your points or streak.
        </p>
      </div>
    );
  } else if (phase === 'listen' && melody) {
    body = (
      <div className="flex flex-col items-center gap-3 w-full">
        <p className="muted text-sm">Phrase {(run?.index ?? 0) + 1}</p>
        <Aids
          melody={melody}
          settings={runSettings}
          playing={playback.playing}
          active={playback.active}
          speller={speller}
        />
      </div>
    );
  } else if (phase === 'count') {
    body = (
      <div className="text-center">
        <p className="muted text-sm mb-1">Get ready</p>
        <p className="display text-6xl lamp" aria-live="polite">
          {count}
        </p>
      </div>
    );
  } else if (
    (phase === 'play' || phase === 'marking' || phase === 'stuck') &&
    melody
  ) {
    body = (
      <div className="text-center">
        <p className="display text-2xl mb-3">Your turn</p>
        <Slots count={melody.notes.length} filled={played.length} />
        {phase === 'stuck' && (
          <button
            type="button"
            className="btn btn-primary mt-4"
            onClick={() => void submit(played)}
          >
            Try again
          </button>
        )}
        {guide !== null && (
          <p className="muted text-sm mt-3">The dot marks the first note.</p>
        )}
      </div>
    );
  } else if ((phase === 'feedback' || phase === 'over') && last && melody) {
    body = (
      <div className="flex flex-col items-center gap-3 text-center">
        {phase === 'over' && <p className="display text-3xl">That’s it!</p>}
        <Slots
          count={last.marks.length}
          marks={last.marks}
          active={playback.playing ? playback.active : -1}
          large
        />
        <p>
          <span className="display text-2xl lamp">
            +{formatPoints(last.points)}
          </span>{' '}
          <span className="muted text-sm">
            ({formatPercent(last.accuracy)} accuracy)
          </span>
        </p>
        {last.lostLife && phase !== 'over' && (
          <p className="text-sm">You lost a life on that one.</p>
        )}
        {phase === 'over' && (
          <p className="muted">
            You scored {formatPoints(last.score)}.{' '}
            {!loggedIn
              ? 'Log in and we’ll remember your best run.'
              : last.score >= last.best && last.score > 0
                ? 'That’s your best run yet!'
                : `Your best is ${formatPoints(last.best)}.`}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            className="btn btn-quiet"
            disabled={playback.playing}
            onClick={() => void replay()}
          >
            Play answer
          </button>
          {phase === 'over' && !loggedIn && (
            <button type="button" className="btn btn-quiet" onClick={logIn}>
              Log in
            </button>
          )}
          {phase === 'feedback' && run ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={playback.playing}
              onClick={() => void playPhrase(run.seed, run.index, runSettings)}
            >
              Next phrase
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={playback.playing || starting}
              onClick={() => void start()}
            >
              Play again
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="screen">
        <header className="w-full flex items-baseline justify-between mb-4">
          <h1 className="display text-2xl">Zen</h1>
          {run && phase !== 'intro' && (
            <span className="flex items-center gap-3 text-sm">
              <span>
                <span className="muted">Score </span>
                {formatPoints(run.score)}
              </span>
              <Lives lives={run.lives} total={ZEN_LIVES} />
            </span>
          )}
        </header>
        <div className="w-full max-w-md flex-1 flex flex-col items-center justify-center">
          {body}
        </div>
        {error && (
          <p className="error text-sm mt-3 text-center" role="alert">
            {error}
          </p>
        )}
      </div>
      <Keyboard
        lights={keyLights}
        labels={
          showsKeyLabels(shown) ||
          (!playback.playing ? false : phase === 'feedback' || phase === 'over')
        }
        speller={speller}
        guide={guide}
        enabled={keyboardEnabled && listening}
        onPress={onPress}
      />
    </>
  );
};

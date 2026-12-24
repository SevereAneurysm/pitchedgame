import { useEffect, useRef, useState } from 'react';
import type { ZenPhraseResponse, ZenStartResponse } from '../../shared/api';
import {
  formatPercent,
  formatPoints,
  showsGuideNote,
  showsKeyLabels,
  ZEN_LIVES,
  type Settings,
} from '../../shared/game';
import { zenMelody, type Melody } from '../../shared/melody';
import { Keyboard } from '../components/Keyboard';
import { Lives, SettingsLine, Slots, SoundReminder } from '../components/bits';
import { usePlayback } from '../hooks/usePlayback';
import { errorText, isRetryable, request } from '../lib/api';
import { withRetry } from '../../shared/retry';
import { playKey, unlockAudio } from '../lib/audio';
import { spellerFor } from '../lib/spelling';
import { Aids } from './Memory';

type Phase =
  'intro' | 'listen' | 'count' | 'play' | 'marking' | 'feedback' | 'over';

type Run = {
  seed: string;
  index: number;
  score: number;
  lives: number;
  best: number;
};

type ZenProps = {
  /** Hidden screens stay mounted (so a run survives a tab switch) but ignore key presses. */
  visible: boolean;
  loggedIn: boolean;
  settings: Settings;
  bestSoFar: number;
  onBest: (best: number) => void;
  onActiveChange: (active: boolean) => void;
  openSettings: () => void;
};

const SILENT_BEATS = 4;

export const Zen = ({
  visible,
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
    try {
      await unlockAudio();
      const res = await request<ZenStartResponse>('/api/zen/start', {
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
      await playPhrase(fresh.seed, fresh.index, settings);
    } catch (e) {
      setError(errorText(e));
      setPhase('intro');
    }
  };

  const submit = async (notes: number[]) => {
    if (!run) return;
    setPhase('marking');
    try {
      const res = await withRetry(
        () =>
          request<ZenPhraseResponse>('/api/zen/phrase', {
            index: run.index,
            played: notes,
          }),
        isRetryable
      );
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
      // There are no marks to show, so go back to the start screen, where a new run can begin.
      setError(errorText(e));
      setPhase('intro');
    }
  };

  const onPress = (midi: number) => {
    void unlockAudio().then(() => playKey(midi));
    if (phase !== 'play' || !melody) return;
    const next = [...played, midi];
    setPlayed(next);
    if (next.length === melody.notes.length) void submit(next);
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

  let body;
  if (!loggedIn) {
    body = (
      <div className="text-center">
        <p className="display text-2xl mb-2">Log in to play</p>
        <p className="muted">Zen keeps your best run on your Reddit account.</p>
      </div>
    );
  } else if (phase === 'intro') {
    body = (
      <div className="flex flex-col items-center text-center">
        <p className="text-lg mb-1">Endless practice with short phrases.</p>
        <p className="muted mb-4">
          Hear each phrase once. After a bar of silence, play it back. A phrase
          under {formatPercent(0.6)} accuracy costs a life. You have {ZEN_LIVES}
          .
        </p>
        <div className="mb-5">
          <SettingsLine settings={settings} onOpen={openSettings} />
        </div>
        <SoundReminder />
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void start()}
        >
          Start Zen
        </button>
        <p className="muted text-xs mt-3">
          Best run: {formatPoints(Math.max(bestSoFar, run?.best ?? 0))}. Zen
          only counts toward your best run.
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
        <p
          className="display text-6xl"
          style={{ color: 'var(--lamp)' }}
          aria-live="polite"
        >
          {count}
        </p>
      </div>
    );
  } else if ((phase === 'play' || phase === 'marking') && melody) {
    body = (
      <div className="text-center">
        <p className="display text-2xl mb-3">Your turn</p>
        <Slots count={melody.notes.length} filled={played.length} />
        {guide !== null && (
          <p className="muted text-sm mt-3">The dot marks the first note.</p>
        )}
      </div>
    );
  } else if ((phase === 'feedback' || phase === 'over') && last && melody) {
    body = (
      <div className="flex flex-col items-center gap-3 text-center">
        {phase === 'over' && <p className="display text-3xl">Run over</p>}
        <Slots
          count={last.marks.length}
          marks={last.marks}
          active={playback.playing ? playback.active : -1}
          large
        />
        <p>
          <span className="display text-2xl" style={{ color: 'var(--lamp)' }}>
            +{formatPoints(last.points)}
          </span>{' '}
          <span className="muted text-sm">
            ({formatPercent(last.accuracy)} accuracy)
          </span>
        </p>
        {last.lostLife && phase !== 'over' && (
          <p className="text-sm">That one cost a life.</p>
        )}
        {phase === 'over' && (
          <p className="muted">
            Final score {formatPoints(last.score)}.{' '}
            {last.newBest
              ? 'A new best run!'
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
              disabled={playback.playing}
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
      <div className="flex-1 overflow-y-auto px-4 pt-3 pb-4 flex flex-col items-center">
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
          <p
            className="text-sm mt-3 text-center"
            style={{ color: 'var(--red)' }}
            role="alert"
          >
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
        enabled={keyboardEnabled && visible}
        onPress={onPress}
      />
    </>
  );
};

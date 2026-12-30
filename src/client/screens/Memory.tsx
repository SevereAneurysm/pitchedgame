import { useCallback, useRef, useState, type ReactNode } from 'react';
import type {
  ListenRequest,
  ListenResponse,
  MemoryState,
  MemoryStateResponse,
  PressResponse,
  SubmitResponse,
  UserStats,
} from '../../shared/api';
import { puzzleName } from '../../shared/daily';
import {
  formatPercent,
  formatPoints,
  MAX_POINTS,
  MEMORY_LISTENS,
  resultLine,
  showsGuideNote,
  showsKeyLabels,
  type Settings,
} from '../../shared/game';
import type { Melody } from '../../shared/melody';
import { formatClock } from '../../shared/pitch';
import { syncPresses, type PendingPress } from '../../shared/press';
import { Aids } from '../components/Aids';
import {
  DeletedNote,
  PuzzleHeader,
  SettingsLine,
  Slots,
  SoundReminder,
  StandingLine,
  Stat,
} from '../components/bits';
import { Keyboard } from '../components/Keyboard';
import { ShareCard } from '../components/ShareCard';
import { usePlayback } from '../hooks/usePlayback';
import { ApiError, errorText, request, requestSafely } from '../lib/api';
import { playKey, unlockAudio } from '../lib/audio';
import { keyName, spellerFor } from '../lib/spelling';
import { PracticeMemory } from './PracticeMemory';

type MemoryProps = {
  puzzle: number;
  /** "Pitched #number", or null before launch (a preview). */
  number: number | null;
  memory: MemoryState;
  setMemory: (memory: MemoryState) => void;
  settings: Settings;
  setStats: (stats: UserStats) => void;
  openSettings: () => void;
  /** Whether a finished game can be shared: logged in, and not an old puzzle. */
  canShare: boolean;
  /** What to do next, at the bottom of a finished or missed puzzle. */
  endCard: (finished: boolean) => ReactNode;
  /** The server says this puzzle has moved on (midnight passed): load it again. */
  onStale: () => void;
  /** While this is waiting for the server or playing the melody, leave its state alone. */
  onBusy: (busy: boolean) => void;
  /** Whether key presses should reach this screen. */
  active: boolean;
};

const melodyOf = (memory: MemoryState): Melody | null =>
  'melody' in memory ? memory.melody : null;

const sendPress = async (press: PendingPress): Promise<number> =>
  (await request<PressResponse>('/api/memory/press', press)).saved;

const waitBeforeRetry = (attempt: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, 300 * attempt));

/** A new ID for each listen, so one that has to be sent twice only uses up one. */
const newListen = (): ListenRequest => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
});

export const Memory = (props: MemoryProps) => {
  const { puzzle, memory, setMemory, settings } = props;
  const playback = usePlayback();
  const [played, setPlayed] = useState<number[]>(() =>
    memory.status === 'playing' ? memory.played : []
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replay, setReplay] = useState<'answer' | 'mine' | null>(null);
  const [writing, setWriting] = useState(false);
  const onWritingChange = useCallback((on: boolean) => setWriting(on), []);
  const [practising, setPractising] = useState(false);
  // Told once if there's no sound. After that they can go on without it if they want to.
  const warned = useRef(false);
  // Key presses are sent one after another, so the server always gets them in order.
  const pressQueue = useRef<Promise<unknown>>(Promise.resolve());
  // What the player has pressed, and how many of those presses the server says it has saved.
  const playedRef = useRef<number[]>(played);
  const savedRef = useRef(
    memory.status === 'playing' ? memory.played.length : 0
  );

  const melody = melodyOf(memory);
  const speller = spellerFor(melody);
  const locked =
    memory.status === 'listening' || memory.status === 'playing'
      ? memory.settings
      : null;
  const active: Settings = locked
    ? { ...locked, labels: settings.labels }
    : settings;
  const noteCount = melody?.notes.length ?? 8;

  // ----- Actions -----

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    props.onBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(errorText(e));
      if (e instanceof ApiError && e.status === 400) props.onStale();
    } finally {
      setBusy(false);
      props.onBusy(false);
    }
  };

  /** Checks there's sound before a listen is used up. */
  const soundWorks = async (): Promise<boolean> => {
    if ((await unlockAudio()) || warned.current) return true;
    warned.current = true;
    setError(
      'There’s no sound yet. Check your volume and any other apps playing, then tap again.'
    );
    return false;
  };

  const enterPlay = async () => {
    const res = await requestSafely<MemoryStateResponse>(
      '/api/memory/ready',
      {}
    );
    const resumed = res.memory.status === 'playing' ? res.memory.played : [];
    playedRef.current = resumed;
    savedRef.current = resumed.length;
    setPlayed(resumed);
    setMemory(res.memory);
  };

  const listen = (state: Extract<MemoryState, { status: 'listening' }>) =>
    run(async () => {
      if (!(await soundWorks())) return;
      const res = await requestSafely<ListenResponse>(
        '/api/memory/listen',
        newListen()
      );
      setMemory({ ...state, listens: res.listens });
      setBusy(false);
      await playback.play(state.melody, {
        chord: true,
        light: state.settings.highlights,
      });
      if (res.listens >= MEMORY_LISTENS) await enterPlay();
    });

  const start = () =>
    run(async () => {
      if (!(await soundWorks())) return;
      const res = await requestSafely<MemoryStateResponse>(
        '/api/memory/start',
        { settings }
      );
      const state = res.memory;
      if (state.status === 'playing') {
        // Already under way in another tab: pick up from there.
        await enterPlay();
        return;
      }
      setMemory(state);
      if (state.status === 'listening' && state.listens < MEMORY_LISTENS) {
        setBusy(false);
        await listen(state);
      }
    });

  const submit = (notes: number[]) =>
    run(async () => {
      await pressQueue.current;
      // Sending it twice is safe: the server hands back the first result.
      const res = await requestSafely<SubmitResponse>('/api/memory/submit', {
        played: notes,
      });
      setMemory(res.memory);
      props.setStats(res.stats);
    });

  const onPress = (midi: number) => {
    void unlockAudio().then(() => playKey(midi));
    if (memory.status !== 'playing' || busy) return;
    // From the ref, not the state: two quick presses can arrive before the screen redraws.
    if (playedRef.current.length >= noteCount) return;
    const next = [...playedRef.current, midi];
    playedRef.current = next;
    setPlayed(next);
    if (next.length === noteCount) {
      void submit(next);
    } else {
      // Each press is saved as you go, so reopening the post can't undo a wrong key.
      // Any earlier press the server missed is sent again first, in order.
      pressQueue.current = pressQueue.current.then(async () => {
        savedRef.current = await syncPresses(
          playedRef.current,
          savedRef.current,
          noteCount,
          sendPress,
          waitBeforeRetry
        );
      });
    }
  };

  const playAnswer = async (mine: boolean) => {
    if (!melody) return;
    await unlockAudio();
    setReplay(mine ? 'mine' : 'answer');
    if (mine && memory.status === 'done') {
      await playback.play(melody, {
        chord: false,
        light: true,
        midis: memory.result.played,
        colors: memory.result.marks,
      });
    } else {
      await playback.play(melody, { chord: false, light: true });
    }
    setReplay(null);
  };

  const practise = () => {
    playback.stop();
    setReplay(null);
    setPractising(true);
  };

  // ----- What the keyboard shows -----

  const listening = memory.status === 'listening';
  const keyboardEnabled =
    memory.status === 'playing' ||
    memory.status === 'new' ||
    memory.status === 'done' ||
    memory.status === 'missed' ||
    memory.status === 'deleted';
  const guide =
    melody &&
    (memory.status === 'listening' || memory.status === 'playing') &&
    showsGuideNote(active)
      ? (melody.notes[0]?.midi ?? null)
      : null;
  const lights = listening
    ? active.highlights
      ? playback.lights
      : undefined
    : playback.lights;
  const labels = replay === 'answer' || showsKeyLabels(active);

  // ----- Screens -----

  let body: ReactNode;

  if (memory.status === 'new') {
    body = (
      <Centered>
        <p className="text-lg mb-1">
          Listen to a short melody, then play it back from memory.
        </p>
        <p className="muted mb-4">
          You can hear it {MEMORY_LISTENS} times. After that, every key you
          press counts!
        </p>
        <div className="mb-5">
          <SettingsLine settings={settings} onOpen={props.openSettings} />
        </div>
        <SoundReminder />
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void start()}
        >
          Start listening
        </button>
        <p className="muted text-xs mt-3">
          You can’t change your settings once you start.
        </p>
      </Centered>
    );
  } else if (memory.status === 'listening') {
    const left = MEMORY_LISTENS - memory.listens;
    body = (
      <div className="flex flex-col items-center gap-3 w-full">
        <p className="muted text-sm">
          {playback.playing
            ? `Listen ${memory.listens} of ${MEMORY_LISTENS}`
            : memory.listens === 0
              ? 'Ready when you are.'
              : left === 0
                ? 'That was your last listen.'
                : `${left} ${left === 1 ? 'listen' : 'listens'} left.`}
        </p>
        <Aids
          melody={memory.melody}
          settings={memory.settings}
          playing={playback.playing}
          active={playback.active}
          speller={speller}
        />
        {!playback.playing && (
          <div className="flex flex-wrap justify-center gap-2">
            {left > 0 && (
              <button
                type="button"
                className={`btn ${memory.listens === 0 ? 'btn-primary' : 'btn-quiet'}`}
                disabled={busy}
                onClick={() => void listen(memory)}
              >
                {memory.listens === 0 ? 'Listen' : 'Listen again'}
              </button>
            )}
            {memory.listens > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void run(enterPlay)}
              >
                I’m ready to play
              </button>
            )}
          </div>
        )}
      </div>
    );
  } else if (memory.status === 'playing') {
    body = (
      <Centered>
        <p className="display text-2xl mb-1">Your turn</p>
        <p className="muted mb-4">
          Play all {noteCount} notes from memory.
          {guide !== null ? ' The dot marks the first one.' : ''}
        </p>
        <Slots count={noteCount} filled={played.length} />
        {busy && <p className="muted text-sm mt-3">Marking…</p>}
        {!busy && played.length >= noteCount && (
          <button
            type="button"
            className="btn btn-primary mt-4"
            onClick={() => void submit(played)}
          >
            See how I did
          </button>
        )}
      </Centered>
    );
  } else if (memory.status === 'done') {
    const r = memory.result;
    body = (
      <div className="flex flex-col items-center gap-4 w-full">
        <Slots
          count={r.marks.length}
          marks={r.marks}
          active={replay ? playback.active : -1}
          large
        />
        <div className="text-center">
          <div className="display text-5xl leading-none">
            {formatPoints(r.points)}
          </div>
          <div className="muted text-sm mt-1">
            out of {formatPoints(MAX_POINTS)} points
          </div>
          <StandingLine standing={memory.standing} />
        </div>
        <div className="stat-grid w-full">
          <Stat value={formatPercent(r.accuracy)} label="Accuracy" />
          <Stat value={`${r.multiplier.toFixed(1)}x`} label="Multiplier" />
          <Stat
            value={r.seconds === undefined ? '–' : formatClock(r.seconds)}
            label="Time"
          />
        </div>
        {props.endCard(true)}
        {props.canShare && (
          <ShareCard
            mode="memory"
            line={resultLine({ ...r, number: props.number })}
            commented={r.commented}
            onPosted={() =>
              setMemory({ ...memory, result: { ...r, commented: true } })
            }
            onWritingChange={onWritingChange}
          />
        )}
        <div className="w-full text-center">
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-quiet btn-tight flex-1"
              disabled={playback.playing}
              onClick={() => void playAnswer(false)}
            >
              Play answer
            </button>
            <button
              type="button"
              className="btn btn-quiet btn-tight flex-1"
              disabled={playback.playing}
              onClick={() => void playAnswer(true)}
            >
              Play mine
            </button>
            <button
              type="button"
              className="btn btn-quiet btn-tight flex-1"
              onClick={practise}
            >
              Practise it
            </button>
          </div>
          <p className="muted text-xs mt-2">
            The melody was in {keyName(memory.melody)}.
          </p>
        </div>
      </div>
    );
  } else if (memory.status === 'deleted') {
    body = (
      <Centered>
        <DeletedNote game="Memory" />
        {props.endCard(false)}
      </Centered>
    );
  } else {
    body = (
      <Centered>
        <p className="display text-2xl mb-1">This one’s over</p>
        <p className="muted mb-4">
          You didn’t play Memory in {puzzleName(props.number)}, but you can
          still try it for practice.
        </p>
        <div className="flex gap-2 mb-5">
          <button type="button" className="btn btn-quiet" onClick={practise}>
            Practise it
          </button>
          <button
            type="button"
            className="btn btn-quiet"
            disabled={playback.playing}
            onClick={() => void playAnswer(false)}
          >
            Play answer
          </button>
        </div>
        {props.endCard(false)}
      </Centered>
    );
  }

  if (practising && melody)
    return (
      <PracticeMemory
        melody={melody}
        settings={settings}
        openSettings={props.openSettings}
        active={props.active}
        onClose={() => setPractising(false)}
      />
    );

  return (
    <>
      <div className="screen">
        <PuzzleHeader puzzle={puzzle} number={props.number} />
        <div className="w-full max-w-md flex-1 flex flex-col items-center justify-center">
          {body}
        </div>
        {error && (
          <p className="error text-sm mt-3 text-center" role="alert">
            {error}
          </p>
        )}
      </div>
      {!writing && (
        <Keyboard
          lights={lights}
          labels={labels}
          speller={speller}
          guide={guide}
          enabled={keyboardEnabled && !playback.playing && props.active}
          onPress={onPress}
        />
      )}
    </>
  );
};

// ----- Pieces -----

const Centered = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col items-center text-center w-full">
    {children}
  </div>
);

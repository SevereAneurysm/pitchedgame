import { useCallback, useRef, useState, type ReactNode } from 'react';
import type {
  MemoryState,
  MemoryStateResponse,
  ListenResponse,
  PressResponse,
  SubmitResponse,
  UserStats,
} from '../../shared/api';
import {
  formatPercent,
  formatPoints,
  MEMORY_LISTENS,
  MAX_POINTS,
  resultLine,
  showsGuideNote,
  showsKeyLabels,
  type Settings,
} from '../../shared/game';
import { puzzleName } from '../../shared/daily';
import type { Melody } from '../../shared/melody';
import { syncPresses, type PendingPress } from '../../shared/press';
import { Keyboard } from '../components/Keyboard';
import { Staff } from '../components/Staff';
import {
  KeepGuestGame,
  NoteNames,
  PuzzleHeader,
  SettingsLine,
  Slots,
  SoundReminder,
  Stat,
} from '../components/bits';
import { CommentComposer } from '../components/CommentComposer';
import { JoinButton } from '../components/JoinButton';
import { NextUp } from '../components/NextUp';
import { usePlayback } from '../hooks/usePlayback';
import { errorText, isRetryable, request } from '../lib/api';
import { withRetry } from '../../shared/retry';
import { playKey, unlockAudio } from '../lib/audio';
import { keyName, spellerFor } from '../lib/spelling';

type MemoryProps = {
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
  memory: MemoryState;
  setMemory: (memory: MemoryState) => void;
  settings: Settings;
  stats: UserStats;
  setStats: (stats: UserStats) => void;
  openSettings: () => void;
  /** Tuning, if there's still something to do there. */
  other: { label: string; onOpen: () => void } | null;
  goZen: () => void;
  visible: boolean;
};

const melodyOf = (memory: MemoryState): Melody | null =>
  'melody' in memory ? memory.melody : null;

const sendPress = async (press: PendingPress): Promise<number> =>
  (await request<PressResponse>('/api/memory/press', press)).saved;

const waitBeforeRetry = (attempt: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, 300 * attempt));

export const Memory = (props: MemoryProps) => {
  const { puzzle, memory, setMemory, settings, loggedIn } = props;
  const playback = usePlayback();
  const [played, setPlayed] = useState<number[]>(() =>
    memory.status === 'playing' ? memory.played : []
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replay, setReplay] = useState<'answer' | 'mine' | null>(null);
  const [composing, setComposing] = useState(false);
  const onComposerOpen = useCallback((open: boolean) => setComposing(open), []);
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
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const enterPlay = async () => {
    const res = await request<MemoryStateResponse>('/api/memory/ready', {});
    const resumed = res.memory.status === 'playing' ? res.memory.played : [];
    playedRef.current = resumed;
    savedRef.current = resumed.length;
    setPlayed(resumed);
    setMemory(res.memory);
  };

  const listen = (state: Extract<MemoryState, { status: 'listening' }>) =>
    run(async () => {
      await unlockAudio();
      const res = await request<ListenResponse>('/api/memory/listen', {});
      const next = { ...state, listens: res.listens };
      setMemory(next);
      setBusy(false);
      await playback.play(state.melody, {
        chord: true,
        light: state.settings.highlights,
      });
      if (res.listens >= MEMORY_LISTENS) await enterPlay();
    });

  const start = () =>
    run(async () => {
      await unlockAudio();
      const res = await request<MemoryStateResponse>('/api/memory/start', {
        settings,
      });
      setMemory(res.memory);
      if (
        res.memory.status === 'listening' &&
        res.memory.listens < MEMORY_LISTENS
      ) {
        setBusy(false);
        await listen(res.memory);
      }
    });

  const submit = (notes: number[]) =>
    run(async () => {
      await pressQueue.current;
      // The server hands back the first result on a repeat submit, so retrying is safe.
      const res = await withRetry(
        () => request<SubmitResponse>('/api/memory/submit', { played: notes }),
        isRetryable
      );
      setMemory(res.memory);
      props.setStats(res.stats);
    });

  const onPress = (midi: number) => {
    void unlockAudio().then(() => playKey(midi));
    if (memory.status !== 'playing' || busy) return;
    if (played.length >= noteCount) return;
    const next = [...played, midi];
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

  // ----- What the keyboard shows -----

  const listening = memory.status === 'listening';
  const keyboardEnabled =
    memory.status === 'playing' ||
    memory.status === 'new' ||
    memory.status === 'done' ||
    memory.status === 'missed';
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
          You can listen {MEMORY_LISTENS} times. Then play all {noteCount}{' '}
          notes. Every key press counts.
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
          Starting locks your settings for today’s puzzle.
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
              : `You’ve listened ${memory.listens} of ${MEMORY_LISTENS} times.`}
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
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void listen(memory)}
              >
                {memory.listens === 0
                  ? 'Listen'
                  : `Listen again (${left} left)`}
              </button>
            )}
            {memory.listens > 0 && (
              <button
                type="button"
                className="btn btn-quiet"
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
          {guide !== null ? ' The dot marks the first note.' : ''}
        </p>
        <Slots count={noteCount} filled={played.length} />
        {busy && <p className="muted text-sm mt-3">Marking…</p>}
        {!busy && error && played.length === noteCount && (
          <button
            type="button"
            className="btn btn-primary mt-4"
            onClick={() => void submit(played)}
          >
            Try again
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
            points out of {formatPoints(MAX_POINTS)}
          </div>
        </div>
        <div className="stat-grid w-full">
          <Stat value={formatPercent(r.accuracy)} label="Accuracy" />
          <Stat value={`${r.multiplier.toFixed(1)}x`} label="Multiplier" />
          <Stat value={String(props.stats.streak)} label="Day streak" />
        </div>
        <div className="flex gap-2 w-full">
          <button
            type="button"
            className="btn btn-primary flex-1"
            disabled={playback.playing}
            onClick={() => void playAnswer(false)}
          >
            Play answer
          </button>
          <button
            type="button"
            className="btn btn-quiet flex-1"
            disabled={playback.playing}
            onClick={() => void playAnswer(true)}
          >
            Play mine
          </button>
        </div>
        {memory.melody && (
          <p className="muted text-xs -mt-2">
            The melody was in {keyName(memory.melody)}.
          </p>
        )}
        {!loggedIn && <KeepGuestGame />}
        {loggedIn && puzzle === props.today && (
          <div className="w-full">
            <CommentComposer
              mode="memory"
              line={resultLine({ ...r, number: props.number })}
              commented={r.commented}
              onPosted={() =>
                setMemory({ ...memory, result: { ...r, commented: true } })
              }
              onOpenChange={onComposerOpen}
            />
          </div>
        )}
        {loggedIn && !props.joined && (
          <JoinButton subreddit={props.subreddit} onJoined={props.onJoined} />
        )}
        {props.reminderOffer}
        <NextUp {...props} />
      </div>
    );
  } else {
    body = (
      <Centered>
        <p className="display text-2xl mb-1">This puzzle has ended</p>
        <p className="muted mb-4">
          You didn’t play {puzzleName(props.number)}. You can still hear how it
          went.
        </p>
        <button
          type="button"
          className="btn btn-primary mb-3"
          disabled={playback.playing}
          onClick={() => void playAnswer(false)}
        >
          Play answer
        </button>
        <NextUp {...props} />
      </Centered>
    );
  }

  return (
    <>
      <div className="flex-1 overflow-y-auto px-4 pt-3 pb-4 flex flex-col items-center">
        <PuzzleHeader puzzle={puzzle} number={props.number} />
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
      {!composing && (
        <Keyboard
          lights={lights}
          labels={labels}
          speller={speller}
          guide={guide}
          enabled={keyboardEnabled && !playback.playing && props.visible}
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

/** The aids for this player's settings. They only appear while the melody plays. */
export const Aids = ({
  melody,
  settings,
  playing,
  active,
  speller,
}: {
  melody: Melody;
  settings: Settings;
  playing: boolean;
  active: number;
  speller: ReturnType<typeof spellerFor>;
}) => {
  const visual = settings.sheet || settings.names;
  return (
    <div
      className="w-full rounded-2xl flex flex-col items-center justify-center gap-3 px-3 py-3"
      style={{ background: 'var(--ink-2)', minHeight: visual ? 120 : 64 }}
    >
      {playing && settings.sheet && (
        <Staff melody={melody} speller={speller} active={active} />
      )}
      {playing && settings.names && (
        <NoteNames melody={melody} speller={speller} active={active} />
      )}
      {!playing && visual && (
        <p className="muted text-sm">
          The notes show here while the melody plays.
        </p>
      )}
      {!visual && (
        <p className="muted text-sm text-center">
          {settings.highlights
            ? 'Watch the keys light up as the melody plays.'
            : playing
              ? 'Ears only for this one.'
              : 'Ear only. No aids, double points.'}
        </p>
      )}
    </div>
  );
};

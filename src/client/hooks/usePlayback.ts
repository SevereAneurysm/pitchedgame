import { useCallback, useEffect, useRef, useState } from 'react';
import { melodyTiming, type Melody } from '../../shared/melody';
import { playSequence } from '../lib/audio';
import type { KeyState } from '../components/Keyboard';

type PlayOptions = {
  /** Play the key chord first. */
  chord: boolean;
  /** Light up the keys as they play. */
  light: boolean;
  /** Play these keys instead of the melody's (same rhythm), e.g. your own attempt. */
  midis?: readonly number[];
  /** Colour for each lit key (defaults to lamp light). */
  colors?: readonly KeyState[];
};

/** Plays melodies and tracks which note is sounding, for lighting keys and notes. */
export const usePlayback = () => {
  const [active, setActive] = useState(-1);
  const [lights, setLights] = useState<ReadonlyMap<number, KeyState>>(
    new Map()
  );
  const [playing, setPlaying] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const resolveRef = useRef<(() => void) | null>(null);

  const finish = useCallback(() => {
    stopRef.current = null;
    setPlaying(false);
    setActive(-1);
    setLights(new Map());
    const resolve = resolveRef.current;
    resolveRef.current = null;
    resolve?.();
  }, []);

  const stop = useCallback(() => {
    stopRef.current?.();
    finish();
  }, [finish]);

  const play = useCallback(
    (melody: Melody, options: PlayOptions): Promise<void> => {
      stop();
      const timing = melodyTiming(melody);
      const midis = options.midis ?? melody.notes.map((n) => n.midi);
      setPlaying(true);
      return new Promise<void>((resolve) => {
        resolveRef.current = resolve;
        stopRef.current = playSequence({
          notes: midis.map((midi, i) => ({
            midi,
            start: timing.starts[i] ?? 0,
            duration: timing.durations[i] ?? 0.5,
          })),
          ...(options.chord ? { chord: melody.chord } : {}),
          onNote: (index) => {
            setActive(index);
            const midi = midis[index];
            if (options.light) {
              setLights(
                index >= 0 && midi !== undefined
                  ? new Map([[midi, options.colors?.[index] ?? 'lit']])
                  : new Map()
              );
            }
          },
          onDone: finish,
        });
      });
    },
    [finish, stop]
  );

  useEffect(() => () => stopRef.current?.(), []);

  return { active, lights, playing, play, stop };
};

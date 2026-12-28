import { useEffect, useRef, useState } from 'react';
import { KEYBOARD, WHITE_KEY_COUNT } from '../../shared/music';
import type { Speller } from '../lib/spelling';

export type KeyState = 'lit' | 'pressed' | 'green' | 'yellow' | 'red';

type KeyboardProps = {
  /** Keys the game is lighting up, by MIDI number. */
  lights?: ReadonlyMap<number, KeyState> | undefined;
  /** Show small note names on the keys. */
  labels: boolean;
  /** Show which letter on a computer plays each key instead. */
  computerKeys?: boolean;
  speller: Speller;
  /** A key marked with a dot (the guide note). */
  guide?: number | null;
  /** When false, keys don't respond. */
  enabled: boolean;
  onPress?: (midi: number) => void;
};

// Computer keyboard: the usual "piano on the home row" layout.
const COMPUTER_KEYS: Record<string, number> = {
  a: 60,
  w: 61,
  s: 62,
  e: 63,
  d: 64,
  f: 65,
  t: 66,
  g: 67,
  y: 68,
  h: 69,
  u: 70,
  j: 71,
  k: 72,
  o: 73,
  l: 74,
  p: 75,
  ';': 76,
};
const LETTERS = new Map(
  Object.entries(COMPUTER_KEYS).map(([letter, midi]) => [
    midi,
    letter.toUpperCase(),
  ])
);

const BLACK_WIDTH = 0.62; // as a share of a white key

export const Keyboard = ({
  lights,
  labels,
  computerKeys = false,
  speller,
  guide,
  enabled,
  onPress,
}: KeyboardProps) => {
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());
  const timers = useRef(new Map<number, number>());

  const press = (midi: number) => {
    if (!enabled || !onPress) return;
    onPress(midi);
    setPressed((prev) => new Set(prev).add(midi));
    const old = timers.current.get(midi);
    if (old) window.clearTimeout(old);
    timers.current.set(
      midi,
      window.setTimeout(() => {
        setPressed((prev) => {
          const next = new Set(prev);
          next.delete(midi);
          return next;
        });
      }, 160)
    );
  };

  const pressRef = useRef(press);
  useEffect(() => {
    pressRef.current = press;
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey)
        return;
      const target = event.target;
      if (
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLInputElement
      )
        return;
      const midi = COMPUTER_KEYS[event.key.toLowerCase()];
      if (midi !== undefined) pressRef.current(midi);
    };
    window.addEventListener('keydown', onKey);
    const pending = timers.current;
    return () => {
      window.removeEventListener('keydown', onKey);
      pending.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const whiteWidth = 100 / WHITE_KEY_COUNT;

  return (
    <div
      className="keyboard"
      data-disabled={!enabled}
      role="group"
      aria-label="Piano keyboard, C4 to E5"
    >
      {KEYBOARD.map((key) => {
        const note = speller.spell(key.midi);
        const name = `${note.letter}${note.accidental}${note.octave}`;
        const state =
          lights?.get(key.midi) ??
          (pressed.has(key.midi) ? 'pressed' : undefined);
        const left = key.black
          ? (key.whiteIndex + 1) * whiteWidth - (whiteWidth * BLACK_WIDTH) / 2
          : key.whiteIndex * whiteWidth;
        return (
          <button
            key={key.midi}
            type="button"
            className={`key ${key.black ? 'key-black' : 'key-white'}`}
            style={{
              left: `${left}%`,
              width: `calc(${key.black ? whiteWidth * BLACK_WIDTH : whiteWidth}% - ${key.black ? 0 : 2}px)`,
              marginLeft: key.black ? 0 : 1,
            }}
            data-state={state}
            aria-label={name}
            aria-disabled={!enabled}
            tabIndex={enabled ? 0 : -1}
            onPointerDown={(event) => {
              event.preventDefault();
              press(key.midi);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                // Holding the key down is one press, not a run of them.
                if (!event.repeat) press(key.midi);
              }
            }}
          >
            {guide === key.midi && (
              <span className="guide-dot" aria-hidden="true" />
            )}
            {computerKeys && (
              <span className="key-label" aria-hidden="true">
                {LETTERS.get(key.midi)}
              </span>
            )}
            {labels && !computerKeys && (
              <span className="key-label" aria-hidden="true">
                {note.letter}
                {note.accidental}
                <sub>{note.octave}</sub>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

// Small display pieces: headers, note-name chips, mark slots, lives, panels.

import type { ReactNode } from 'react';
import { puzzleDateLabel, puzzleName } from '../../shared/daily';
import { isEarOnly, multiplier, type Settings } from '../../shared/game';
import type { Melody } from '../../shared/melody';
import type { TuningMark } from '../../shared/pitch';
import { logIn } from '../lib/login';
import type { Speller } from '../lib/spelling';

export const PuzzleHeader = ({
  puzzle,
  number,
}: {
  puzzle: number;
  number: number | null;
}) => (
  <header className="w-full flex items-baseline justify-between mb-4">
    <h1 className="display text-2xl">{puzzleName(number)}</h1>
    <span className="muted text-sm">{puzzleDateLabel(puzzle)}</span>
  </header>
);

/** For what needs an account (Zen): why, and a button that opens Reddit's log-in. */
export const LogInToPlay = ({ why }: { why: string }) => (
  <div className="flex-1 flex flex-col items-center justify-center text-center gap-3">
    <p className="display text-2xl">Log in to play</p>
    <p className="muted">{why}</p>
    <button type="button" className="btn btn-primary" onClick={logIn}>
      Log in
    </button>
  </div>
);

/**
 * Under a game played logged out: it isn't saved yet. Logging in keeps it (see App's claim),
 * and opens the streak, sharing and leaderboards.
 */
export const KeepGuestGame = () => (
  <div className="stat w-full text-center flex flex-col items-center gap-2">
    <p className="font-semibold">This game isn’t saved yet</p>
    <p className="muted text-sm">
      Log in to Reddit to keep it, start a daily streak, share your result and
      join the leaderboard.
    </p>
    <button type="button" className="btn btn-primary w-full" onClick={logIn}>
      Log in to keep it
    </button>
  </div>
);

export const Stat = ({ value, label }: { value: string; label: string }) => (
  <div className="stat text-center">
    <div className="stat-value">{value}</div>
    <div className="stat-label">{label}</div>
  </div>
);

export const NoteNames = ({
  melody,
  speller,
  active,
}: {
  melody: Melody;
  speller: Speller;
  active: number;
}) => (
  <div
    className="flex flex-wrap justify-center gap-1.5"
    aria-label="The melody as note names"
  >
    {melody.notes.map((note, i) => {
      const s = speller.spell(note.midi);
      return (
        <span key={i} className="chip" data-active={i === active}>
          {s.letter}
          {s.accidental}
          <sub>{s.octave}</sub>
        </span>
      );
    })}
  </div>
);

type SlotsProps = {
  count: number;
  /** How many notes have been played so far. */
  filled?: number;
  marks?: readonly TuningMark[];
  /** Highlight one slot (during a replay). */
  active?: number;
  large?: boolean;
};

export const Slots = ({
  count,
  filled = 0,
  marks,
  active = -1,
  large = false,
}: SlotsProps) => (
  <div
    className={`slots ${large ? 'slots-lg' : ''}`}
    role="img"
    aria-label={marksLabel(count, filled, marks)}
  >
    {Array.from({ length: count }, (_, i) => (
      <span
        key={i}
        className="slot"
        data-filled={!marks && i < filled}
        data-mark={marks?.[i]}
        data-active={i === active}
      />
    ))}
  </div>
);

const marksLabel = (
  count: number,
  filled: number,
  marks?: readonly TuningMark[]
): string => {
  if (!marks) return `${filled} of ${count} notes played`;
  const green = marks.filter((m) => m === 'green' || m === 'bullseye').length;
  const yellow = marks.filter((m) => m === 'yellow').length;
  return `${green} right, ${yellow} close, ${count - green - yellow} wrong`;
};

export const Lives = ({ lives, total }: { lives: number; total: number }) => (
  <span
    className="hearts"
    aria-label={`${lives} of ${total} lives left`}
    style={{ color: 'var(--red)' }}
  >
    {Array.from({ length: total }, (_, i) => (
      <span key={i} className={i < lives ? '' : 'heart-lost'}>
        ♥
      </span>
    ))}
  </span>
);

export const Sheet = ({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) => (
  <div className="sheet-backdrop" onClick={onClose}>
    <div
      className="sheet"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between mb-2">
        <h2 className="display text-2xl">{title}</h2>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label="Close"
        >
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path
              d="M5 5l10 10M15 5L5 15"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
      {children}
    </div>
  </div>
);

const aidsText = (s: Settings): string => {
  const on = [
    s.highlights ? 'key highlights' : null,
    s.sheet ? 'sheet music' : null,
    s.names ? 'note names' : null,
  ].filter((a) => a !== null);
  if (isEarOnly(s))
    return s.guide
      ? 'Ear only, with the guide note'
      : 'Ear only, no guide note';
  const list =
    on.length > 1
      ? `${on.slice(0, -1).join(', ')} and ${on[on.length - 1]}`
      : (on[0] ?? '');
  return `With ${list}`;
};

/** Shown before anything plays: a listen is used up even if the phone is muted. */
export const SoundReminder = () => (
  <p className="text-sm mb-3 text-balance">
    Turn your sound on. An iPhone on silent may not play it.
  </p>
);

/** The current difficulty at a glance; opens Settings. */
export const SettingsLine = ({
  settings,
  onOpen,
}: {
  settings: Settings;
  onOpen: () => void;
}) => (
  <button
    type="button"
    onClick={onOpen}
    className="flex items-center gap-3 rounded-2xl px-4 py-2.5 text-left"
    style={{ background: 'var(--ink-2)' }}
  >
    <span className="display text-2xl" style={{ color: 'var(--lamp)' }}>
      {multiplier(settings).toFixed(1)}x
    </span>
    <span>
      <span className="block text-sm">{aidsText(settings)}</span>
      <span className="block muted text-xs">Change settings</span>
    </span>
  </button>
);

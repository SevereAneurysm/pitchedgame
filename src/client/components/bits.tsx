// Small display pieces: headers, note-name chips, mark slots, lives, panels.

import { useEffect, useRef, type ReactNode } from 'react';
import { puzzleDateLabel, puzzleName } from '../../shared/daily';
import type { Standing } from '../../shared/api';
import {
  formatPoints,
  isEarOnly,
  multiplier,
  type Settings,
} from '../../shared/game';
import type { Melody } from '../../shared/melody';
import type { TuningMark } from '../../shared/pitch';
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

/** Your place on the day's leaderboard. */
export const StandingLine = ({ standing }: { standing: Standing | null }) => {
  if (!standing) return null; // Logged out.
  const { rank, players } = standing;
  return (
    <p className="text-sm mt-2">
      {players === 1
        ? 'You’re the first to finish!'
        : rank === 1
          ? `Top of today’s leaderboard, out of ${formatPoints(players)}!`
          : `#${formatPoints(rank)} of ${formatPoints(players)} so far`}
    </p>
  );
};

/** In place of a game that was started before the player deleted their data. */
export const DeletedNote = ({ game }: { game: string }) => (
  <>
    <p className="display text-2xl mb-1">This one’s closed</p>
    <p className="muted mb-4 text-balance">
      You’d already started today’s {game} when you deleted your data, so you
      can’t play it again. There’s a new one tomorrow!
    </p>
  </>
);

/** The top of a practice screen, with the way out. */
export const PracticeHeader = ({ onClose }: { onClose: () => void }) => (
  <header className="w-full flex items-center justify-between gap-3 mb-4">
    <div>
      <h1 className="display text-2xl">Practice</h1>
      <p className="muted text-sm">This won’t change your score.</p>
    </div>
    <button
      type="button"
      className="btn btn-quiet btn-tight px-4"
      onClick={onClose}
    >
      Done
    </button>
  </header>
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
}) => {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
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
};

const aidsText = (s: Settings): string => {
  const on = [
    s.highlights ? 'key highlights' : null,
    s.sheet ? 'sheet music' : null,
    s.names ? 'note names' : null,
  ].filter((a) => a !== null);
  if (isEarOnly(s))
    return s.guide ? 'Just your ears and the guide note' : 'Just your ears';
  const list =
    on.length > 1
      ? `${on.slice(0, -1).join(', ')} and ${on[on.length - 1]}`
      : (on[0] ?? '');
  return `With ${list}`;
};

/** Shown before anything plays: a listen is used up even if the phone is muted. */
export const SoundReminder = () => (
  <p className="text-sm mb-3 text-balance">
    Turn your sound up. On an iPhone, turn off silent mode too.
  </p>
);

/** The current difficulty at a glance; opens Settings. */
export const SettingsLine = ({
  settings,
  onOpen,
  practice = false,
}: {
  settings: Settings;
  onOpen: () => void;
  /** Practice has no score, so it leaves out the multiplier. */
  practice?: boolean;
}) => (
  <button
    type="button"
    onClick={onOpen}
    className="flex items-center gap-3 rounded-2xl px-4 py-2.5 text-left"
    style={{ background: 'var(--ink-2)' }}
  >
    {!practice && (
      <span className="display text-2xl lamp">
        {multiplier(settings).toFixed(1)}x
      </span>
    )}
    <span>
      <span className="block text-sm">{aidsText(settings)}</span>
      <span className="block muted text-xs">Change settings</span>
    </span>
  </button>
);

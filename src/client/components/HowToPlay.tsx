import type { Mode } from '../../shared/api';
import { MARK_EMOJI } from '../../shared/game';
import { TUNING_MARK_EMOJI } from '../../shared/pitch';
import { useMedia } from '../hooks/useClock';
import { AboutLinks, type AboutPage } from './About';
import { Sheet } from './bits';
import { Demo } from './Demo';

/** What the button does: start the game, go back to it, or just close when it's over. */
export type HelpAction = 'play' | 'continue' | 'close';

type HowToPlayProps = {
  mode: Mode;
  onMode: (mode: Mode) => void;
  actions: Record<Mode, HelpAction>;
  onPlay: (mode: Mode) => void;
  onClose: () => void;
  onOpenAbout: (page: AboutPage) => void;
};

const GAMES: { mode: Mode; name: string }[] = [
  { mode: 'memory', name: 'Memory' },
  { mode: 'tuning', name: 'Tuning' },
];

/** The same emoji as in the comments, so this explains those too. */
const MARKS: Record<Mode, { emoji: string; meaning: string }[]> = {
  memory: [
    { emoji: MARK_EMOJI.green, meaning: 'Right key' },
    { emoji: MARK_EMOJI.yellow, meaning: 'Close, or wrong octave' },
    { emoji: MARK_EMOJI.red, meaning: 'Wrong' },
  ],
  tuning: [
    { emoji: TUNING_MARK_EMOJI.bullseye, meaning: 'Spot on' },
    { emoji: TUNING_MARK_EMOJI.green, meaning: 'Very close' },
    { emoji: TUNING_MARK_EMOJI.yellow, meaning: 'A bit off' },
    { emoji: TUNING_MARK_EMOJI.red, meaning: 'Way off' },
  ],
};

export const HowToPlay = ({
  mode,
  onMode,
  actions,
  onPlay,
  onClose,
  onOpenAbout,
}: HowToPlayProps) => {
  const action = actions[mode];
  return (
    <Sheet title="How to play" onClose={onClose}>
      <div className="tabs help-tabs" role="tablist" aria-label="Which game">
        {GAMES.map((game) => (
          <button
            key={game.mode}
            type="button"
            role="tab"
            className="tab"
            aria-selected={game.mode === mode}
            onClick={() => onMode(game.mode)}
          >
            {game.name}
          </button>
        ))}
      </div>
      {/* Both sit in the same place, so the sheet stays the same height when you switch. */}
      <div className="help-pages">
        {GAMES.map((game) => {
          const on = game.mode === mode;
          return (
            <div
              key={game.mode}
              role="tabpanel"
              aria-label={game.name}
              className="help-page"
              data-on={on}
            >
              {/* A new key starts it again from the first step. */}
              <Demo key={String(on)} mode={game.mode} running={on} />
              <ul className="help-marks">
                {MARKS[game.mode].map(({ emoji, meaning }) => (
                  <li key={meaning}>
                    <span className="help-emoji" aria-hidden="true">
                      {emoji}
                    </span>
                    {meaning}
                  </li>
                ))}
              </ul>
              {game.mode === 'memory' ? <MemoryNotes /> : <TuningNotes />}
            </div>
          );
        })}
      </div>
      <div className="help-action">
        <button
          type="button"
          className="btn btn-primary w-full"
          onClick={() => (action === 'close' ? onClose() : onPlay(mode))}
        >
          {action === 'play'
            ? `Play ${mode === 'memory' ? 'Memory' : 'Tuning'}`
            : action === 'continue'
              ? 'Keep playing'
              : 'Got it'}
        </button>
      </div>
      <AboutLinks onOpen={onOpenAbout} />
    </Sheet>
  );
};

const MemoryNotes = () => (
  <div className="help-notes">
    <p>
      Turn off the aids for up to <strong className="lamp">2x</strong> points.
    </p>
    <p>One go a day. Finish either to keep your streak.</p>
    <p className="muted">Want more? Zen mode is endless practice.</p>
  </div>
);

const TuningNotes = () => {
  const hasKeys = useMedia('(hover: hover) and (pointer: fine)');
  return (
    <div className="help-notes">
      <p>
        Be accurate, then quick! Hard mode is{' '}
        <strong className="lamp">2x</strong> points.
      </p>
      <p>One go a day. Finish either to keep your streak.</p>
      <p className="muted">
        {hasKeys
          ? 'No mouse? Press Tab to pick a peg and the arrow keys to turn it.'
          : 'You’ll see your marks once you lock it in.'}
      </p>
    </div>
  );
};

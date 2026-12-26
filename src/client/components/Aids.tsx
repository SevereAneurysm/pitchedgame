import type { Settings } from '../../shared/game';
import type { Melody } from '../../shared/melody';
import type { Speller } from '../lib/spelling';
import { NoteNames } from './bits';
import { Staff } from './Staff';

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
  speller: Speller;
}) => {
  const visual = settings.sheet || settings.names;
  return (
    <div
      className="panel w-full flex flex-col items-center justify-center gap-3"
      style={{ minHeight: visual ? 120 : 64 }}
    >
      {playing && settings.sheet && (
        <Staff melody={melody} speller={speller} active={active} />
      )}
      {playing && settings.names && (
        <NoteNames melody={melody} speller={speller} active={active} />
      )}
      {!playing && visual && (
        <p className="muted text-sm">The notes show up here as they play.</p>
      )}
      {!visual && (
        <p className="muted text-sm text-center">
          {settings.highlights
            ? 'Watch the keys light up as it plays.'
            : playing
              ? 'Just listen.'
              : 'No aids, just your ears. Double points!'}
        </p>
      )}
    </div>
  );
};

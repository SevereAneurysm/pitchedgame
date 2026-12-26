import { AboutLinks, type AboutPage } from './About';
import { Sheet } from './bits';

type HowToPlayProps = {
  onClose: () => void;
  onOpenAbout: (page: AboutPage) => void;
};

export const HowToPlay = ({ onClose, onOpenAbout }: HowToPlayProps) => (
  <Sheet title="How to play" onClose={onClose}>
    <div className="flex flex-col gap-3 text-[0.95rem] leading-relaxed">
      <p>Finish either one of two games to keep your streak.</p>

      <h3 className="display text-xl mt-1">Memory</h3>
      <p>
        Listen to a new 8 note melody up to three times. Play it back on the
        keyboard from memory as best you can!
      </p>
      <div className="flex flex-col gap-1.5">
        <p>
          <Square color="var(--green)" /> The right key.
        </p>
        <p>
          <Square color="var(--yellow)" /> Close: one or two keys away, or the
          right note in another octave.
        </p>
        <p>
          <Square color="var(--red)" /> Wrong.
        </p>
      </div>
      <p>
        A perfect run is worth 1,000 points without multipliers. Each mistake
        costs more than the one before, so don’t fret if you miss only a couple!
      </p>
      <p>
        <strong>Difficulty.</strong> In Settings you can switch off the aids,
        which will raise your multiplier up to 2.0x. With all three off, the
        first note is marked for you (the guide note) unless you turn that off
        too.
      </p>
      <p>
        <strong>Zen mode</strong> is endless practice. Each short phrase plays
        once, then you get one bar of silence before you play it back.
      </p>

      <h3 className="display text-xl mt-1">Tuning</h3>
      <p>
        Tune a random instrument by ear. Drag a peg up or down to turn it, tap a
        string to pluck it, and tap a note below to hear what it should be.
      </p>
      <div className="flex flex-col gap-1.5">
        <p>
          <Square color="var(--green)" centre /> Spot on: within 3 cents.
        </p>
        <p>
          <Square color="var(--green)" /> Within 10 cents.
        </p>
        <p>
          <Square color="var(--yellow)" /> Within 25 cents.
        </p>
        <p>
          <Square color="var(--red)" /> Further off.
        </p>
      </div>
      <p className="muted text-sm">
        A cent is a hundredth of the step between two neighbouring piano keys.
      </p>
      <p>
        Your score is based on both accuracy and speed. Hard mode only gives you
        a note to match for the lowest string, and doubles your points.
      </p>

      <h3 className="display text-xl mt-1">Both games</h3>
      <p>
        You get one go at each. If two players tie, the faster one ranks higher.
        Once you’ve finished, you can practise it as many times as you like.
      </p>

      <p className="muted text-sm">
        On a computer you can also use your keyboard. In Memory, use A S D F G H
        J K L and W E T Y U O P for the white and black keys respectively. In
        Tuning, press Tab to select a peg and the arrow keys to turn it.
      </p>
      <AboutLinks onOpen={onOpenAbout} />
    </div>
  </Sheet>
);

const Square = ({
  color,
  centre = false,
}: {
  color: string;
  centre?: boolean;
}) => (
  <span
    aria-hidden="true"
    className="inline-block align-[-2px] mr-1.5"
    style={{
      width: 14,
      height: 14,
      borderRadius: 3,
      background: centre
        ? `radial-gradient(circle, var(--ivory) 0 30%, ${color} calc(30% + 0.5px))`
        : color,
    }}
  />
);

// The moving pictures in the help: one for each game, with a caption and a dot for each step.
// What happens when is worked out in shared/demo.ts.

import type { Mode } from '../../shared/api';
import {
  DEMO_MARKS,
  DEMO_PLAYED,
  MEMORY_DEMO_MS,
  MEMORY_STEPS,
  memoryDemo,
  stepAt,
  TUNING_DEMO_MS,
  TUNING_STEPS,
  tuningDemo,
  type DemoStep,
} from '../../shared/demo';
import { MARK_EMOJI } from '../../shared/game';
import { KEYBOARD, WHITE_KEY_COUNT } from '../../shared/music';
import { TUNING_MARK_EMOJI } from '../../shared/pitch';
import { useClock, useMedia, useStillness } from '../hooks/useClock';
import { spellerFor } from '../lib/spelling';
import { Keyboard, type KeyState } from './Keyboard';
import { PegPicture } from './PegPicture';

const SPELLER = spellerFor(null);
const NO_LIGHTS: ReadonlyMap<number, KeyState> = new Map();

/** A pointing hand, 24 by 30, with its fingertip at (9, 1). */
const HAND =
  'M9 1.2a2.7 2.7 0 0 1 2.7 2.7v8.4l6.2 1.1a3.7 3.7 0 0 1 3 4.1l-.7 5.4a5.6 5.6 0 0 1-5.6 4.9h-4.4a5.6 5.6 0 0 1-4.5-2.2l-4.3-5.9a2.1 2.1 0 0 1 3.1-2.8l1.8 1.7V3.9A2.7 2.7 0 0 1 9 1.2z';

const Hand = () => (
  <path
    d={HAND}
    fill="#fff"
    stroke="var(--ink)"
    strokeWidth={1.8}
    strokeLinejoin="round"
  />
);

/** The middle of a white key, as a share of the keyboard's width. */
const keyCentre = (midi: number | undefined): number => {
  const key = KEYBOARD.find((k) => k.midi === midi);
  return ((key?.whiteIndex ?? 0) + 0.5) / WHITE_KEY_COUNT;
};

const MemoryPicture = ({ ms }: { ms: number }) => {
  const { key, finger, played, marked } = memoryDemo(ms);
  const hasKeys = useMedia('(hover: hover) and (pointer: fine)');
  return (
    <div className="demo-memory">
      <div className="demo-marks">
        {DEMO_MARKS.map((mark, i) => (
          <span key={i} className="demo-mark" data-filled={i < played}>
            {i < marked && <span className="demo-pop">{MARK_EMOJI[mark]}</span>}
          </span>
        ))}
      </div>
      <div className="demo-keys">
        <Keyboard
          lights={key ? new Map([[key.midi, key.state]]) : NO_LIGHTS}
          labels={false}
          computerKeys={hasKeys}
          speller={SPELLER}
          enabled={false}
        />
        <svg
          className="demo-finger"
          viewBox="0 0 24 30"
          data-on={finger !== null}
          data-down={finger?.down ?? false}
          style={{
            left: `${keyCentre(DEMO_PLAYED[finger?.note ?? 0]) * 100}%`,
          }}
        >
          <Hand />
        </svg>
      </div>
    </div>
  );
};

/** Where things are in the Tuning picture. */
const PEG = { x: 146, y: 48 };
const NOTE = { x: 268, y: 42 };
const RINGS = [30, 40, 50];

const TuningPicture = ({ ms }: { ms: number }) => {
  const demo = tuningDemo(ms);
  const { string, reach, drag, ringing } = demo;
  // From the note to the peg's head, then up with it.
  const from = { x: NOTE.x + 10, y: NOTE.y + 9 };
  const to = { x: PEG.x - 62, y: PEG.y + 14 };
  const x = from.x + (to.x - from.x) * reach;
  const y = from.y + (to.y - from.y) * reach - drag * 30;
  return (
    <svg
      className="demo-tuning"
      viewBox="0 0 360 166"
      preserveAspectRatio="xMidYMax meet"
    >
      <g transform={`translate(${PEG.x} ${PEG.y})`}>
        <PegPicture string={string} held={demo.held} end={118} />
      </g>
      {ringing !== null &&
        RINGS.map((r, i) => (
          <circle
            key={r}
            cx={NOTE.x}
            cy={NOTE.y}
            r={r + ringing * 8}
            fill="none"
            stroke="var(--lamp)"
            strokeWidth={2.5}
            opacity={
              Math.max(0, Math.min(1, ringing * 6 - i)) * (1 - ringing) * 0.8
            }
          />
        ))}
      <rect
        x={NOTE.x - 24}
        y={NOTE.y - 20}
        width={48}
        height={40}
        rx={11}
        fill={demo.tapping || ringing !== null ? 'var(--lamp)' : 'var(--ink-3)'}
      />
      <text
        x={NOTE.x}
        y={NOTE.y + 6}
        textAnchor="middle"
        fontSize={17}
        fontWeight={700}
        fill={demo.tapping || ringing !== null ? '#2a1800' : 'var(--ivory)'}
      >
        A
      </text>
      <circle
        cx={NOTE.x}
        cy={124}
        r={29}
        fill="var(--lamp)"
        className="string-glow"
        data-on={string.tuned}
      />
      {demo.started ? (
        <text
          x={NOTE.x}
          y={124}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={36}
        >
          {TUNING_MARK_EMOJI[string.mark]}
        </text>
      ) : (
        <rect
          x={NOTE.x - 17}
          y={107}
          width={34}
          height={34}
          rx={7}
          fill="none"
          stroke="var(--line)"
          strokeWidth={2}
        />
      )}
      <g
        className="demo-hand"
        data-on={demo.finger}
        transform={`translate(${x.toFixed(1)} ${(y + (demo.tapping ? 2 : 0)).toFixed(1)}) scale(1.35) translate(-9 -1)`}
      >
        <Hand />
      </g>
    </svg>
  );
};

const DEMOS: Record<
  Mode,
  { steps: readonly DemoStep[]; length: number; Picture: typeof MemoryPicture }
> = {
  memory: {
    steps: MEMORY_STEPS,
    length: MEMORY_DEMO_MS,
    Picture: MemoryPicture,
  },
  tuning: {
    steps: TUNING_STEPS,
    length: TUNING_DEMO_MS,
    Picture: TuningPicture,
  },
};

export const Demo = ({ mode, running }: { mode: Mode; running: boolean }) => {
  const still = useStillness();
  const [ms, setMs] = useClock(running && !still);
  const { steps, length, Picture } = DEMOS[mode];

  if (still) {
    return (
      <ol className="flex flex-col gap-3">
        {steps.map((step, i) => (
          <li key={step.at}>
            <p className="demo-caption mb-1.5">
              {i + 1}. {step.caption}
            </p>
            <div className="demo" aria-hidden="true" inert>
              <Picture ms={step.still} />
            </div>
          </li>
        ))}
      </ol>
    );
  }

  const now = ms % length;
  const step = stepAt(steps, now);
  return (
    <div>
      <div className="demo" aria-hidden="true" inert>
        <Picture ms={now} />
      </div>
      {/* Every caption is in the same place, so the page never moves. The dots say them aloud. */}
      <div className="demo-captions" aria-hidden="true">
        {steps.map((s, i) => (
          <p key={s.at} className="demo-caption" data-on={i === step}>
            {s.caption}
          </p>
        ))}
      </div>
      <div className="flex justify-center">
        {steps.map((s, i) => (
          <button
            key={s.at}
            type="button"
            className="demo-dot"
            aria-label={`Step ${i + 1}: ${s.caption}`}
            aria-current={i === step ? 'step' : undefined}
            onClick={() => setMs(s.at)}
          />
        ))}
      </div>
    </div>
  );
};

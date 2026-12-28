// The pictures on the feed post: a little keyboard for Memory and the neck of an
// instrument for Tuning, taking turns.
// This loads in the feed, so keep it light.

import { useState } from 'react';
import {
  FEED_TUNE,
  feedKey,
  feedString,
  feedTurn,
  SHOW_MS,
} from '../../shared/demo';
import type { Mode } from '../../shared/api';
import { useClock, useStillness } from '../hooks/useClock';
import { DEMO_PEG, DEMO_WOOD } from '../lib/pegHeads';
import { PegHead } from './PegHead';

const WHITE = 8;
const BLACK_AFTER = [0, 1, 3, 4, 5];

const MiniKeys = ({ lit }: { lit: readonly number[] }) => (
  <div className="mini-keys">
    {Array.from({ length: WHITE }, (_, i) => (
      <span key={i} className="mini-white" data-lit={lit.includes(i)} />
    ))}
    {BLACK_AFTER.map((i) => (
      <span
        key={i}
        className="mini-black"
        style={{ left: `calc(${((i + 1) * 100) / WHITE}% - 7.5px)` }}
      />
    ))}
  </div>
);

/** Three strings on a neck lying on its side, each with its peg on top. Only the first is turning. */
const STRINGS = [
  { peg: 76, y: 41 },
  { peg: 47, y: 48 },
  { peg: 18, y: 55 },
];
const NUT = 94;
const END = 196;
/** How far the string swings, at most. */
const SWING = 5;

const MiniNeck = ({ ms }: { ms: number }) => {
  const turning = feedString(ms);
  return (
    <svg className="mini-neck" viewBox="0 0 196 64">
      <rect x={NUT} y={35} width={END - NUT} height={26} fill="#2B2F45" />
      <rect x={NUT} y={35} width={END - NUT} height={1.5} fill="#454B69" />
      {[128, 164].map((x) => (
        <rect key={x} x={x} y={35} width={2} height={26} fill="#59608A" />
      ))}
      {STRINGS.map(({ peg }, i) => (
        // PegHead sticks out to the left, so this turns it to point up.
        <g key={peg} transform={`translate(${peg} 34) matrix(0 .42 .42 0 0 0)`}>
          <PegHead
            peg={{ side: 'left', x: 0, y: 0 }}
            kind="friction"
            degrees={i === 0 ? turning.degrees : 0}
            active={false}
            tone={DEMO_PEG}
            pip={DEMO_PEG.lo}
          />
        </g>
      ))}
      <rect x={0} y={33} width={NUT} height={30} rx={6} fill={DEMO_WOOD.base} />
      <rect x={5} y={33} width={NUT - 8} height={2} fill={DEMO_WOOD.hi} />
      <rect x={NUT - 3} y={33} width={5} height={30} rx={1.5} fill="#F4EFE2" />
      {STRINGS.map(({ peg, y }, i) => {
        const { sway, tuned } = i === 0 ? turning : { sway: 0, tuned: false };
        const color = tuned ? 'var(--lamp)' : 'var(--ivory)';
        const middle = (y + sway * SWING * 2).toFixed(2);
        const path = `M${peg} ${y} H${NUT} Q${(NUT + END) / 2} ${middle} ${END} ${y}`;
        return (
          <g key={peg} fill="none">
            <path
              d={path}
              stroke="var(--lamp)"
              strokeWidth={7}
              className="string-glow"
              data-on={tuned}
            />
            <path d={path} stroke={color} strokeWidth={1.6} />
            <circle cx={peg} cy={y} r={3.5} fill={color} />
          </g>
        );
      })}
    </svg>
  );
};

const Picture = ({ mode, ms }: { mode: Mode; ms: number }) =>
  mode === 'memory' ? <MiniKeys lit={[feedKey(ms)]} /> : <MiniNeck ms={ms} />;

const MODES: readonly Mode[] = ['memory', 'tuning'];

/** `only` picks one game's picture, when the other game is already done today. */
export const FeedShow = ({ only }: { only: Mode | null }) => {
  const still = useStillness();
  const [ms, setMs] = useClock(!still);
  const [shown, setShown] = useState(only);
  if (shown !== only) {
    // Whichever comes next starts from its beginning.
    setShown(only);
    setMs(0);
  }

  const modes = only === null ? MODES : [only];

  if (still) {
    return (
      <div className="feed-show" data-still="true" aria-hidden="true">
        {modes.map((mode) =>
          mode === 'memory' ? (
            <MiniKeys key={mode} lit={FEED_TUNE.slice(0, 3)} />
          ) : (
            <MiniNeck key={mode} ms={SHOW_MS} />
          )
        )}
      </div>
    );
  }

  const turn = feedTurn(ms, modes.length);
  return (
    <div className="feed-show" aria-hidden="true">
      {MODES.map((mode) => {
        const on = modes[turn.index] === mode;
        return (
          <div key={mode} className="feed-picture" data-on={on && turn.showing}>
            {/* The one fading out stays as it ended. */}
            <Picture mode={mode} ms={on ? turn.at : SHOW_MS} />
          </div>
        );
      })}
    </div>
  );
};

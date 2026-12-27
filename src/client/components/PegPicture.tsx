// One peg and its string, for the help. It isn't any of the real instruments, so it can't give the
// day's away.

import type { StringTurn } from '../../shared/demo';
import { DEMO_PEG as PEG, DEMO_WOOD as WOOD } from '../lib/pegHeads';
import { PegHead } from './PegHead';

const NUT = 44;
/** How far the string swings, at most. */
const SWING = 13;

/**
 * Drawn as an SVG group. The string starts at (0, 0) and runs down to `end`, with the peg sticking
 * out to the left.
 */
export const PegPicture = ({
  string,
  held = false,
  end,
}: {
  string: StringTurn;
  /** Somebody's finger is on the peg. */
  held?: boolean;
  end: number;
}) => {
  const path = `M0 ${NUT} Q${(string.sway * SWING * 2).toFixed(2)} ${(NUT + end) / 2} 0 ${end}`;
  return (
    <g>
      <rect
        x={-18}
        y={NUT - 6}
        width={36}
        height={end - NUT + 6}
        fill="#2B2F45"
      />
      <rect x={-18} y={NUT} width={3} height={end - NUT} fill="#454B69" />
      <rect
        x={-22}
        y={-34}
        width={44}
        height={NUT + 30}
        rx={7}
        fill={WOOD.base}
      />
      <rect x={-18} y={-34} width={36} height={3} rx={1.5} fill={WOOD.hi} />
      <rect
        x={-12}
        y={-24}
        width={24}
        height={NUT + 18}
        rx={5}
        fill="#3A1A0A"
      />
      <rect x={-13} y={-5} width={26} height={10} rx={3} fill={PEG.base} />
      <rect x={-13} y={-5} width={26} height={2} rx={1} fill={PEG.hi} />
      <line
        x1={0}
        y1={0}
        x2={0}
        y2={NUT}
        stroke={string.tuned ? 'var(--lamp)' : 'var(--ivory)'}
        strokeWidth={2.5}
      />
      <rect
        x={-6}
        y={-7}
        width={12}
        height={14}
        rx={3}
        fill={string.tuned ? 'var(--lamp)' : 'var(--ivory)'}
      />
      <rect
        x={-22}
        y={NUT - 6}
        width={44}
        height={9}
        rx={2}
        fill="var(--ivory-dim)"
      />
      <path
        d={path}
        fill="none"
        stroke="var(--lamp)"
        strokeWidth={11}
        strokeLinecap="round"
        className="string-glow"
        data-on={string.tuned}
      />
      <path
        d={path}
        fill="none"
        stroke={string.tuned ? 'var(--lamp)' : 'var(--ivory)'}
        strokeWidth={3}
      />
      <PegHead
        peg={{ side: 'left', x: -21, y: 0 }}
        kind="friction"
        degrees={string.degrees}
        active={held}
        tone={PEG}
        pip={PEG.lo}
      />
    </g>
  );
};

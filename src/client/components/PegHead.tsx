import {
  CHROME,
  HEAD,
  type HeadKind,
  type Peg,
  type Tone,
} from '../lib/pegHeads';

/**
 * One peg head or tuning key, sticking out from `peg.x` on its side.
 * It turns about an axis across the picture, so we see it roll: it narrows as it turns
 * edge-on, and its highlight slides across it.
 */
export const PegHead = ({
  peg,
  kind,
  degrees,
  active,
  tone,
  pip,
}: {
  peg: Peg;
  kind: HeadKind;
  degrees: number;
  active: boolean;
  tone: Tone;
  pip: string;
}) => {
  const h = { ...HEAD[kind], tone };
  const dir = peg.side === 'left' ? -1 : 1;
  const theta = (degrees * Math.PI) / 180;
  const height = h.height * (0.3 + 0.7 * Math.abs(Math.cos(theta)));
  const shine = (height / 2 - 4) * Math.sin(theta);
  const y = peg.y;
  // x positions measured outward from where the peg leaves the instrument.
  const out = (d: number) => peg.x + dir * d;
  const span = (from: number, to: number) => {
    const a = out(from);
    const b = out(to);
    return { x: Math.min(a, b), width: Math.abs(b - a) };
  };

  const shaftLen = kind === 'friction' ? 10 : 12;
  const shaftTone =
    kind === 'friction' ? h.tone : kind === 'brass-key' ? h.tone : CHROME;
  const shaft = span(0, shaftLen);
  const body = span(shaftLen, h.length);
  const radius =
    kind === 'friction'
      ? height / 2
      : Math.min(height / 2, kind === 'bass-key' ? 14 : 9);

  return (
    <g>
      {active && (
        <rect
          x={body.x - 6}
          y={y - h.height / 2 - 6}
          width={body.width + 12}
          height={h.height + 12}
          rx={8}
          fill="rgba(255,255,255,0.18)"
        />
      )}
      <rect
        x={shaft.x}
        y={y - (kind === 'friction' ? 9 : 4)}
        width={shaft.width}
        height={kind === 'friction' ? 18 : 8}
        rx={kind === 'friction' ? 3 : 1}
        fill={shaftTone.base}
      />
      <rect
        x={shaft.x}
        y={y - (kind === 'friction' ? 9 : 4)}
        width={shaft.width}
        height={2}
        fill={shaftTone.hi}
      />
      <rect
        x={body.x}
        y={y - height / 2}
        width={body.width}
        height={height}
        rx={radius}
        fill={h.tone.base}
      />
      <rect
        x={body.x + 4}
        y={y + shine - 1.5}
        width={Math.max(0, body.width - 8)}
        height={3}
        rx={1.5}
        fill={h.tone.hi}
        opacity={0.35 + 0.65 * Math.abs(Math.cos(theta))}
      />
      <rect
        x={body.x + 4}
        y={y + height / 2 - 3}
        width={Math.max(0, body.width - 8)}
        height={1.5}
        fill={h.tone.lo}
      />
      {kind === 'friction' && (
        <circle cx={out(h.length + 5)} cy={y} r={6} fill={pip} />
      )}
    </g>
  );
};

import type { Melody } from '../../shared/melody';
import type { Speller } from '../lib/spelling';

type StaffProps = {
  melody: Melody;
  speller: Speller;
  /** The note sounding now (-1 for none). */
  active: number;
};

// One staff space is 10 units. The bottom line (E4) sits at y = 70.
const SPACE = 10;
const BOTTOM = 70;
const LETTERS = 'CDEFGAB';
const E4 = 4 * 7 + 2;

const stepOf = (letter: string, octave: number): number =>
  octave * 7 + LETTERS.indexOf(letter);
const yOf = (step: number): number => BOTTOM - (step - E4) * (SPACE / 2);

// Key signature positions on the treble staff, in the standard order.
const SHARP_STEPS = [38, 35, 39, 36, 33, 37, 34]; // F5 C5 G5 D5 A4 E5 B4
const FLAT_STEPS = [34, 37, 33, 36, 32, 35, 31]; // B4 E5 A4 D5 G4 C5 F4
const SHARP_ORDER = 'FCGDAEB';
const FLAT_ORDER = 'BEADGCF';

const SYMBOL = { sharp: '♯', flat: '♭', natural: '♮' } as const;

/** Accidentals drawn as shapes, centred on (x, y), so they look the same on every phone. */
const Accidental = ({
  kind,
  x,
  y,
  color,
}: {
  kind: string;
  x: number;
  y: number;
  color: string;
}) => {
  if (kind === SYMBOL.flat) {
    return (
      <path
        d={`M${x - 2.5} ${y - 13} V${y + 4.5} C${x + 4} ${y + 1} ${x + 5.5} ${y - 4} ${x + 1} ${y - 4} C${x - 0.5} ${y - 4} ${x - 1.8} ${y - 3} ${x - 2.5} ${y - 1.5}`}
        fill="none"
        stroke={color}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
    );
  }
  if (kind === SYMBOL.natural) {
    return (
      <g stroke={color} fill="none">
        <path
          d={`M${x - 2.6} ${y - 10} V${y + 3.5} M${x + 2.6} ${y - 3.5} V${y + 10}`}
          strokeWidth={1.2}
        />
        <path
          d={`M${x - 2.6} ${y - 1.5} L${x + 2.6} ${y - 3.5} M${x - 2.6} ${y + 3.5} L${x + 2.6} ${y + 1.5}`}
          strokeWidth={2.6}
        />
      </g>
    );
  }
  return (
    <g stroke={color} fill="none">
      <path
        d={`M${x - 1.8} ${y - 9} V${y + 10} M${x + 1.8} ${y - 10} V${y + 9}`}
        strokeWidth={1.1}
      />
      <path
        d={`M${x - 4.2} ${y - 1.8} L${x + 4.2} ${y - 4.2} M${x - 4.2} ${y + 4.2} L${x + 4.2} ${y + 1.8}`}
        strokeWidth={2.4}
      />
    </g>
  );
};

export const Staff = ({ melody, speller, active }: StaffProps) => {
  const sig = speller.signature;
  const sigCount = Math.abs(sig);
  const sigLetters = new Map<string, string>();
  for (let i = 0; i < sigCount; i++) {
    const letter = (sig > 0 ? SHARP_ORDER : FLAT_ORDER)[i];
    if (letter) sigLetters.set(letter, sig > 0 ? '♯' : '♭');
  }

  const timeX = 40 + sigCount * 9 + (sigCount > 0 ? 2 : -2);
  let x = timeX + 30;

  type Placed = {
    x: number;
    y: number;
    step: number;
    beats: number;
    accidental: string | null;
    up: boolean;
    beamedWithNext: boolean;
    beamedWithPrev: boolean;
  };
  const placed: Placed[] = [];
  const barLines: number[] = [];
  let beat = 0;
  let shownInBar = new Map<number, string>();

  melody.notes.forEach((note, i) => {
    const spelled = speller.spell(note.midi);
    const step = stepOf(spelled.letter, spelled.octave);
    const expected =
      shownInBar.get(step) ?? sigLetters.get(spelled.letter) ?? '';
    let accidental: string | null = null;
    if (spelled.accidental !== expected) {
      accidental =
        spelled.accidental === '' ? SYMBOL.natural : spelled.accidental;
      shownInBar.set(step, spelled.accidental);
    }
    const next = melody.notes[i + 1];
    const prev = placed[i - 1];
    const startsBeat = beat % 1 === 0;
    const beamedWithNext =
      note.beats === 0.5 && startsBeat && next?.beats === 0.5;
    const beamedWithPrev = prev?.beamedWithNext ?? false;
    placed.push({
      x,
      y: yOf(step),
      step,
      beats: note.beats,
      accidental,
      up: step < 34,
      beamedWithNext,
      beamedWithPrev,
    });
    x += 22 + note.beats * 12 + (accidental ? 6 : 0);
    beat += note.beats;
    if (beat % 4 === 0) {
      barLines.push(x - 8);
      shownInBar = new Map();
      x += 6;
    }
  });

  // Beamed pairs share a stem direction.
  placed.forEach((p, i) => {
    const partner = placed[i + 1];
    if (p.beamedWithNext && partner) {
      const up = (p.step + partner.step) / 2 < 34;
      p.up = up;
      partner.up = up;
    }
  });

  const width = Math.max(x, 200);
  const staffEnd = (barLines[barLines.length - 1] ?? width - 8) + 3;
  const ink = 'var(--ivory)';
  const lamp = 'var(--lamp)';

  return (
    <svg
      viewBox={`0 -6 ${staffEnd + 4} 104`}
      className="w-full h-auto"
      style={{ maxHeight: 130 }}
      role="img"
      aria-label="The melody as sheet music"
    >
      {[0, 1, 2, 3, 4].map((k) => (
        <line
          key={k}
          x1={2}
          x2={staffEnd}
          y1={BOTTOM - k * SPACE}
          y2={BOTTOM - k * SPACE}
          stroke="var(--mist)"
          strokeOpacity={0.7}
          strokeWidth={1}
        />
      ))}
      <text
        x={3}
        y={BOTTOM - 2}
        fontSize={50}
        fill={ink}
        style={{ fontFamily: 'var(--music)' }}
      >
        𝄞
      </text>
      {Array.from({ length: sigCount }, (_, i) => {
        const step = (sig > 0 ? SHARP_STEPS : FLAT_STEPS)[i] ?? 34;
        return (
          <Accidental
            key={i}
            kind={sig > 0 ? SYMBOL.sharp : SYMBOL.flat}
            x={40 + i * 9}
            y={yOf(step)}
            color={ink}
          />
        );
      })}
      {[BOTTOM - 2 * SPACE - 1, BOTTOM - 1].map((y) => (
        <text
          key={y}
          x={timeX}
          y={y}
          fontSize={21}
          fontWeight={700}
          fill={ink}
          style={{ fontFamily: 'var(--display)' }}
        >
          4
        </text>
      ))}
      {barLines.map((bx, i) =>
        i === barLines.length - 1 ? (
          <g key={bx}>
            <line
              x1={bx - 4}
              x2={bx - 4}
              y1={BOTTOM - 4 * SPACE}
              y2={BOTTOM}
              stroke={ink}
              strokeWidth={1}
            />
            <line
              x1={bx}
              x2={bx}
              y1={BOTTOM - 4 * SPACE}
              y2={BOTTOM}
              stroke={ink}
              strokeWidth={3}
            />
          </g>
        ) : (
          <line
            key={bx}
            x1={bx}
            x2={bx}
            y1={BOTTOM - 4 * SPACE}
            y2={BOTTOM}
            stroke={ink}
            strokeWidth={1}
          />
        )
      )}
      {placed.map((p, i) => {
        const color = i === active ? lamp : ink;
        const hollow = p.beats >= 2;
        const stemX = p.up ? p.x + 5.3 : p.x - 5.3;
        const stemEnd = p.up ? p.y - 33 : p.y + 33;
        const partner = placed[i + 1];
        let beamEnd = stemEnd;
        if (p.beamedWithNext && partner) {
          beamEnd = p.up
            ? Math.min(p.y, partner.y) - 31
            : Math.max(p.y, partner.y) + 31;
        } else if (p.beamedWithPrev) {
          const first = placed[i - 1];
          if (first)
            beamEnd = p.up
              ? Math.min(p.y, first.y) - 31
              : Math.max(p.y, first.y) + 31;
        }
        const dotted = p.beats === 1.5 || p.beats === 3;
        const flag = p.beats === 0.5 && !p.beamedWithNext && !p.beamedWithPrev;
        return (
          <g key={i}>
            {p.step <= 28 && (
              <line
                x1={p.x - 9}
                x2={p.x + 9}
                y1={yOf(28)}
                y2={yOf(28)}
                stroke={ink}
                strokeWidth={1}
              />
            )}
            {p.accidental && (
              <Accidental
                kind={p.accidental}
                x={p.x - 13}
                y={p.y}
                color={color}
              />
            )}
            <ellipse
              cx={p.x}
              cy={p.y}
              rx={5.8}
              ry={4.2}
              transform={`rotate(-22 ${p.x} ${p.y})`}
              fill={hollow ? 'none' : color}
              stroke={color}
              strokeWidth={hollow ? 1.6 : 0}
            />
            {p.beats < 4 && (
              <line
                x1={stemX}
                x2={stemX}
                y1={p.y}
                y2={p.beamedWithNext || p.beamedWithPrev ? beamEnd : stemEnd}
                stroke={color}
                strokeWidth={1.3}
              />
            )}
            {flag && (
              <path
                d={
                  p.up
                    ? `M${stemX} ${stemEnd} C${stemX + 1} ${stemEnd + 7} ${stemX + 10} ${stemEnd + 9} ${stemX + 7} ${stemEnd + 20} C${stemX + 9} ${stemEnd + 11} ${stemX + 4} ${stemEnd + 8} ${stemX} ${stemEnd + 6} Z`
                    : `M${stemX} ${stemEnd} C${stemX + 1} ${stemEnd - 7} ${stemX + 10} ${stemEnd - 9} ${stemX + 7} ${stemEnd - 20} C${stemX + 9} ${stemEnd - 11} ${stemX + 4} ${stemEnd - 8} ${stemX} ${stemEnd - 6} Z`
                }
                fill={color}
              />
            )}
            {p.beamedWithNext && partner && (
              <line
                x1={stemX - 0.6}
                x2={(partner.up ? partner.x + 5.3 : partner.x - 5.3) + 0.6}
                y1={beamEnd}
                y2={beamEnd}
                stroke={i === active || i + 1 === active ? lamp : ink}
                strokeWidth={4.5}
              />
            )}
            {dotted && (
              <circle
                cx={p.x + 10}
                cy={p.step % 2 === 0 ? p.y - 2.5 : p.y}
                r={1.7}
                fill={color}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
};

// The day's instrument, close up on the end with the pegs.
//
// Drawn flat: each part is one colour with one highlight and one shadow.
// Pegs and tuning keys turn when you drag them (you can see them roll: a flat key looks
// thinner as it turns edge-on). Strings pluck where they run down the neck.
//
// Layouts:
//   pegbox        violin, viola, cello, double bass: a carved pegbox and scroll,
//                 two pegs each side (outer strings low, inner strings high).
//   three-a-side  acoustic guitar: low E, A, D on the left, G, B, high E on the right.
//   in-line       electric and bass guitar: every key down the left edge.

import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { noteName, type TuningMark } from '../../shared/pitch';
import type { InstrumentId, TuningPuzzle } from '../../shared/tuning';

export const VIEW_W = 360;
export const VIEW_H = 460;
const NUT = 300;
/** Degrees of peg turn per pixel dragged. */
const DEG_PER_PX = 1.2;

type Tone = { base: string; hi: string; lo: string };
type Side = 'left' | 'right';
type HeadKind =
  'friction' | 'brass-key' | 'ivory-button' | 'chrome-button' | 'bass-key';
type Layout = 'pegbox' | 'three-a-side' | 'in-line';

type Peg = {
  side: Side;
  /** Where the peg or key leaves the instrument. */
  x: number;
  y: number;
};

type Spec = {
  layout: Layout;
  wood: Tone;
  board: string;
  nut: string;
  frets: number[];
  neck: { nutL: number; nutR: number; botL: number; botR: number };
  nutX: number[];
  botX: number[];
  widths: number[];
  colors: string[];
  pegs: Peg[];
  /** Guitar string posts on the face of the headstock. */
  posts: { x: number; y: number }[];
  head: HeadKind;
  /** Wooden pegs come in ebony, boxwood or rosewood; keys keep their metal. */
  pegTone?: Tone;
  /** The small ball at the end of a wooden peg. */
  pip?: string;
};

const at = (list: readonly number[], i: number): number => list[i] ?? 0;
const SIDES: Side[] = ['left', 'right'];
const FALLBACK_PEG: Peg = { side: 'left', x: 80, y: 200 };
const spaced = (from: number, step: number, n: number) =>
  Array.from({ length: n }, (_, i) => from + step * i);

const WOOD: Record<InstrumentId, Tone> = {
  violin: { base: '#B9561D', hi: '#DD7D3C', lo: '#7F3610' },
  viola: { base: '#94401C', hi: '#BC643C', lo: '#5E2510' },
  cello: { base: '#A84E1E', hi: '#CF7440', lo: '#6E3011' },
  'double-bass': { base: '#6E3D1F', hi: '#955C37', lo: '#43230F' },
  'acoustic-guitar': { base: '#2C1A11', hi: '#4D3020', lo: '#170D07' },
  'electric-guitar': { base: '#E2BC7B', hi: '#F4DBAA', lo: '#B68A48' },
  'bass-guitar': { base: '#1F2026', hi: '#3F414D', lo: '#0E0F12' },
};

/** Fittings: an ebony violin with pearl eyes, a boxwood viola, a rosewood cello. */
const PEG_WOOD: Partial<Record<InstrumentId, { pegTone: Tone; pip: string }>> =
  {
    violin: {
      pegTone: { base: '#241E1C', hi: '#55483F', lo: '#100C0B' },
      pip: '#EFE9DE',
    },
    viola: {
      pegTone: { base: '#C99E5C', hi: '#EBCB91', lo: '#8C6731' },
      pip: '#2A1A10',
    },
    cello: {
      pegTone: { base: '#5B2A1C', hi: '#8C4D37', lo: '#33140A' },
      pip: '#5B2A1C',
    },
  };

/** The outer walls of the pegbox, narrowing towards the scroll. */
const wallL = (y: number) => 108 + ((NUT - y) * 16) / 208;
const wallR = (y: number) => VIEW_W - wallL(y);

const specFor = (id: InstrumentId, strings: number): Spec => {
  const wood = WOOD[id];
  if (id === 'acoustic-guitar') {
    const postsY = [250, 175, 100, 100, 175, 250];
    return {
      layout: 'three-a-side',
      wood,
      board: '#3B2218',
      nut: '#EFE7D3',
      frets: [372, 446],
      neck: { nutL: 90, nutR: 270, botL: 84, botR: 276 },
      nutX: spaced(104, 30.4, 6),
      botX: spaced(98, 32.8, 6),
      widths: [3.2, 2.8, 2.4, 2.0, 1.5, 1.2],
      colors: [
        '#CF9C5E',
        '#CF9C5E',
        '#CF9C5E',
        '#CF9C5E',
        '#E8EBEE',
        '#E8EBEE',
      ],
      pegs: postsY.map((y, i) =>
        i < 3 ? { side: 'left', x: 71, y } : { side: 'right', x: 289, y }
      ),
      posts: postsY.map((y, i) => ({ x: i < 3 ? 108 : 252, y })),
      head: 'ivory-button',
    };
  }
  if (id === 'electric-guitar') {
    const ys = spaced(262, -40, 6);
    return {
      layout: 'in-line',
      wood,
      board: '#E9C88C',
      nut: '#F4EFE2',
      frets: [372, 446],
      neck: { nutL: 90, nutR: 270, botL: 84, botR: 276 },
      nutX: spaced(104, 30.4, 6),
      botX: spaced(98, 32.8, 6),
      widths: [3.0, 2.6, 2.2, 1.8, 1.4, 1.1],
      colors: [
        '#B9C0C8',
        '#B9C0C8',
        '#B9C0C8',
        '#E3E7EB',
        '#E3E7EB',
        '#E3E7EB',
      ],
      pegs: ys.map((y) => ({ side: 'left', x: 78, y })),
      posts: ys.map((y) => ({ x: 104, y })),
      head: 'chrome-button',
    };
  }
  if (id === 'bass-guitar') {
    const ys = spaced(262, -60, strings);
    return {
      layout: 'in-line',
      wood,
      board: '#3A2117',
      nut: '#EFE8D7',
      frets: [394],
      neck: { nutL: 100, nutR: 260, botL: 94, botR: 266 },
      nutX: spaced(122, 38.7, strings),
      botX: spaced(116, 42.7, strings),
      widths: [5, 4.3, 3.6, 3],
      colors: ['#B3B9C2', '#B3B9C2', '#BEC4CC', '#C9CED5'],
      pegs: ys.map((y) => ({ side: 'left', x: 80, y })),
      posts: ys.map((y) => ({ x: 106, y })),
      head: 'bass-key',
    };
  }
  // The violin family and the double bass share the pegbox.
  const pegY = [262, 178, 156, 240];
  const sides: Side[] = ['left', 'left', 'right', 'right'];
  const widths: Record<string, number[]> = {
    violin: [2.2, 1.8, 1.5, 1.1],
    viola: [2.6, 2.1, 1.7, 1.4],
    cello: [3.2, 2.7, 2.2, 1.8],
    'double-bass': [4.6, 4.0, 3.4, 2.8],
  };
  const colors: Record<string, string[]> = {
    violin: ['#D7DADF', '#C5CAD1', '#E6E8EB', '#F4F5F7'],
    viola: ['#CDD1D7', '#C5CAD1', '#E0E3E7', '#ECEEF1'],
    cello: ['#9EA4AD', '#B4B9C1', '#CACED4', '#E3E5E9'],
    'double-bass': ['#8F959E', '#A4AAB2', '#B8BDC4', '#CCD0D6'],
  };
  return {
    layout: 'pegbox',
    wood,
    board: '#1F1A18',
    nut: '#2B2523',
    frets: [],
    neck: { nutL: 105, nutR: 255, botL: 99, botR: 261 },
    nutX: spaced(135, 30, 4),
    botX: spaced(117, 42, 4),
    widths: widths[id] ?? [2, 2, 2, 2],
    colors: colors[id] ?? ['#ddd', '#ddd', '#ddd', '#ddd'],
    pegs: pegY.map((y, i) => {
      const side = sides[i] ?? 'left';
      return { side, x: side === 'left' ? wallL(y) : wallR(y), y };
    }),
    posts: [],
    head: id === 'double-bass' ? 'brass-key' : 'friction',
    ...PEG_WOOD[id],
  };
};

// ---------- Pegs and keys ----------

const HEAD: Record<HeadKind, { length: number; height: number; tone: Tone }> = {
  friction: {
    length: 70,
    height: 38,
    tone: { base: '#241E1C', hi: '#55483F', lo: '#100C0B' },
  },
  'brass-key': {
    length: 58,
    height: 36,
    tone: { base: '#CFA24A', hi: '#F2D893', lo: '#93702A' },
  },
  'ivory-button': {
    length: 50,
    height: 30,
    tone: { base: '#ECE2CA', hi: '#FFF9EA', lo: '#AF9F7F' },
  },
  'chrome-button': {
    length: 48,
    height: 30,
    tone: { base: '#CDD3DA', hi: '#F7F9FB', lo: '#7F8996' },
  },
  'bass-key': {
    length: 64,
    height: 46,
    tone: { base: '#C9CFD6', hi: '#F5F7F9', lo: '#7C8693' },
  },
};

const CHROME: Tone = { base: '#C9D0D8', hi: '#F3F5F8', lo: '#7F8996' };

/**
 * One peg head or tuning key, sticking out from `peg.x` on its side.
 * It turns about an axis across the picture, so we see it roll: it narrows as it turns
 * edge-on, and its highlight slides across it.
 */
const PegHead = ({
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

// ---------- Headstocks ----------

const SCROLL_ARCHES = [0, 1, 2];

const Pegbox = ({ spec }: { spec: Spec }) => {
  const w = spec.wood;
  return (
    <g>
      {/* The scroll, seen from the front: a carved dome with a raised spine. */}
      <path
        d="M120 100 C108 60 130 14 180 12 C230 14 252 60 240 100 Z"
        fill={w.base}
      />
      <path
        d="M180 12 C230 14 252 60 240 100 L222 100 C232 64 214 30 180 28 Z"
        fill={w.lo}
        opacity={0.55}
      />
      {SCROLL_ARCHES.map((k) => {
        const inset = 14 + k * 12;
        return (
          <path
            key={k}
            d={`M${120 + inset} 100 C${112 + inset} ${66 + k * 4} ${134 + k * 6} ${24 + k * 9} 180 ${22 + k * 10} C${226 - k * 6} ${24 + k * 9} ${248 - inset} ${66 + k * 4} ${240 - inset} 100`}
            fill="none"
            stroke={w.lo}
            strokeWidth={2}
          />
        );
      })}
      <path d="M173 100 L173 40 C173 30 187 30 187 40 L187 100 Z" fill={w.hi} />
      <path d="M180 100 L180 38" stroke={w.lo} strokeWidth={1.5} />

      {/* The pegbox. */}
      <path
        d={`M${wallL(NUT)} ${NUT} L${wallL(92)} 92 L${wallR(92)} 92 L${wallR(NUT)} ${NUT} Z`}
        fill={w.base}
      />
      <path
        d={`M${wallL(NUT)} ${NUT} L${wallL(92)} 92 L${wallL(92) + 4} 92 L${wallL(NUT) + 4} ${NUT} Z`}
        fill={w.hi}
      />
      <path
        d={`M${wallR(NUT) - 5} ${NUT} L${wallR(92) - 5} 92 L${wallR(92)} 92 L${wallR(NUT)} ${NUT} Z`}
        fill={w.lo}
      />
      <path
        d={`M${wallL(292) + 14} 292 L${wallL(108) + 14} 108 Q180 98 ${wallR(108) - 14} 108 L${wallR(292) - 14} 292 Z`}
        fill="#24130A"
      />
    </g>
  );
};

const GuitarHead = ({ spec }: { spec: Spec }) => {
  const w = spec.wood;
  if (spec.layout === 'three-a-side') {
    const outline =
      'M90 300 L270 300 C282 276 288 252 288 224 L290 54 C290 42 280 35 268 37 C238 43 210 27 180 27 C150 27 122 43 92 37 C80 35 70 42 70 54 L72 224 C72 252 78 276 90 300 Z';
    return (
      <g>
        <path d={outline} fill={w.base} />
        <path
          d={outline}
          fill="none"
          stroke="#E7DCC3"
          strokeWidth={2}
          transform="translate(180 160) scale(0.955) translate(-180 -160)"
        />
        <path d="M74 60 L76 222" stroke={w.hi} strokeWidth={3} />
      </g>
    );
  }
  const bass = spec.head === 'bass-key';
  const outline = bass
    ? 'M100 300 L260 300 C260 280 254 262 242 248 L184 152 C174 132 168 104 162 80 C154 48 136 32 112 32 C92 32 80 46 80 66 L80 282 C80 292 88 300 100 300 Z'
    : 'M90 300 L270 300 C270 280 266 262 256 246 L196 132 C186 112 178 84 170 62 C160 36 140 26 112 26 C92 26 78 40 78 62 L78 280 C78 291 84 300 90 300 Z';
  return (
    <g>
      <path d={outline} fill={w.base} />
      <path
        d={bass ? 'M84 70 L84 280' : 'M82 64 L82 280'}
        stroke={w.hi}
        strokeWidth={3}
      />
    </g>
  );
};

/** A guitar's string post, seen from above: its slot turns with the key. */
const Post = ({
  x,
  y,
  degrees,
  big,
}: {
  x: number;
  y: number;
  degrees: number;
  big: boolean;
}) => {
  const r = big ? 11 : 9;
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={CHROME.base} />
      <circle
        cx={x}
        cy={y}
        r={r}
        fill="none"
        stroke={CHROME.lo}
        strokeWidth={1.2}
      />
      <circle cx={x} cy={y} r={r * 0.58} fill="#A3ACB7" />
      <g transform={`rotate(${degrees} ${x} ${y})`}>
        <rect
          x={x - r * 0.5}
          y={y - 1.1}
          width={r}
          height={2.2}
          fill="#4E5661"
        />
      </g>
    </g>
  );
};

// ---------- The instrument ----------

type InstrumentProps = {
  puzzle: TuningPuzzle;
  degrees: number[];
  /** Counters: bump one to show that string ringing. */
  ringing: number[];
  /** Results, shown in place of the note names. */
  marks?: TuningMark[] | undefined;
  onTurn?: (string: number, delta: number) => void;
  onGrab?: (string: number) => void;
  onPluck?: (string: number) => void;
  /** Point out the first peg until a peg has been turned. */
  hint?: boolean;
};

const MARK_FILL: Record<TuningMark, string> = {
  bullseye: 'var(--green)',
  green: 'var(--green)',
  yellow: 'var(--yellow)',
  red: 'var(--red)',
};

export const Instrument = ({
  puzzle,
  degrees,
  ringing,
  marks,
  onTurn,
  onGrab,
  onPluck,
  hint = false,
}: InstrumentProps) => {
  const n = puzzle.strings.length;
  const spec = specFor(puzzle.instrument.id, n);
  const [active, setActive] = useState<number | null>(null);
  /** Each finger or mouse currently turning a peg: which string, and where it last was. */
  const grabs = useRef(new Map<number, { i: number; x: number; y: number }>());
  const interactive = Boolean(onTurn);

  const down = (i: number) => (e: PointerEvent<SVGRectElement>) => {
    grabs.current.set(e.pointerId, { i, x: e.clientX, y: e.clientY });
    try {
      // Keeps the drag on this peg even if the finger slides off it.
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone; the drag still works while it stays on the peg.
    }
    setActive(i);
    onGrab?.(i);
  };
  const move = (e: PointerEvent<SVGRectElement>) => {
    const grab = grabs.current.get(e.pointerId);
    if (!grab) return;
    // Up or right tightens (sharper); down or left loosens.
    const px = grab.y - e.clientY + (e.clientX - grab.x);
    grabs.current.set(e.pointerId, { ...grab, x: e.clientX, y: e.clientY });
    if (px !== 0) onTurn?.(grab.i, px * DEG_PER_PX);
  };
  const up = (e: PointerEvent<SVGRectElement>) => {
    grabs.current.delete(e.pointerId);
    const still = [...grabs.current.values()].pop();
    setActive(still ? still.i : null);
  };
  const pegKey = (i: number) => (e: KeyboardEvent<SVGGElement>) => {
    const step = e.shiftKey ? 12 : 1.5;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') onTurn?.(i, step);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') onTurn?.(i, -step);
    else if (e.key === 'Enter' || e.key === ' ') onPluck?.(i);
    else return;
    e.preventDefault();
  };
  const stringKey = (i: number) => (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onPluck?.(i);
    }
  };

  const strings = puzzle.strings.map((s, i) => ({
    i,
    note: noteName(s.target, puzzle.tuning.flats),
    nx: at(spec.nutX, i),
    bx: at(spec.botX, i),
    width: at(spec.widths, i) || 2,
    color: spec.colors[i] ?? '#ddd',
    peg: spec.pegs[i] ?? FALLBACK_PEG,
    post: spec.posts[i],
    deg: degrees[i] ?? 0,
  }));

  const { neck } = spec;
  const head = HEAD[spec.head];

  return (
    <svg
      className="stage-svg"
      data-tall="true"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      role="group"
      aria-label={`${puzzle.instrument.name}, ${puzzle.tuning.name} tuning`}
    >
      {spec.layout === 'pegbox' ? (
        <Pegbox spec={spec} />
      ) : (
        <GuitarHead spec={spec} />
      )}

      {/* The neck and fingerboard. */}
      <path
        d={`M${neck.nutL} ${NUT} L${neck.nutR} ${NUT} L${neck.botR} ${VIEW_H} L${neck.botL} ${VIEW_H} Z`}
        fill={spec.board}
      />
      <path
        d={`M${neck.nutL} ${NUT} L${neck.nutL + 3} ${NUT} L${neck.botL + 3} ${VIEW_H} L${neck.botL} ${VIEW_H} Z`}
        fill="rgba(255,255,255,0.14)"
      />
      {spec.frets.map((y) => {
        const t = (y - NUT) / (VIEW_H - NUT);
        const l = neck.nutL + (neck.botL - neck.nutL) * t;
        const r = neck.nutR + (neck.botR - neck.nutR) * t;
        return (
          <g key={y}>
            <rect x={l} y={y - 2} width={r - l} height={4} fill="#C3CAD2" />
            <rect x={l} y={y - 2} width={r - l} height={1.3} fill="#F2F4F7" />
          </g>
        );
      })}

      {/* Pegbox shafts sit inside the box, under the strings. */}
      {spec.layout === 'pegbox' &&
        strings.map((s) => {
          const l = wallL(s.peg.y) + 2;
          const r = wallR(s.peg.y) - 2;
          const tone = spec.pegTone ?? HEAD[spec.head].tone;
          return (
            <g key={`shaft-${s.i}`}>
              <rect
                x={l}
                y={s.peg.y - 5}
                width={r - l}
                height={10}
                rx={4}
                fill={tone.base}
              />
              <rect
                x={l}
                y={s.peg.y - 5}
                width={r - l}
                height={2}
                fill={tone.hi}
                opacity={0.6}
              />
            </g>
          );
        })}

      {/* Brass side plates for the double bass's machines. */}
      {spec.head === 'brass-key' &&
        SIDES.map((side) => {
          const x = side === 'left' ? wallL(200) - 7 : wallR(200) - 1;
          return (
            <rect
              key={side}
              x={x}
              y={142}
              width={8}
              height={134}
              rx={2}
              fill={HEAD['brass-key'].tone.lo}
            />
          );
        })}

      {/* The strings: up from the nut to their pegs, and down the neck. */}
      {strings.map((s) => {
        const toX = s.post ? s.post.x + (s.peg.side === 'left' ? 6 : -6) : s.nx;
        const toY = s.post ? s.post.y : s.peg.y;
        return (
          <g key={`string-${s.i}`}>
            <line
              x1={s.nx + 1.5}
              y1={NUT}
              x2={toX + 1.5}
              y2={toY}
              stroke="rgba(0,0,0,0.35)"
              strokeWidth={s.width}
            />
            <line
              x1={s.nx}
              y1={NUT}
              x2={toX}
              y2={toY}
              stroke={s.color}
              strokeWidth={s.width}
            />
            {!s.post && (
              <rect
                x={s.nx - 6}
                y={s.peg.y - 7}
                width={12}
                height={14}
                rx={3}
                fill={s.color}
              />
            )}
            <line
              x1={s.nx + 1.5}
              y1={NUT}
              x2={s.bx + 1.5}
              y2={VIEW_H}
              stroke="rgba(0,0,0,0.4)"
              strokeWidth={s.width}
            />
            <line
              x1={s.nx}
              y1={NUT}
              x2={s.bx}
              y2={VIEW_H}
              stroke={s.color}
              strokeWidth={active === s.i ? s.width + 0.8 : s.width}
            />
            {(ringing[s.i] ?? 0) > 0 && (
              <line
                key={ringing[s.i]}
                className="string-ring"
                x1={s.nx}
                y1={NUT + 8}
                x2={s.bx}
                y2={VIEW_H}
                stroke={s.color}
                strokeWidth={1}
                opacity={0}
              />
            )}
          </g>
        );
      })}

      {/* Guitar posts sit on top of their own strings. */}
      {strings.map(
        (s) =>
          s.post && (
            <g key={`post-${s.i}`}>
              <circle
                cx={s.post.x}
                cy={s.post.y}
                r={spec.head === 'bass-key' ? 13 : 11}
                fill="none"
                stroke={s.color}
                strokeWidth={Math.min(3, s.width)}
              />
              <Post
                x={s.post.x}
                y={s.post.y}
                degrees={s.deg}
                big={spec.head === 'bass-key'}
              />
            </g>
          )
      )}

      {/* The nut. */}
      <rect
        x={neck.nutL - 2}
        y={NUT - 6}
        width={neck.nutR - neck.nutL + 4}
        height={10}
        rx={2}
        fill={spec.nut}
      />
      <rect
        x={neck.nutL - 2}
        y={NUT - 6}
        width={neck.nutR - neck.nutL + 4}
        height={2.5}
        rx={1}
        fill="rgba(255,255,255,0.35)"
      />

      {/* Peg heads and keys. */}
      {strings.map((s) => (
        <PegHead
          key={`head-${s.i}`}
          peg={s.peg}
          kind={spec.head}
          degrees={s.deg}
          active={active === s.i}
          tone={spec.pegTone ?? HEAD[spec.head].tone}
          pip={spec.pip ?? HEAD[spec.head].tone.base}
        />
      ))}

      {hint && interactive && (
        <ellipse
          className="peg-hint"
          cx={
            (strings[0]?.peg.x ?? 0) +
            (strings[0]?.peg.side === 'left' ? -1 : 1) * (head.length / 2 + 6)
          }
          cy={strings[0]?.peg.y ?? 0}
          rx={head.length / 2 + 14}
          ry={head.height / 2 + 12}
          fill="none"
          stroke="#fff"
          strokeWidth={2}
          strokeDasharray="5 4"
        />
      )}

      {/* Note names, or results, at the foot of each string. */}
      {strings.map((s) => {
        const mark = marks?.[s.i];
        return mark ? (
          <g key={`label-${s.i}`}>
            <rect
              x={s.bx - 9}
              y={VIEW_H - 38}
              width={18}
              height={18}
              rx={2}
              fill={MARK_FILL[mark]}
              stroke="#fff"
              strokeWidth={1.5}
            />
            {mark === 'bullseye' && (
              <rect
                x={s.bx - 4}
                y={VIEW_H - 33}
                width={8}
                height={8}
                fill="#fff"
              />
            )}
          </g>
        ) : (
          <g key={`label-${s.i}`}>
            <rect
              x={s.bx - 15}
              y={VIEW_H - 40}
              width={30}
              height={20}
              rx={3}
              fill="rgba(255,255,255,0.94)"
            />
            <text
              x={s.bx}
              y={VIEW_H - 25.5}
              textAnchor="middle"
              fontSize={11.5}
              fontWeight={680}
              fill="var(--ink)"
            >
              {s.note}
            </text>
          </g>
        );
      })}

      {/* Touch areas: a band of neck for each string, and each peg's head. */}
      {interactive &&
        strings.map((s) => {
          const left = s.i === 0 ? 0 : (at(spec.botX, s.i - 1) + s.bx) / 2;
          const right =
            s.i === n - 1 ? VIEW_W : (at(spec.botX, s.i + 1) + s.bx) / 2;
          return (
            <g
              key={`zone-${s.i}`}
              className="svg-focus"
              role="button"
              tabIndex={0}
              aria-label={`Pluck the ${s.note} string`}
              onKeyDown={stringKey(s.i)}
            >
              <rect
                className="pluck-zone"
                x={left}
                y={NUT + 8}
                width={right - left}
                height={VIEW_H - NUT - 8}
                onPointerDown={() => onPluck?.(s.i)}
              />
              <rect
                className="focus-ring"
                x={s.bx - 14}
                y={NUT + 14}
                width={28}
                height={VIEW_H - NUT - 18}
                rx={4}
              />
            </g>
          );
        })}
      {interactive &&
        strings.map((s) => {
          const dir = s.peg.side === 'left' ? -1 : 1;
          const reach = head.length + 16;
          const x = dir < 0 ? s.peg.x - reach : s.peg.x - 4;
          return (
            <g
              key={`peg-${s.i}`}
              className="svg-focus"
              role="slider"
              tabIndex={0}
              aria-label={`Peg for the ${s.note} string`}
              aria-valuemin={-7200}
              aria-valuemax={7200}
              aria-valuenow={Math.round(s.deg)}
              aria-valuetext={`Turned ${Math.round(s.deg)} degrees`}
              onKeyDown={pegKey(s.i)}
            >
              <rect
                className="peg-hit"
                x={x}
                y={s.peg.y - 28}
                width={reach + 4}
                height={56}
                onPointerDown={down(s.i)}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
              />
              <rect
                className="focus-ring"
                x={x + 2}
                y={s.peg.y - 26}
                width={reach}
                height={52}
                rx={6}
              />
            </g>
          );
        })}
    </svg>
  );
};

// ---------- Before the start ----------

/** The instrument is still in its case: you find out what it is when the clock starts. */
export const ClosedCase = ({ tag }: { tag: string }) => (
  <svg
    className="stage-svg"
    viewBox="0 0 360 300"
    role="img"
    aria-label="A closed instrument case"
  >
    <path
      d="M150 104 C150 70 210 70 210 104"
      fill="none"
      stroke="#0C1218"
      strokeWidth={10}
    />
    <path
      d="M34 168 C34 124 60 106 104 106 L258 114 C300 116 330 134 330 168 C330 202 300 220 258 222 L104 230 C60 230 34 212 34 168 Z"
      fill="#17212C"
    />
    <path
      d="M34 168 C34 124 60 106 104 106 L258 114 C300 116 330 134 330 168 L34 168 Z"
      fill="#212D3B"
    />
    <path d="M34 168 L330 168" stroke="#0C1218" strokeWidth={3} />
    <path
      d="M56 130 C70 118 86 114 104 114"
      stroke="#3A4A5D"
      strokeWidth={3}
      fill="none"
    />
    {[92, 268].map((x) => (
      <g key={x}>
        <rect x={x - 10} y={160} width={20} height={16} rx={2} fill="#D4A64A" />
        <rect x={x - 10} y={160} width={20} height={4} rx={1} fill="#F4DB97" />
      </g>
    ))}
    <path d="M196 98 L214 136" stroke="#E9E1CF" strokeWidth={1.5} />
    <g transform="rotate(-14 228 152)">
      <rect x={204} y={134} width={52} height={34} rx={3} fill="#F2EEE4" />
      <circle cx={212} cy={151} r={3} fill="#17212C" />
      <text
        x={236}
        y={157}
        textAnchor="middle"
        fontSize={15}
        fontWeight={760}
        fill="#17212C"
      >
        {tag}
      </text>
    </g>
  </svg>
);

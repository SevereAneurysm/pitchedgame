// What a peg or tuning key is made of. components/PegHead.tsx draws them.

export type Tone = { base: string; hi: string; lo: string };
export type Side = 'left' | 'right';
export type HeadKind =
  'friction' | 'brass-key' | 'ivory-button' | 'chrome-button' | 'bass-key';

export type Peg = {
  side: Side;
  /** Where the peg or key leaves the instrument. */
  x: number;
  y: number;
};

export const HEAD: Record<
  HeadKind,
  { length: number; height: number; tone: Tone }
> = {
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

export const CHROME: Tone = { base: '#C9D0D8', hi: '#F3F5F8', lo: '#7F8996' };

/** For the made-up instrument in the help and on the feed post. */
export const DEMO_WOOD: Tone = {
  base: '#B9561D',
  hi: '#DD7D3C',
  lo: '#7F3610',
};
export const DEMO_PEG: Tone = { base: '#C99E5C', hi: '#EBCB91', lo: '#8C6731' };

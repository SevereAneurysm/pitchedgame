// The strings in Tuning, plucked with the Web Audio API.
//
// Each pluck is made with the Karplus-Strong algorithm. Its pitch can be changed while it rings, so
// you hear a string move as you turn its peg. (The piano is in audio.ts.)

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

const audio = (): { c: AudioContext; out: GainNode } => {
  if (!ctx || !master) {
    ctx = new AudioContext();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(limiter);
    limiter.connect(ctx.destination);
  }
  return { c: ctx, out: master };
};

/** Browsers only allow sound after a tap, so call this from a tap or click. */
export const unlockStrings = async (): Promise<void> => {
  const { c } = audio();
  if (c.state !== 'running') await c.resume();
};

export type Pluck = {
  /** Retune while it rings. */
  setHz: (hz: number) => void;
  stop: () => void;
};

/** 'pizz' is a bowed instrument plucked with a finger: shorter and rounder. */
export type PluckStyle = 'guitar' | 'pizz';

/**
 * Karplus-Strong: a burst of noise fed round a delay line of N samples, averaged as it goes.
 * The averaging adds half a sample of delay, so the true pitch is sampleRate / (N + 0.5).
 * N must be whole, so the pitch is off by a few cents on high strings; we play the buffer
 * back at a corrected rate so every pluck is exactly in tune.
 */
const pluckBuffer = (
  c: AudioContext,
  hz: number,
  style: PluckStyle
): { buffer: AudioBuffer; baseHz: number } => {
  const rate = c.sampleRate;
  const n = Math.max(2, Math.floor(rate / hz));
  const seconds = style === 'pizz' ? 1.8 : 3.2;
  const length = Math.floor(rate * seconds);
  const buffer = c.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  // A softened noise burst: a pick or a fingertip, not a hiss. Low strings get a brighter
  // burst, so small speakers still carry their overtones.
  const soften = style === 'pizz' ? 0.65 : hz < 90 ? 0.2 : 0.5;
  let smooth = 0;
  for (let i = 0; i < n; i++) {
    smooth = smooth * soften + (Math.random() * 2 - 1) * (1 - soften);
    data[i] = smooth;
  }
  const decay =
    style === 'pizz'
      ? hz < 150
        ? 0.996
        : 0.993
      : hz < 150
        ? 0.9985
        : hz < 250
          ? 0.998
          : 0.997;
  for (let i = n; i < length; i++) {
    data[i] = decay * 0.5 * ((data[i - n] ?? 0) + (data[i - n - 1] ?? 0));
  }
  // Fade the last 0.3 s, so a long ring never ends in a click.
  const fade = Math.floor(rate * 0.3);
  for (let i = 0; i < fade; i++) {
    const at = length - fade + i;
    data[at] = (data[at] ?? 0) * (1 - i / fade);
  }
  return { buffer, baseHz: rate / (n + 0.5) };
};

export const pluck = (
  hz: number,
  style: PluckStyle = 'guitar',
  volume = 0.7
): Pluck => {
  const { c, out } = audio();
  const { buffer, baseHz } = pluckBuffer(c, hz, style);
  const source = c.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = hz / baseHz;
  const gain = c.createGain();
  // Low strings carry less energy in the range phones can play; lift them a little.
  gain.gain.value = volume * (hz < 70 ? 1.5 : hz < 110 ? 1.25 : 1);
  source.connect(gain);
  gain.connect(out);
  source.start();
  return {
    setHz: (value) =>
      source.playbackRate.setTargetAtTime(value / baseHz, c.currentTime, 0.004),
    stop: () => {
      gain.gain.setTargetAtTime(0, c.currentTime, 0.03);
      try {
        source.stop(c.currentTime + 0.2);
      } catch {
        // Already stopped.
      }
    },
  };
};

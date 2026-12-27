// The synth piano, built with Tone.js.
// To change the sound, edit VOICE below: partials shape the tone, the envelope shapes how it fades.

import * as Tone from 'tone';

const VOICE = {
  // A soft piano-like tone: a strong fundamental with quickly weakening overtones.
  partials: [1, 0.42, 0.2, 0.1, 0.05, 0.03],
  attack: 0.004,
  decay: 1.4,
  sustain: 0,
  release: 1,
  volume: -9,
  brightness: 3600, // low-pass filter cutoff in Hz
  reverb: 0.16, // 0 = dry, 1 = all reverb
};

let synth: Tone.PolySynth | null = null;

const build = (): Tone.PolySynth => {
  const filter = new Tone.Filter(VOICE.brightness, 'lowpass');
  const reverb = new Tone.Reverb({ decay: 1.8, wet: VOICE.reverb });
  const voice = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'custom', partials: VOICE.partials },
    envelope: {
      attack: VOICE.attack,
      decay: VOICE.decay,
      sustain: VOICE.sustain,
      release: VOICE.release,
    },
  });
  voice.maxPolyphony = 24;
  voice.volume.value = VOICE.volume;
  voice.chain(filter, reverb, Tone.getDestination());
  return voice;
};

const frequency = (midi: number): number =>
  Tone.Frequency(midi, 'midi').toFrequency();

/** Long enough for a phone to wake its speaker. After that, waiting won't help. */
const WAKE_MS = 1500;

/**
 * Browsers only allow sound after a tap, so call this from a tap or click.
 * Resolves with whether sound works now. It never hangs: a phone call, or another app holding the
 * speaker, can leave the browser's own promise waiting for ever.
 */
export const unlockAudio = async (): Promise<boolean> => {
  await Promise.race([
    Tone.start().catch(() => undefined),
    new Promise((resolve) => window.setTimeout(resolve, WAKE_MS)),
  ]);
  Tone.getContext().lookAhead = 0.03;
  if (!synth) synth = build();
  return Tone.getContext().state === 'running';
};

/** Plays one key right now (a key press). */
export const playKey = (midi: number): void => {
  if (!synth) synth = build();
  synth.triggerAttackRelease(frequency(midi), 0.9, Tone.immediate());
};

export type TimedNote = { midi: number; start: number; duration: number };

export type PlaybackOptions = {
  notes: TimedNote[];
  /** A chord played before the notes, to set the key. */
  chord?: number[];
  /** Called with the index of the note that starts sounding, and with -1 when it ends. */
  onNote: (index: number) => void;
  onDone: () => void;
};

const CHORD_LENGTH = 1.1;
const CHORD_GAP = 0.45;
/** How long after a melody should have ended before we stop waiting for it, in seconds. */
const STALL_GRACE = 3;

/** Finishes whatever sequence is playing (only one plays at a time). */
let interruptCurrent: (() => void) | null = null;

/**
 * Plays a sequence in time and reports each note to the screen. Returns a stop function.
 * Starting a new sequence ends the previous one, which still gets its onDone.
 */
export const playSequence = ({
  notes,
  chord,
  onNote,
  onDone,
}: PlaybackOptions): (() => void) => {
  interruptCurrent?.();
  if (!synth) synth = build();
  const voice = synth;
  const transport = Tone.getTransport();
  const draw = Tone.getDraw();
  transport.stop();
  transport.cancel();

  let finished = false;
  let stallTimer = 0;
  const done = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(stallTimer);
    if (interruptCurrent === interrupt) interruptCurrent = null;
    onDone();
  };
  const silence = () => {
    transport.stop();
    transport.cancel();
    voice.releaseAll();
  };
  const interrupt = () => {
    silence();
    done();
  };
  interruptCurrent = interrupt;

  const offset = chord && chord.length > 0 ? CHORD_LENGTH + CHORD_GAP : 0;
  if (chord && chord.length > 0) {
    transport.schedule((time) => {
      voice.triggerAttackRelease(
        chord.map(frequency),
        CHORD_LENGTH,
        time,
        0.45
      );
    }, 0);
  }

  let end = offset;
  notes.forEach((note, index) => {
    const start = offset + note.start;
    transport.schedule((time) => {
      voice.triggerAttackRelease(
        frequency(note.midi),
        Math.max(0.25, note.duration * 0.95),
        time
      );
      draw.schedule(() => onNote(index), time);
    }, start);
    transport.schedule(
      (time) => {
        draw.schedule(() => onNote(-1), time);
      },
      start + Math.max(0.12, note.duration * 0.85)
    );
    end = Math.max(end, start + note.duration);
  });
  // Not through `draw`: it pauses while the game is hidden and then drops late events,
  // so the melody would never be reported as finished.
  transport.schedule(() => {
    window.setTimeout(done, 0);
  }, end + 0.2);
  transport.start('+0.05');
  // Phones can also freeze the audio clock itself in the background. Don't wait for ever.
  stallTimer = window.setTimeout(interrupt, (end + STALL_GRACE) * 1000);

  // Stopping on purpose: silence, no onDone (the caller already knows).
  return () => {
    finished = true;
    window.clearTimeout(stallTimer);
    if (interruptCurrent === interrupt) interruptCurrent = null;
    silence();
  };
};

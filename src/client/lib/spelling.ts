// Note names spelled the way the day's key spells them (F♯ in D major, B♭ in F major).

import { Key, Note } from 'tonal';
import type { Melody, Mode } from '../../shared/melody';

export type SpelledNote = {
  /** C, D, E, F, G, A or B */
  letter: string;
  /** '', '♯' or '♭' */
  accidental: string;
  octave: number;
};

export type Speller = {
  spell: (midi: number) => SpelledNote;
  /** Sharps (positive) or flats (negative) in the key signature. */
  signature: number;
};

const SYMBOL: Record<string, string> = { '': '', '#': '♯', b: '♭' };

const parse = (name: string): { letter: string; accidental: string } => ({
  letter: name.charAt(0),
  accidental: SYMBOL[name.slice(1)] ?? '',
});

export const makeSpeller = (tonic: string, mode: Mode): Speller => {
  const byPitchClass = new Map<number, string>();
  let signature: number;
  if (mode === 'major') {
    const key = Key.majorKey(tonic);
    signature = key.alteration;
    key.scale.forEach((n) => byPitchClass.set(Note.chroma(n), n));
  } else {
    const key = Key.minorKey(tonic);
    signature = key.alteration;
    key.natural.scale.forEach((n) => byPitchClass.set(Note.chroma(n), n));
    // The raised 7th used before the home note.
    const raised = key.harmonic.scale[6];
    if (raised) byPitchClass.set(Note.chroma(raised), raised);
  }
  const useFlats = signature < 0;

  const spell = (midi: number): SpelledNote => {
    const pitchClass = ((midi % 12) + 12) % 12;
    const name =
      byPitchClass.get(pitchClass) ??
      Note.pitchClass(
        useFlats ? Note.fromMidi(midi) : Note.fromMidiSharps(midi)
      );
    const { letter, accidental } = parse(name);
    // None of Pitched's keys use C♭ or B♯, so the octave is the plain MIDI octave.
    return { letter, accidental, octave: Math.floor(midi / 12) - 1 };
  };
  return { spell, signature };
};

export const spellerFor = (melody: Melody | null | undefined): Speller =>
  melody ? makeSpeller(melody.tonic, melody.mode) : makeSpeller('C', 'major');

export const keyName = (melody: Melody): string => {
  const { letter, accidental } = parse(melody.tonic);
  return `${letter}${accidental} ${melody.mode}`;
};

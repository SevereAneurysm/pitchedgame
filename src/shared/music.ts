// The keyboard: C4 (middle C) up to E5. 17 keys, 10 white and 7 black.

export const LOW_MIDI = 60;
export const HIGH_MIDI = 76;

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

export const isBlackKey = (midi: number): boolean =>
  BLACK_PITCH_CLASSES.has(((midi % 12) + 12) % 12);

export type KeyboardKey = {
  midi: number;
  black: boolean;
  /** For white keys: 0..9 from the left. For black keys: the white key on their left. */
  whiteIndex: number;
};

export const KEYBOARD: readonly KeyboardKey[] = (() => {
  const keys: KeyboardKey[] = [];
  let whiteIndex = -1;
  for (let midi = LOW_MIDI; midi <= HIGH_MIDI; midi++) {
    const black = isBlackKey(midi);
    if (!black) whiteIndex++;
    keys.push({ midi, black, whiteIndex });
  }
  return keys;
})();

export const WHITE_KEY_COUNT = KEYBOARD.filter((key) => !key.black).length;

export const isOnKeyboard = (midi: number): boolean =>
  Number.isInteger(midi) && midi >= LOW_MIDI && midi <= HIGH_MIDI;

export const midiToFrequency = (midi: number): number =>
  440 * Math.pow(2, (midi - 69) / 12);

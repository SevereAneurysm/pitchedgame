// Keeps the server's saved key presses in step with what the player has pressed.
// Pure: the client passes in how to send one press, so this can be unit-tested.

export type PendingPress = { index: number; midi: number };

/** Sends one press and resolves with how many presses the server now has saved. */
export type SendPress = (press: PendingPress) => Promise<number>;

/**
 * The presses the server hasn't saved yet, in order. The last note of the melody is left out:
 * it goes to the server with the submit.
 */
export const pressesToSend = (
  played: readonly number[],
  saved: number,
  total: number
): PendingPress[] => {
  const from = Math.max(0, Math.floor(saved));
  const to = Math.min(played.length, total - 1);
  const pending: PendingPress[] = [];
  for (let index = from; index < to; index++) {
    const midi = played[index];
    if (midi !== undefined) pending.push({ index, midi });
  }
  return pending;
};

/** How many times one press is tried before waiting for the next key press to try again. */
export const PRESS_TRIES = 3;

/**
 * Sends every unsaved press in order and resolves with the server's saved count.
 * A failed request is retried (up to `tries` times, calling `wait` between tries). If the server
 * reports fewer saved presses than expected, the missing ones are sent again. Never throws:
 * if a press still can't be saved it stops, and the next call picks up from there.
 */
export const syncPresses = async (
  played: readonly number[],
  saved: number,
  total: number,
  send: SendPress,
  wait: (attempt: number) => Promise<void> = () => Promise.resolve(),
  tries: number = PRESS_TRIES
): Promise<number> => {
  let current = saved;
  // Each round either saves a press, moves back to a press the server is missing, or stops.
  for (let round = 0; round < total * 2; round++) {
    const next = pressesToSend(played, current, total)[0];
    if (!next) return current;
    let result: number | null = null;
    for (let attempt = 0; attempt < tries && result === null; attempt++) {
      if (attempt > 0) await wait(attempt);
      try {
        result = await send(next);
      } catch {
        result = null;
      }
    }
    // Still failing, or the server refused this press: try again on the next key press.
    if (result === null || result === current) return current;
    current = result;
  }
  return current;
};

// The first thing both pages ask the server: today's puzzle, and how this player is going.
// It's sent as soon as the page opens, while the rest of the code is still loading, so the player
// waits for the slower of the two and not for both.

import type { InitResponse } from '../../shared/api';
import { afterWaiting } from '../../shared/early';
import { requestSafely } from './api';

type Early = { data: InitResponse; at: number };

let early: Promise<Early> | null = null;

export const askInit = (): Promise<InitResponse> =>
  requestSafely<InitResponse>('/api/init');

/** Asks before there's a screen to show the answer. The screen picks it up with `earlyInit`. */
export const askEarly = (): void => {
  early = askInit().then((data) => ({ data, at: Date.now() }));
  // Whoever picks it up handles a failure. It can fail before then, which isn't an error yet.
  early.catch(() => undefined);
};

/** The answer to `askEarly`, as if it had only just arrived. Null if nothing was asked. */
export const earlyInit = (): Promise<InitResponse> | null =>
  early && early.then(({ data, at }) => afterWaiting(data, Date.now() - at));

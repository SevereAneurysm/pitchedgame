import { showLoginPrompt } from '@devvit/web/client';

/** Opens Reddit's log-in or sign-up. The game catches up once they're back (see App.tsx). */
export const logIn = (): void => {
  try {
    showLoginPrompt();
  } catch {
    // Outside Reddit there's nothing to open.
  }
};

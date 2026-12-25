import { showLoginPrompt } from '@devvit/web/client';

/** Opens Reddit's log-in or sign-up. Reddit reloads the game afterwards. */
export const logIn = () => {
  try {
    showLoginPrompt();
  } catch {
    // Outside Reddit there's nothing to open.
  }
};

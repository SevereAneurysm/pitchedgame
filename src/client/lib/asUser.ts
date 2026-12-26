import { canRunAsUser } from '@devvit/web/client';

/**
 * Before doing something from the player's own account: Reddit asks them the first time.
 * False if they said no.
 */
export const mayActAsUser = async (event: Event): Promise<boolean> => {
  try {
    return await canRunAsUser(event);
  } catch {
    return true; // Older Reddit apps can't ask here. Reddit still decides on the server.
  }
};

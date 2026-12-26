// Logged-out players ("guests"). They can play both daily games, but nothing counts until they
// log in: no streak, points or leaderboard places. Their browser keeps a random ID that the server
// uses to remember an attempt in progress, so reopening the post doesn't restart it.

/** The request header that carries a logged-out player's random ID. */
export const GUEST_HEADER = 'x-pitched-guest';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The ID a guest's games are stored under, or undefined if the header isn't a UUID. */
export const guestUserId = (raw: unknown): string | undefined =>
  typeof raw === 'string' && UUID.test(raw.trim().toLowerCase())
    ? `guest_${raw.trim().toLowerCase()}`
    : undefined;

export const isGuestId = (userId: string): boolean =>
  userId.startsWith('guest_');

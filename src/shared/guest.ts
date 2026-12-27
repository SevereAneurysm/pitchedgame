// Logged-out players ("guests") can play everything. Nothing counts until they log in.

/**
 * The request header with a random ID that the browser makes. It's only used when Reddit doesn't
 * say which logged-out visitor this is (see server/core/guests.ts).
 */
export const GUEST_HEADER = 'x-pitched-guest';

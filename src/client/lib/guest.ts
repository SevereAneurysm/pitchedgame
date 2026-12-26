// A random ID for a logged-out player, kept in this browser. It's only made when Reddit doesn't
// tell the server which visitor this is (see server/core/guests.ts), so most players never get one.

const KEY = 'pitched:guest';

/** After logging in, when what they'd already played came along. */
export const KEPT_MESSAGE = 'You’re logged in, and your game came with you!';

/** Used when storage is unavailable: the ID then lasts as long as the page. */
let memoryOnly: string | null = null;

const newId = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    ''
  );
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
};

/** This browser's guest ID, if it has one. */
export const savedGuestId = (): string | null => {
  try {
    return window.localStorage.getItem(KEY) ?? memoryOnly;
  } catch {
    return memoryOnly;
  }
};

/** Makes this browser a guest ID, unless it already has one. */
export const makeGuestId = (): void => {
  if (savedGuestId()) return;
  memoryOnly = newId();
  try {
    window.localStorage.setItem(KEY, memoryOnly);
  } catch {
    // Kept for this page only.
  }
};

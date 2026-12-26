// A logged-out player's random ID, kept in this browser so an attempt in progress survives
// reopening the post, and so their games can be kept once they log in (see shared/guest.ts).

const KEY = 'pitched:guest';

let memoryOnly: string | null = null;

const newId = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    ''
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/** This browser's guest ID, made on first use. */
export const guestId = (): string => {
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved) return saved;
    const id = newId();
    window.localStorage.setItem(KEY, id);
    return id;
  } catch {
    // Storage can be unavailable: keep an ID for this page only.
    memoryOnly ??= newId();
    return memoryOnly;
  }
};

/** The guest ID, if this browser ever played logged out. Doesn't make one. */
export const savedGuestId = (): string | null => {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return memoryOnly;
  }
};

export const forgetGuestId = (): void => {
  memoryOnly = null;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing to forget.
  }
};

// When to send a player's daily reminder. The browser works this out, because only it knows the
// player's time zone.
//
// A puzzle lasts from 00:00 to 00:00 UTC, and that's rarely midnight where the player is. A fixed
// "6 pm" would come after the day had ended in California, and with 14 hours still to go in
// Adelaide. So it's the last hour that leaves time to play and isn't in the middle of the night.

/** Don't send before 9 am or after 9 pm where the player is. */
const EARLIEST = 9;
const LATEST = 20;
/** Reminders go out a quarter past the hour, so 21:15 UTC still leaves almost 3 hours. */
export const LAST_UTC_HOUR = 21;

/** The hour to send at, in UTC (0 to 21). `localHour` turns a UTC hour into the player's own. */
export const reminderHour = (
  localHour: (utcHour: number) => number
): number => {
  for (let utc = LAST_UTC_HOUR; utc >= 0; utc--) {
    const local = localHour(utc);
    if (local >= EARLIEST && local <= LATEST) return utc;
  }
  return LAST_UTC_HOUR;
};

export const readReminderHour = (value: unknown): number | undefined =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 0 &&
  value <= LAST_UTC_HOUR
    ? value
    : undefined;

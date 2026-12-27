// Turning the daily reminder on or off (see components/ReminderButton.tsx).

import type { RemindersRequest, RemindersResponse } from '../../shared/api';
import { reminderHour } from '../../shared/reminders';
import { request, toast } from './api';

const atUtcHour = (utcHour: number): Date => {
  const d = new Date();
  d.setUTCHours(utcHour, 15, 0, 0); // Reminders go out a quarter past.
  return d;
};

const myReminderHour = (): number =>
  reminderHour((utc) => atUtcHour(utc).getHours());

/** When the reminder comes, in the player's own time, like "8 pm". */
export const reminderTime = (): string => {
  const hour = atUtcHour(myReminderHour()).getHours();
  return `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'am' : 'pm'}`;
};

export const setReminders = async (on: boolean): Promise<boolean> => {
  const body: RemindersRequest = { on, hour: myReminderHour() };
  const res = await request<RemindersResponse>('/api/reminders', body);
  toast(
    res.on
      ? `Done! You’ll get a nudge around ${reminderTime()} if you haven’t played.`
      : 'Reminders are off.'
  );
  return res.on;
};

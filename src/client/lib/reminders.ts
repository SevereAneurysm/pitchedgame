// Turning the daily streak reminder on or off (see components/ReminderButton.tsx).

import type { RemindersResponse } from '../../shared/api';
import { request, toast } from './api';

/** 6 pm today where the player is, as an hour in UTC. */
export const eveningHourUtc = (): number => {
  const d = new Date();
  d.setHours(18, 0, 0, 0);
  return d.getUTCHours();
};

export const setReminders = async (on: boolean): Promise<boolean> => {
  const res = await request<RemindersResponse>('/api/reminders', {
    on,
    hour: eveningHourUtc(),
  });
  toast(
    res.on
      ? 'Reminders on. If you haven’t played by 6 pm, Pitched will remind you.'
      : 'Reminders off.'
  );
  return res.on;
};

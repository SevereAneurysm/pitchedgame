// The bell in the top bar: turns the daily streak reminder on or off, and shows which it is.
// Reddit requires a clear on/off control on the first screen. Only shown once the `reminders`
// app setting is on (after Reddit approves Pitched for push notifications).

import { useState } from 'react';
import { errorText, toast } from '../lib/api';
import { setReminders } from '../lib/reminders';

type ReminderButtonProps = {
  on: boolean;
  onChange: (on: boolean) => void;
};

export const ReminderButton = ({ on, onChange }: ReminderButtonProps) => {
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    setBusy(true);
    try {
      onChange(await setReminders(!on));
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={on ? 'Daily reminder on' : 'Daily reminder off'}
      aria-pressed={on}
      title={on ? 'Daily reminder on' : 'Daily reminder off'}
      disabled={busy}
      onClick={() => void flip()}
    >
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <path
          d="M5 13.5V9a5 5 0 0 1 10 0v4.5l1.3 1.5H3.7z"
          fill={on ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M8.3 17.2a1.9 1.9 0 0 0 3.4 0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        {!on && (
          <path
            d="M3 3l14 14"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        )}
      </svg>
    </button>
  );
};

/** Under a finished game, while reminders are off: one tap to keep the streak in mind. */
export const ReminderOffer = ({
  streak,
  onChange,
}: {
  streak: number;
  onChange: (on: boolean) => void;
}) => {
  const [busy, setBusy] = useState(false);
  const turnOn = async () => {
    setBusy(true);
    try {
      onChange(await setReminders(true));
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-center gap-1.5 text-center w-full">
      <button
        type="button"
        className="btn btn-quiet w-full"
        disabled={busy}
        onClick={() => void turnOn()}
      >
        {streak > 1
          ? `Remind me to keep my ${streak}-day streak`
          : 'Remind me tomorrow'}
      </button>
      <p className="muted text-xs">
        Optional. At most one reminder a day, at 6 pm your time, only if you
        haven’t played. Turn it off with the bell.
      </p>
    </div>
  );
};

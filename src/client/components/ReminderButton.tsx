// The daily reminder's switch: a bell in the top bar, and an offer after a finished game.
// Only shown once the `reminders` app setting is on (after Reddit approves Pitched for push
// notifications). Reddit wants a clear on/off control on the first screen, so the bell stays there.

import { useState } from 'react';
import { errorText, toast } from '../lib/api';
import { reminderTime, setReminders } from '../lib/reminders';

type ReminderProps = {
  on: boolean;
  onChange: (on: boolean) => void;
};

const useReminder = ({ on, onChange }: ReminderProps) => {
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
  return { busy, flip };
};

export const ReminderBell = (props: ReminderProps) => {
  const { on } = props;
  const { busy, flip } = useReminder(props);
  const label = on ? 'Daily reminder is on' : 'Daily reminder is off';
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={label}
      aria-pressed={on}
      title={label}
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

/** After a finished game: one tap to be reminded tomorrow. */
export const ReminderOffer = ({
  onChange,
  main,
}: {
  onChange: (on: boolean) => void;
  /** Whether this is the screen's main button, or a smaller one under it. */
  main: boolean;
}) => {
  const { busy, flip } = useReminder({ on: false, onChange });
  return (
    <div className="flex flex-col items-center gap-1.5 w-full">
      <button
        type="button"
        className={`btn w-full ${main ? 'btn-primary' : 'btn-quiet'}`}
        disabled={busy}
        onClick={() => void flip()}
      >
        Remind me tomorrow
      </button>
      <p className="muted text-xs">
        One nudge around {reminderTime()}, only if you haven’t played.
      </p>
    </div>
  );
};

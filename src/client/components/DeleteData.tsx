// "Delete my data": says what goes and what doesn't, then deletes it. Opened from How to play and
// from the privacy policy, so the red button is always a second tap.

import { useState } from 'react';
import type { DeleteDataResponse } from '../../shared/api';
import { errorText, requestSafely } from '../lib/api';
import { logIn } from '../lib/login';
import { Sheet } from './bits';

type DeleteDataProps = {
  loggedIn: boolean;
  subreddit: string;
  onDeleted: () => void;
  onClose: () => void;
};

export const DeleteData = ({
  loggedIn,
  subreddit,
  onDeleted,
  onClose,
}: DeleteDataProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const deleteAll = async () => {
    setBusy(true);
    setError(null);
    try {
      // Sending it twice is safe: the second time there's nothing left to delete.
      await requestSafely<DeleteDataResponse>('/api/delete-my-data', {});
      onDeleted();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    // Stays open until there's an answer, so they know whether it worked.
    <Sheet title="Delete my data" onClose={busy ? () => undefined : onClose}>
      <div className="flex flex-col gap-3 text-[0.95rem] leading-relaxed">
        {loggedIn ? (
          <>
            <p>
              This deletes everything Pitched has saved about you in r/
              {subreddit}: your scores, streak, stats, settings and leaderboard
              spots. You can’t undo it.
            </p>
            <ul className="muted flex flex-col gap-2 list-disc pl-5">
              <li>
                If you’ve already started one of today’s games, you can’t play
                it again.
              </li>
              <li>
                Comments you’ve shared stay on Reddit. You can delete them
                there.
              </li>
              <li>
                Played in other subreddits too? You’ll need to do this in each
                one.
              </li>
            </ul>
            {error && (
              <p className="error text-sm" role="alert">
                {error}
              </p>
            )}
            <div className="flex gap-2 mt-1">
              <button
                type="button"
                className="btn btn-quiet flex-1"
                disabled={busy}
                onClick={onClose}
              >
                Keep it
              </button>
              <button
                type="button"
                className="btn btn-danger flex-1"
                disabled={busy}
                onClick={() => void deleteAll()}
              >
                {busy ? 'Deleting…' : 'Delete it all'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              You’re logged out, so there’s nothing here under your name. Games
              you play logged out are deleted within 2 days.
            </p>
            <p className="muted">
              Played while logged in? Log in first, then come back here.
            </p>
            <button
              type="button"
              className="btn btn-quiet w-full mt-1"
              onClick={logIn}
            >
              Log in
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
};

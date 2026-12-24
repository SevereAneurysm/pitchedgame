import { useState } from 'react';
import { canRunAsUser } from '@devvit/web/client';
import type { JoinResponse } from '../../shared/api';
import { errorText, request, toast } from '../lib/api';

type JoinButtonProps = {
  subreddit: string;
  onJoined: () => void;
};

/** Offers to join the subreddit from the player's own account. Optional, never automatic. */
export const JoinButton = ({ subreddit, onJoined }: JoinButtonProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const join = async (event: MouseEvent) => {
    setBusy(true);
    setError(null);
    try {
      let allowed = true;
      try {
        allowed = await canRunAsUser(event);
      } catch {
        allowed = true; // Older Reddit clients don't support the check; the server still decides.
      }
      if (!allowed) {
        setError('Pitched needs your permission to join for you.');
        return;
      }
      await request<JoinResponse>('/api/join', {});
      toast(`Joined r/${subreddit}`);
      onJoined();
    } catch (e) {
      setError(errorText(e));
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
        onClick={(e) => void join(e.nativeEvent)}
      >
        {busy ? 'Joining…' : `Join r/${subreddit}`}
      </button>
      <p className="muted text-xs">
        Optional. New puzzles can then show up in your feed.
      </p>
      {error && (
        <p className="text-sm" style={{ color: 'var(--red)' }} role="alert">
          {error}
        </p>
      )}
    </div>
  );
};

import { useEffect, useRef, useState } from 'react';
import { navigateTo } from '@devvit/web/client';
import type { CommentRequest, CommentResponse, Mode } from '../../shared/api';
import { COMMENT_MAX_LENGTH } from '../../shared/game';
import { errorText, request, toast } from '../lib/api';
import { mayActAsUser } from '../lib/asUser';

type ShareCardProps = {
  mode: Mode;
  /** The score line that gets posted. It never gives the puzzle away. */
  line: string;
  commented: boolean;
  onPosted: () => void;
  /** Lets the screen make room (Memory hides the piano while you type). */
  onWritingChange?: (writing: boolean) => void;
};

/**
 * Shares a result in the comments, from the player's own account and only when they tap.
 * One tap posts the score as it's shown; "Add a message" opens a box for their own words first.
 */
export const ShareCard = ({
  mode,
  line,
  commented,
  onPosted,
  onWritingChange,
}: ShareCardProps) => {
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [postedUrl, setPostedUrl] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const typing = writing && !commented;

  useEffect(() => {
    onWritingChange?.(typing);
    if (typing)
      box.current?.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
      });
    return () => onWritingChange?.(false);
  }, [typing, onWritingChange]);

  if (commented) {
    return (
      <p className="flex items-center justify-center gap-3 text-sm">
        <span className="muted">Shared in the comments.</span>
        {postedUrl && (
          <button
            type="button"
            className="underline"
            onClick={() => navigateTo(postedUrl)}
          >
            See it
          </button>
        )}
      </p>
    );
  }

  const post = async (event: Event, words: string) => {
    setBusy(true);
    setError(null);
    try {
      if (!(await mayActAsUser(event))) {
        setError('Reddit needs your OK before Pitched can comment for you.');
        return;
      }
      const body: CommentRequest = { mode, text: words };
      const response = await request<CommentResponse>('/api/comment', body);
      setPostedUrl(response.url);
      toast('Shared!');
      onPosted();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const id = `comment-${mode}`;
  const blank = text.trim() === '';
  return (
    <div ref={box} className="panel w-full">
      {writing ? (
        <>
          <label className="block text-sm font-semibold mb-1.5" htmlFor={id}>
            Your message
          </label>
          <textarea
            id={id}
            className="textarea"
            placeholder="How did it go?"
            maxLength={COMMENT_MAX_LENGTH}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="muted text-xs mt-2 mb-1">Your score goes underneath:</p>
        </>
      ) : (
        <p className="text-sm font-semibold mb-1.5">
          Share your score in the comments
        </p>
      )}
      <p className="share-line">{line}</p>
      <div className="flex gap-2 mt-3">
        {writing ? (
          <>
            <button
              type="button"
              className="btn btn-quiet flex-1"
              disabled={busy}
              onClick={() => setWriting(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-quiet flex-1"
              disabled={busy || blank}
              onClick={(e) => void post(e.nativeEvent, text)}
            >
              {busy ? 'Posting…' : 'Post comment'}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn btn-quiet flex-1"
              disabled={busy}
              onClick={(e) => void post(e.nativeEvent, '')}
            >
              {busy ? 'Posting…' : 'Post my score'}
            </button>
            <button
              type="button"
              className="btn btn-quiet flex-1"
              disabled={busy}
              onClick={() => setWriting(true)}
            >
              Add a message
            </button>
          </>
        )}
      </div>
      {error && (
        <p className="error text-sm mt-2" role="alert">
          {error}
        </p>
      )}
      <p className="muted text-xs mt-2">
        This posts a comment from your Reddit account.
      </p>
    </div>
  );
};

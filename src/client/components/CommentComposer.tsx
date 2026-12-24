import { useEffect, useRef, useState } from 'react';
import { canRunAsUser, navigateTo } from '@devvit/web/client';
import type { CommentResponse, Mode } from '../../shared/api';
import { COMMENT_MAX_LENGTH } from '../../shared/game';
import { errorText, request, toast } from '../lib/api';

type CommentComposerProps = {
  mode: Mode;
  /** The small line that goes under the player's words. */
  line: string;
  commented: boolean;
  onPosted: () => void;
  /** Lets the screen make room (Memory hides the piano while you type). */
  onOpenChange?: (open: boolean) => void;
};

/** Shares a result as a comment on the post, from the player's own account. Never automatic. */
export const CommentComposer = ({
  mode,
  line,
  commented,
  onPosted,
  onOpenChange,
}: CommentComposerProps) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [postedUrl, setPostedUrl] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const showing = open && !commented && postedUrl === null;

  useEffect(() => {
    onOpenChange?.(showing);
    if (showing)
      box.current?.scrollIntoView({
        block: 'nearest',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
      });
    return () => onOpenChange?.(false);
  }, [showing, onOpenChange]);

  if (commented || postedUrl !== null) {
    return (
      <div className="flex items-center justify-center gap-3 text-sm">
        <span className="muted">You shared this result as a comment.</span>
        {postedUrl && (
          <button
            type="button"
            className="underline"
            onClick={() => navigateTo(postedUrl)}
          >
            View comment
          </button>
        )}
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        className="btn btn-quiet w-full"
        onClick={() => setOpen(true)}
      >
        Share as a comment
      </button>
    );
  }

  const post = async (event: MouseEvent) => {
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
        setError('Pitched needs your permission to post a comment for you.');
        return;
      }
      const response = await request<CommentResponse>('/api/comment', {
        mode,
        text,
      });
      setPostedUrl(response.url ?? '');
      toast('Comment posted');
      onPosted();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      ref={box}
      className="rounded-2xl p-3"
      style={{ background: 'var(--ink-2)' }}
    >
      <label
        className="block text-sm font-semibold mb-1.5"
        htmlFor={`comment-${mode}`}
      >
        Your comment
      </label>
      <textarea
        id={`comment-${mode}`}
        className="textarea"
        placeholder="Add a few words, or leave it blank"
        maxLength={COMMENT_MAX_LENGTH}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <p className="muted text-xs mt-2 mb-1">
        Added below your words, in small text:
      </p>
      <p
        className="text-xs leading-relaxed break-words"
        style={{ color: 'var(--ivory-dim)' }}
      >
        {line}
      </p>
      {error && (
        <p className="text-sm mt-2" style={{ color: 'var(--red)' }}>
          {error}
        </p>
      )}
      <div className="flex gap-2 mt-3">
        <button
          type="button"
          className="btn btn-quiet flex-1"
          onClick={() => setOpen(false)}
          disabled={busy}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary flex-1"
          disabled={busy}
          onClick={(e) => void post(e.nativeEvent)}
        >
          {busy ? 'Posting…' : 'Post comment'}
        </button>
      </div>
      <p className="muted text-xs mt-2">
        Posts from your Reddit account.{' '}
        {text.trim() === ''
          ? 'With no words added, it goes under the pinned scores comment.'
          : 'With your words added, it’s a comment of its own on this post.'}
      </p>
    </div>
  );
};

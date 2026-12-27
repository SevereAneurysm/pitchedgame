import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

/** Smooth enough for these pictures, and half the work of drawing every frame. */
const FRAME_MS = 32;
/** A longer gap means the page was hidden, so carry on from where it was. */
const LONGEST_GAP_MS = 100;

/** Counts milliseconds while `running`. It waits while the page is hidden. */
export const useClock = (
  running: boolean
): [ms: number, setMs: (ms: number) => void] => {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (!running) return;
    let last: number | null = null;
    let frame = 0;
    const tick = (now: number) => {
      if (last === null) last = now;
      const gap = now - last;
      if (gap >= FRAME_MS) {
        last = now;
        setMs((was) => was + Math.min(gap, LONGEST_GAP_MS));
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [running]);
  return [ms, setMs];
};

export const useMedia = (query: string): boolean => {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    },
    [query]
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches
  );
};

/** The player has asked their device for less movement. */
export const useStillness = (): boolean =>
  useMedia('(prefers-reduced-motion: reduce)');

import { useCallback, useEffect, useRef } from "react";

/** A Keystroke_Burst ends after this many milliseconds with no keystroke. */
export const KEYSTROKE_BURST_MS = 1000;

/**
 * Returns `keystroke()`. Call it on every keystroke; `onBurstEnd` runs once
 * when 1000 ms pass with no further keystroke. Uses setTimeout, never the wall
 * clock. A burst still pending on unmount is dropped.
 */
export function useKeystrokeBurst(onBurstEnd: () => void, delayMs: number = KEYSTROKE_BURST_MS): () => void {
  const callback = useRef(onBurstEnd);
  callback.current = onBurstEnd;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );

  return useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      callback.current();
    }, delayMs);
  }, [delayMs]);
}

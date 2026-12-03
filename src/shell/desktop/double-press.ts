/**
 * Double press (Requirements 2.2, 3.6): two `pointerup` events on the same target within
 * 350ms and 24px. The same rule for mouse, touch and pen. The native `dblclick` is never used.
 */
export const DOUBLE_PRESS_MS = 350;
export const DOUBLE_PRESS_PX = 24;

/** The part of a `pointerup` event the rule reads. */
export interface PressSample {
  readonly target: EventTarget | null;
  readonly clientX: number;
  readonly clientY: number;
  readonly timeStamp: number;
}

export function isDoublePress(previous: PressSample | null | undefined, current: PressSample): boolean {
  if (previous === null || previous === undefined) return false;
  if (previous.target === null || previous.target !== current.target) return false;
  const elapsed = current.timeStamp - previous.timeStamp;
  if (!(elapsed >= 0 && elapsed <= DOUBLE_PRESS_MS)) return false;
  const distance = Math.hypot(current.clientX - previous.clientX, current.clientY - previous.clientY);
  return distance <= DOUBLE_PRESS_PX;
}

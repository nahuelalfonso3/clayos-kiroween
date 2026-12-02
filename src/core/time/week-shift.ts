// Week shift: moves the bundled simulated week so it ends within the 24 hours before `now`.
// Pure: reads no clock and draws no randomness; `now` is always injected.

const DAY_MS = 86_400_000;

/**
 * Whole days to add to the week so its end lands in the 24 hours before `now`.
 * Returns 0 when the week already ends after `now`.
 */
export function weekShift(weekEnd: Date, now: Date): number {
  const diff = now.getTime() - weekEnd.getTime();
  if (!(diff > 0)) return 0;
  return Math.floor(diff / DAY_MS);
}

/** Adds `days` × 86 400 000 ms to an ISO 8601 instant and returns an ISO 8601 UTC string. */
export function shiftInstant(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * DAY_MS).toISOString();
}

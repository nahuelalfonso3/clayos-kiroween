/**
 * Injectable time source for the core.
 *
 * Everything in `src/core/` that needs the time takes a `Clock`; nothing else
 * reads the wall clock. That lets the time slider replay history and lets tests
 * run on a fixed or scripted time.
 *
 * Every clock returns a fresh `Date` on each call, so a caller that mutates the
 * returned value cannot change what the clock returns next.
 */
export interface Clock {
  now(): Date;
}

/**
 * The real clock. This is the single place in `src/core/` allowed to read the
 * wall clock (`new Date()` with no arguments); the validate script's determinism
 * scan permits it only under `src/core/time/`.
 */
export const systemClock: Clock = {
  now: () => new Date(),
};

/** A clock that always returns the same instant. */
export function fixedClock(instant: Date): Clock {
  // Copy on the way in, so later changes to `instant` do not affect the clock.
  const source = instant.getTime();
  return {
    now: () => new Date(source),
  };
}

/**
 * A clock that returns the given instants in order, one per call, and keeps
 * returning the last one once the list is exhausted.
 *
 * @throws RangeError if `instants` is empty, since there would be nothing to return.
 */
export function scriptedClock(instants: readonly Date[]): Clock {
  if (instants.length === 0) {
    throw new RangeError("scriptedClock needs at least one instant");
  }
  // Copy the list and its dates on the way in, so later changes to the caller's
  // array or Date objects do not affect the clock.
  const times = instants.map((instant) => instant.getTime());
  let next = 0;
  return {
    now: () => {
      const time = times[Math.min(next, times.length - 1)] as number;
      if (next < times.length) next += 1;
      return new Date(time);
    },
  };
}

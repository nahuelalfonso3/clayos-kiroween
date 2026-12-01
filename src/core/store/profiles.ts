import type { Random } from "../time/random";

/**
 * Profile ids (Requirements 11.4, 12.4).
 *
 * A Profile is just an id: the store creates a Profile's state on its first
 * write, and every Profile lists the system sources (`news`) from the start, so
 * a new "Start your own" Profile needs nothing from the store to exist.
 */

/** The demo Profile: the simulated week the judges open. */
export const DEMO_PROFILE_ID = "demo";

/** Every "Start your own" id starts with this, so none can equal `DEMO_PROFILE_ID`. */
const OWN_PROFILE_PREFIX = "own-";

const OWN_PROFILE_ID_PATTERN = /^own-[0-9a-f]{16}$/;

/** True only for `own-` followed by exactly 16 lowercase hex characters. */
export function isOwnProfileId(id: string): boolean {
  return OWN_PROFILE_ID_PATTERN.test(id);
}

/** One `nextU32` draw as exactly 8 lowercase hex characters. */
function hex32(value: number): string {
  return value.toString(16).padStart(8, "0");
}

/**
 * A new "Start your own" Profile id: `own-` and 16 lowercase hex characters
 * (`own-0123456789abcdef`), built from two draws of the injected generator.
 *
 * Core reads randomness only through the injected `Random` (Requirement 12.4), so
 * the id is a pure function of the generator's state: the same seed gives the
 * same sequence of ids, and each call advances the generator, so repeated calls on
 * one generator give different ids. For ids that differ between runs, the shell
 * seeds the generator from its own entropy at the edge.
 *
 * Collisions: the id carries 64 bits, far more than a local-first device needs for
 * the few Profiles one person creates. The generator is not a source of secrets,
 * and a Profile id is a name for local data, not a credential.
 */
export function createProfile(random: Random): string {
  const high = random.nextU32();
  const low = random.nextU32();
  return `${OWN_PROFILE_PREFIX}${hex32(high)}${hex32(low)}`;
}

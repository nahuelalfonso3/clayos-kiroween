/**
 * Seeded, reproducible pseudorandom generator for ClayOS core.
 *
 * The generator has no entropy source of its own: the same seed always yields
 * the same sequence, on every run and every platform. That is what lets the
 * time slider replay evolution exactly and lets tests pin outcomes. Code that
 * needs randomness takes a `Random` by injection; it never reaches for a
 * global source.
 *
 * It is a small statistical PRNG (mulberry32). It is not suitable for secrets.
 */

/** 2^32, the size of the `nextU32` output space. */
const U32_SPACE = 4294967296;

export interface Random {
  /** The next unsigned 32-bit integer, in `[0, 2^32 - 1]`. */
  nextU32(): number;
  /** The next float in `[0, 1)`. */
  nextFloat(): number;
  /**
   * The next integer in `[min, max]`, both bounds inclusive.
   *
   * Throws a `RangeError` when either bound is not a safe integer, when
   * `min > max`, or when the range holds more than 2^32 values.
   */
  nextInt(min: number, max: number): number;
}

/**
 * Create a generator from a seed.
 *
 * The seed is normalized with `>>> 0`, so any number maps to an unsigned
 * 32-bit state: `-1` and `4294967295` give the same sequence, and `NaN`
 * behaves as `0`.
 */
export function createRandom(seed: number): Random {
  let state = seed >>> 0;

  const nextU32 = (): number => {
    // mulberry32 step.
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };

  const nextFloat = (): number => nextU32() / U32_SPACE;

  const nextInt = (min: number, max: number): number => {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
      throw new RangeError(
        `nextInt bounds must be safe integers, received min=${String(min)}, max=${String(max)}`,
      );
    }
    if (min > max) {
      throw new RangeError(
        `nextInt requires min <= max, received min=${min}, max=${max}`,
      );
    }
    const span = max - min + 1;
    if (span > U32_SPACE) {
      throw new RangeError(
        `nextInt range is too large: ${span} values exceeds 2^32`,
      );
    }
    // Rejection sampling: discard draws from the uneven tail so every value in
    // the range is equally likely. Still deterministic for a given seed.
    const limit = U32_SPACE - (U32_SPACE % span);
    let draw = nextU32();
    while (draw >= limit) {
      draw = nextU32();
    }
    return min + (draw % span);
  };

  return { nextU32, nextFloat, nextInt };
}

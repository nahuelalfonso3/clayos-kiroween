import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createRandom, type Random } from "./random";

/** 2^32: the number of values `nextInt` can span at most. */
const U32_SPACE = 4294967296;

/**
 * 32-bit integer seeds, in both their signed and unsigned forms. `createRandom`
 * normalizes with `>>> 0`, so `[-2^31, 2^32 - 1]` covers every 32-bit pattern.
 */
const arbSeed = fc.integer({ min: -2147483648, max: U32_SPACE - 1 });

/**
 * Valid `nextInt` bounds: safe integers with `min <= max` and at most 2^32
 * values in `[min, max]`. Spans are biased toward small ranges, and the largest
 * legal span (exactly 2^32) is drawn often enough to be exercised.
 */
const arbIntBounds = fc
  .oneof(
    fc.integer({ min: 1, max: 20 }),
    fc.integer({ min: 1, max: U32_SPACE }),
    fc.constant(U32_SPACE),
  )
  .chain((span) =>
    fc
      .integer({
        min: Number.MIN_SAFE_INTEGER,
        max: Number.MAX_SAFE_INTEGER - (span - 1),
      })
      .map((min) => ({ min, max: min + span - 1 })),
  );

/** One draw from a generator. */
type Draw =
  | { kind: "u32" }
  | { kind: "float" }
  | { kind: "int"; min: number; max: number };

const arbDraw: fc.Arbitrary<Draw> = fc.oneof(
  fc.constant<Draw>({ kind: "u32" }),
  fc.constant<Draw>({ kind: "float" }),
  arbIntBounds.map((bounds): Draw => ({ kind: "int", ...bounds })),
);

const arbDraws = fc.array(arbDraw, { minLength: 0, maxLength: 60 });

function draw(random: Random, step: Draw): number {
  switch (step.kind) {
    case "u32":
      return random.nextU32();
    case "float":
      return random.nextFloat();
    case "int":
      return random.nextInt(step.min, step.max);
  }
}

function run(random: Random, steps: readonly Draw[]): number[] {
  return steps.map((step) => draw(random, step));
}

describe("createRandom reproducibility", () => {
  // Feature: clayos-foundation, Property 14: Seeded random is reproducible
  // **Validates: Requirements 12.2, 12.3**
  it("nextU32 yields identical sequences for the same seed", () => {
    fc.assert(
      fc.property(arbSeed, fc.integer({ min: 0, max: 60 }), (seed, count) => {
        const a = createRandom(seed);
        const b = createRandom(seed);
        const fromA = Array.from({ length: count }, () => a.nextU32());
        const fromB = Array.from({ length: count }, () => b.nextU32());
        expect(fromB).toEqual(fromA);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 14: Seeded random is reproducible
  // **Validates: Requirements 12.2, 12.3**
  it("nextFloat yields identical sequences for the same seed", () => {
    fc.assert(
      fc.property(arbSeed, fc.integer({ min: 0, max: 60 }), (seed, count) => {
        const a = createRandom(seed);
        const b = createRandom(seed);
        const fromA = Array.from({ length: count }, () => a.nextFloat());
        const fromB = Array.from({ length: count }, () => b.nextFloat());
        expect(fromB).toEqual(fromA);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 14: Seeded random is reproducible
  // **Validates: Requirements 12.2, 12.3**
  it("nextInt yields identical sequences for the same seed and bounds", () => {
    fc.assert(
      fc.property(
        arbSeed,
        fc.array(arbIntBounds, { minLength: 0, maxLength: 60 }),
        (seed, boundsList) => {
          const a = createRandom(seed);
          const b = createRandom(seed);
          const fromA = boundsList.map(({ min, max }) => a.nextInt(min, max));
          const fromB = boundsList.map(({ min, max }) => b.nextInt(min, max));
          expect(fromB).toEqual(fromA);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 14: Seeded random is reproducible
  // **Validates: Requirements 12.2, 12.3**
  it("mixed draws repeat exactly, even when two generators are used in lockstep", () => {
    fc.assert(
      fc.property(arbSeed, arbDraws, (seed, steps) => {
        const sequential = run(createRandom(seed), steps);
        expect(run(createRandom(seed), steps)).toEqual(sequential);

        // Interleaving draws between two generators must not disturb either one:
        // they share no state.
        const a = createRandom(seed);
        const b = createRandom(seed);
        const interleavedA: number[] = [];
        const interleavedB: number[] = [];
        for (const step of steps) {
          interleavedA.push(draw(a, step));
          interleavedB.push(draw(b, step));
        }
        expect(interleavedA).toEqual(sequential);
        expect(interleavedB).toEqual(sequential);
      }),
      { numRuns: 100 },
    );
  });
});

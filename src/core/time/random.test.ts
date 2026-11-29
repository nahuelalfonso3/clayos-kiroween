import { describe, expect, it } from "vitest";
import { createRandom } from "./random";

// Unit tests for the seeded generator's ranges and bound checks
// (Requirements 12.2, 12.3). Reproducibility across seeds is covered by the
// property test in `random.prop.test.ts`.

describe("nextU32", () => {
  it("stays within the unsigned 32-bit range and is an integer", () => {
    const random = createRandom(1);

    for (let i = 0; i < 1000; i += 1) {
      const value = random.nextU32();
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(0xffffffff);
    }
  });
});

describe("nextFloat", () => {
  it("stays in [0, 1)", () => {
    for (const seed of [0, 1, 42, 0xffffffff]) {
      const random = createRandom(seed);
      for (let i = 0; i < 1000; i += 1) {
        const value = random.nextFloat();
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
      }
    }
  });

  it("is not constant", () => {
    const random = createRandom(7);
    const values = new Set<number>();
    for (let i = 0; i < 50; i += 1) values.add(random.nextFloat());

    expect(values.size).toBeGreaterThan(1);
  });
});

describe("nextInt", () => {
  it("hits both inclusive bounds and never leaves them", () => {
    const random = createRandom(123);
    const seen = new Set<number>();

    for (let i = 0; i < 500; i += 1) {
      const value = random.nextInt(3, 6);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(6);
      seen.add(value);
    }

    expect(seen).toEqual(new Set([3, 4, 5, 6]));
  });

  it("returns the only value when min equals max", () => {
    const random = createRandom(5);

    for (let i = 0; i < 20; i += 1) {
      expect(random.nextInt(9, 9)).toBe(9);
    }
  });

  it("works with negative bounds", () => {
    const random = createRandom(99);
    const seen = new Set<number>();

    for (let i = 0; i < 300; i += 1) {
      const value = random.nextInt(-2, 1);
      expect(value).toBeGreaterThanOrEqual(-2);
      expect(value).toBeLessThanOrEqual(1);
      seen.add(value);
    }

    expect(seen).toEqual(new Set([-2, -1, 0, 1]));
  });

  it("accepts a range of exactly 2^32 values", () => {
    const random = createRandom(11);

    const value = random.nextInt(0, 0xffffffff);

    expect(Number.isInteger(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(0xffffffff);
  });

  it("rejects non-integer bounds with a RangeError", () => {
    const random = createRandom(1);

    expect(() => random.nextInt(0.5, 3)).toThrow(RangeError);
    expect(() => random.nextInt(0, 2.5)).toThrow(RangeError);
  });

  it("rejects non-finite bounds with a RangeError", () => {
    const random = createRandom(1);

    expect(() => random.nextInt(Number.NaN, 3)).toThrow(RangeError);
    expect(() => random.nextInt(0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => random.nextInt(Number.NEGATIVE_INFINITY, 0)).toThrow(RangeError);
  });

  it("rejects bounds beyond the safe-integer range with a RangeError", () => {
    const random = createRandom(1);

    expect(() => random.nextInt(0, Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
    expect(() => random.nextInt(Number.MIN_SAFE_INTEGER - 1, 0)).toThrow(RangeError);
  });

  it("rejects inverted bounds with a RangeError", () => {
    const random = createRandom(1);

    expect(() => random.nextInt(5, 4)).toThrow(RangeError);
    expect(() => random.nextInt(0, -1)).toThrow(RangeError);
  });

  it("rejects a range wider than 2^32 values with a RangeError", () => {
    const random = createRandom(1);

    expect(() => random.nextInt(0, 0x100000000)).toThrow(RangeError);
    expect(() => random.nextInt(-0x80000000, 0x80000000)).toThrow(RangeError);
  });

  it("does not consume randomness when it rejects bad bounds", () => {
    const withBadCall = createRandom(77);
    const without = createRandom(77);

    expect(() => withBadCall.nextInt(2, 1)).toThrow(RangeError);

    expect(withBadCall.nextU32()).toBe(without.nextU32());
  });
});

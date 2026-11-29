import { describe, expect, it } from "vitest";
import { createRandom, type Random } from "../time/random";
import { createProfile, DEMO_PROFILE_ID } from "./profiles";

// Unit tests for the profile ids (Requirements 11.4, 12.4).

/** A generator that returns the scripted values in order and records every call. */
function scriptedRandom(values: number[]): { random: Random; calls: string[] } {
  const calls: string[] = [];
  const queue = [...values];
  const random: Random = {
    nextU32: () => {
      calls.push("nextU32");
      const value = queue.shift();
      if (value === undefined) throw new Error("scripted generator ran out of values");
      return value;
    },
    nextFloat: () => {
      calls.push("nextFloat");
      throw new Error("createProfile must draw with nextU32 only");
    },
    nextInt: () => {
      calls.push("nextInt");
      throw new Error("createProfile must draw with nextU32 only");
    },
  };
  return { random, calls };
}

describe("DEMO_PROFILE_ID", () => {
  it("is demo", () => {
    expect(DEMO_PROFILE_ID).toBe("demo");
  });
});

describe("createProfile", () => {
  it("returns own- followed by 16 lowercase hex characters", () => {
    expect(createProfile(createRandom(1))).toMatch(/^own-[0-9a-f]{16}$/);
  });

  it("builds the id only from two nextU32 draws of the injected generator", () => {
    const { random, calls } = scriptedRandom([0xdeadbeef, 0x00000001]);

    expect(createProfile(random)).toBe("own-deadbeef00000001");
    expect(calls).toEqual(["nextU32", "nextU32"]);
  });

  it("pads small and zero draws to a fixed width", () => {
    expect(createProfile(scriptedRandom([0, 0]).random)).toBe("own-0000000000000000");
    expect(createProfile(scriptedRandom([0xffffffff, 0xa]).random)).toBe("own-ffffffff0000000a");
  });

  it("gives the same id for the same seed", () => {
    for (const seed of [0, 1, 42, 0xffffffff]) {
      expect(createProfile(createRandom(seed))).toBe(createProfile(createRandom(seed)));
    }
  });

  it("advances the generator, so repeated calls on one generator give different ids", () => {
    const random = createRandom(5);
    const ids = Array.from({ length: 50 }, () => createProfile(random));

    expect(new Set(ids).size).toBe(50);
  });

  it("gives distinct ids for distinct seeds", () => {
    const ids = new Set<string>();
    for (let seed = 0; seed < 1000; seed += 1) {
      ids.add(createProfile(createRandom(seed)));
    }

    expect(ids.size).toBe(1000);
  });

  it("never returns the demo profile id", () => {
    expect(createProfile(scriptedRandom([0, 0]).random)).not.toBe(DEMO_PROFILE_ID);
    for (let seed = 0; seed < 1000; seed += 1) {
      expect(createProfile(createRandom(seed))).not.toBe(DEMO_PROFILE_ID);
    }
  });
});

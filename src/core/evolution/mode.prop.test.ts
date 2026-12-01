import fc from "fast-check";
import { describe, it } from "vitest";
import { effectiveMode, setAppMode, type Settings } from "./mode";
import type { FitnessMode } from "./types";

const TRICKY = ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"];

const arbSpecies = fc.oneof(fc.constantFrom(...TRICKY), fc.string({ minLength: 1, maxLength: 8 }));
const arbMode = fc.constantFrom<FitnessMode>("focused", "free");
const arbChoice = fc.constantFrom<FitnessMode | "none">("focused", "free", "none");

/** A dictionary of species to modes, built with defineProperty so `__proto__` stays an own key. */
const arbSettings = fc
  .tuple(fc.array(fc.tuple(arbSpecies, arbMode), { maxLength: 8 }), arbMode)
  .map(([entries, systemMode]): Settings => {
    const appModes: Record<string, FitnessMode> = {};
    for (const [key, value] of entries) {
      Object.defineProperty(appModes, key, { value, enumerable: true, writable: true, configurable: true });
    }
    return { systemMode, appModes };
  });

describe("per-app mode isolation (Property 3)", () => {
  /**
   * Property 3: A per-app override wins for that app only
   * **Validates: Requirements 13.6**
   */
  it("effectiveMode is the own entry when present, systemMode otherwise", () => {
    fc.assert(
      fc.property(arbSettings, arbSpecies, (settings, species) => {
        const own = Object.hasOwn(settings.appModes, species);
        const expected = own
          ? Object.getOwnPropertyDescriptor(settings.appModes, species)!.value
          : settings.systemMode;
        return effectiveMode(settings, species) === expected;
      }),
      { numRuns: 200 },
    );
  });

  it("setAppMode changes only the chosen species", () => {
    fc.assert(
      fc.property(arbSettings, arbSpecies, arbChoice, (settings, s, m) => {
        const updated = setAppMode(settings, s, m === "none" ? null : m);
        const others = new Set<string>([...TRICKY, ...Object.keys(settings.appModes)]);
        others.delete(s);
        for (const other of others) {
          if (effectiveMode(updated, other) !== effectiveMode(settings, other)) return false;
        }
        const expectedForS = m === "none" ? settings.systemMode : m;
        return effectiveMode(updated, s) === expectedForS && updated.systemMode === settings.systemMode;
      }),
      { numRuns: 200 },
    );
  });
});

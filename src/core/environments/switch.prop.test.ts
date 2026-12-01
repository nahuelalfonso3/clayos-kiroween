import fc from "fast-check";
import { describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { isOneSentence } from "./reasons";
import { undoSwitch } from "./switch";
import { arbEnvironmentScript, runScript } from "./testing/arbitraries";

const t = createTranslator(en);

describe("Environment_Switch properties", () => {
  // Feature: clayos-adapt, Property 1: Every Environment_Switch has a one-sentence reason and an Undo
  it("gives every switch a different Environment, a one-sentence reason and a working Undo", () => {
    // **Validates: Requirements 4.7**
    fc.assert(
      fc.property(arbEnvironmentScript, (script) => {
        for (const { switch: sw, state, reason } of runScript(script, t)) {
          expect(sw.from).not.toBe(sw.to);
          expect(isOneSentence(reason)).toBe(true);
          expect(undoSwitch(state, sw).current).toBe(sw.from);
        }
      }),
      { numRuns: 200 },
    );
  });
});

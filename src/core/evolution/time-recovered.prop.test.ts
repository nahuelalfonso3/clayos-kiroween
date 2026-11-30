import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEMO_STORE_SCHEMA } from "../../demo/store-schema";
import { scriptedClock } from "../time/clock";
import { createRandom } from "../time/random";
import { FITNESS_CONFIG } from "./fitness-config";
import { createEvolutionLoop } from "./loop";
import { timeRecovered } from "./time-recovered";
import { arbEngineScript } from "./testing/arbitraries";
import { FakeMutationSource } from "./testing/fake-mutation-source";
import { createEvolutionState } from "./engine";
import spendingRaw from "../../demo/genomes/spending-v1.json";
import { parseAppGenome } from "../genome/validate";
import type { EngineContext, EvolutionInput, EvolutionState } from "./types";
import type { ScriptItem } from "./loop";

const parsed = parseAppGenome(spendingRaw);
if (!parsed.ok) throw new Error("spending-v1 must validate");

/**
 * A directed prefix, one day before the generated script: the Candidate of a live
 * Trial is faster, wins, and then keeps being used, so the property is not vacuous.
 */
function winningPrefix(): { inputs: ScriptItem[]; instants: Date[] } {
  const base = Date.UTC(2026, 10, 23, 9, 0, 0);
  const instants: Date[] = [];
  const at = (seconds: number): Date => {
    const d = new Date(base + seconds * 1000);
    instants.push(d);
    return d;
  };
  const inputs: ScriptItem[] = [{ kind: "addNewborn", genome: parsed.ok ? parsed.value : (undefined as never), nickname: "First", at: at(0) }];
  inputs.push({ kind: "requestMutation", species: "spending", mode: "live" });
  let t = 60;
  const task = (genomeId: string, seconds: number): void => {
    const kit = (type: "taskStarted" | "taskFinished", when: number): EvolutionInput => ({ kind: "kit", type, genomeId, at: at(when) });
    inputs.push(kit("taskStarted", t));
    inputs.push(kit("taskFinished", t + seconds));
    t += seconds + 30;
  };
  for (let i = 0; i < 4; i++) task("spending-v1", 60);
  for (let i = 0; i < 4; i++) task("spending-v2", 5);
  for (let i = 0; i < 3; i++) task("spending-v2", 5);
  return { inputs, instants };
}

function makeCtx(instants: Date[], runMode: EngineContext["runMode"]): EngineContext {
  return {
    clock: scriptedClock(instants),
    random: createRandom(7),
    config: FITNESS_CONFIG,
    runMode,
    fitnessMode: "focused",
    schema: DEMO_STORE_SCHEMA,
    t: (key) => key,
  };
}

const finishedCount = (state: EvolutionState): number => state.tasks.filter((t) => t.outcome === "finished").length;
const selectionKey = (state: EvolutionState): string => state.selections.map((s) => s.id).join("|");

describe("Property 7: Time recovered is never negative and never grows without a Selection", () => {
  // **Validates: Requirements 18.5**
  it("is at least 0 after every step and changes only on a Selection, a Selection Undo or a finished survivor Task", async () => {
    await fc.assert(
      fc.asyncProperty(arbEngineScript, fc.constantFrom("interactive" as const, "compressed" as const), async (script, runMode) => {
        const prefix = winningPrefix();
        const loop = createEvolutionLoop(
          makeCtx([...prefix.instants, ...script.instants], runMode),
          new FakeMutationSource({
            script: [{ proposal: { operator: { op: "changeProp", blockId: "week", key: "days", value: 14 }, hypothesis: "A longer week shows more.", nickname: "Longer" }, origin: "model" }],
            seed: 5,
          }),
          createEvolutionState(),
        );
        const steps = await loop.runScript([...prefix.inputs, ...script.inputs]);
        let prev = createEvolutionState();
        let sawPositive = false;
        let prevValue = timeRecovered(prev);
        for (const step of steps) {
          const value = timeRecovered(step.state);
          expect(value).toBeGreaterThanOrEqual(0);
          if (value > 0) sawPositive = true;
          if (value !== prevValue) {
            const selectionsChanged = selectionKey(step.state) !== selectionKey(prev);
            const taskFinished = finishedCount(step.state) > finishedCount(prev);
            expect(selectionsChanged || taskFinished).toBe(true);
          }
          prev = step.state;
          prevValue = value;
        }
        // The directed prefix makes the Candidate win, so the property is never vacuous.
        expect(sawPositive).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});

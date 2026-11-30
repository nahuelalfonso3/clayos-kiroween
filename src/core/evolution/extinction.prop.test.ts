import fc from "fast-check";
import { describe, expect, it } from "vitest";
import spendingRaw from "../../demo/genomes/spending-v1.json";
import { parseAppGenome } from "../genome/validate";
import type { ScriptItem } from "./loop";
import { DEMO_STORE_SCHEMA } from "../../demo/store-schema";
import { scriptedClock } from "../time/clock";
import { createRandom } from "../time/random";
import { FITNESS_CONFIG } from "./fitness-config";
import { createEvolutionLoop } from "./loop";
import { arbEngineScript } from "./testing/arbitraries";
import { FakeMutationSource } from "./testing/fake-mutation-source";
import type { EngineContext, EvolutionInput, EvolutionState } from "./types";

const parsed = parseAppGenome(spendingRaw);
if (!parsed.ok) throw new Error("spending-v1 must validate");

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A directed prefix, 60 days before the generated script, so the property is not vacuous:
 * a live Trial the Candidate wins, a Revert, an extinction after a long silence and a Revival.
 */
function lifecyclePrefix(): { inputs: ScriptItem[]; instants: Date[] } {
  const base = Date.UTC(2026, 10, 24, 9, 0, 0) - 60 * DAY_MS;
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
  for (let i = 0; i < 3; i++) task("spending-v1", 60);
  for (let i = 0; i < 3; i++) task("spending-v2", 5);
  inputs.push({ kind: "revert", species: "spending", at: at(t + 60) });
  inputs.push({ kind: "tick", at: at(t + 120 + 30 * 86_400) });
  inputs.push({ kind: "revive", genomeId: "spending-v2", at: at(t + 180 + 30 * 86_400) });
  return { inputs, instants };
}

/**
 * Property 6: Extinction never deletes.
 * **Validates: Requirements 14.7**
 */
describe("Property 6: extinction never deletes", () => {
  it("keeps every Specimen, with the same genome, through ticks, Revivals, Reverts and restores", async () => {
    await fc.assert(
      fc.asyncProperty(arbEngineScript, fc.integer({ min: 1, max: 1000 }), async (script, seed) => {
        const prefix = lifecyclePrefix();
        const inputs = [...prefix.inputs, ...script.inputs];
        const instants = [...prefix.instants, ...script.instants];
        const ctx: EngineContext = {
          clock: scriptedClock(instants),
          random: createRandom(seed),
          config: FITNESS_CONFIG,
          runMode: "interactive",
          fitnessMode: "focused",
          schema: DEMO_STORE_SCHEMA,
          t: (key) => key,
        };
        const loop = createEvolutionLoop(ctx, new FakeMutationSource({
            script: [{ proposal: { operator: { op: "changeProp", blockId: "week", key: "days", value: 14 }, hypothesis: "A longer week shows more.", nickname: "Longer" }, origin: "model" }],
            seed: 5,
            then: "none",
          }));
        const steps = await loop.runScript(inputs);

        // The prefix must really reach an extinction, a Revival and a Revert.
        const kinds = new Set(steps.flatMap((st) => st.effects.map((e) => e.kind)));
        expect(kinds.has("extinct")).toBe(true);
        expect(kinds.has("revived")).toBe(true);
        expect(kinds.has("selected")).toBe(true);
        expect(steps.some((st) => st.input.kind === "revert" && st.state.specimens.some((sp) => sp.status === "fossil"))).toBe(true);

        let prev: EvolutionState | null = null;
        for (const step of steps) {
          const next = step.state;
          if (prev && step.input.kind !== "removeNewborn") {
            // Only the birth Undo may delete a Specimen. A birth or an accepted mutation may add one.
            const prevIds = new Set(prev.specimens.map((s) => s.id));
            const added = next.specimens.filter((s) => !prevIds.has(s.id)).length;
            if (step.input.kind === "addNewborn" || step.input.kind === "mutationAnswered") {
              if (added > 1) throw new Error(`${step.input.kind} added ${added} specimens`);
            } else if (added !== 0 || next.specimens.length !== prev.specimens.length) {
              throw new Error(`${step.input.kind} changed the Specimen count`);
            }
            for (const before of prev.specimens) {
              const after = next.specimens.find((s) => s.id === before.id);
              if (!after) throw new Error(`${step.input.kind} deleted ${before.id}`);
              if (JSON.stringify(after.genome) !== JSON.stringify(before.genome)) {
                throw new Error(`${step.input.kind} changed the genome of ${before.id}`);
              }
            }
          }
          prev = next;
        }
      }),
      { numRuns: 100 },
    );
  });
});

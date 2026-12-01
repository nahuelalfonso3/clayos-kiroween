import fc from "fast-check";
import { describe, expect, it } from "vitest";
import spendingRaw from "../../demo/genomes/spending-v1.json";
import { DEMO_STORE_SCHEMA } from "../../demo/store-schema";
import { parseAppGenome } from "../genome/validate";
import { scriptedClock } from "../time/clock";
import { createRandom } from "../time/random";
import { FITNESS_CONFIG } from "./fitness-config";
import { createEvolutionLoop, type ScriptItem } from "./loop";
import { arbEngineScript } from "./testing/arbitraries";
import { FakeMutationSource } from "./testing/fake-mutation-source";
import type { EngineContext, EvolutionInput } from "./types";

const parsed = parseAppGenome(spendingRaw);
if (!parsed.ok) throw new Error("spending-v1 must validate");
const spending = parsed.value;
const T0 = new Date("2026-11-24T09:00:00Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

function makeCtx(instants: Date[] = [T0]): EngineContext {
  return {
    clock: scriptedClock(instants),
    random: createRandom(3),
    config: FITNESS_CONFIG,
    runMode: "interactive",
    fitnessMode: "focused",
    schema: DEMO_STORE_SCHEMA,
    t: (key) => key,
  };
}

const birth: EvolutionInput = { kind: "addNewborn", genome: spending, nickname: "First", at: T0 };

describe("createEvolutionLoop", () => {
  it("asks the injected source for a live mutation and queues the answer", async () => {
    const source = new FakeMutationSource({ then: "none" });
    const loop = createEvolutionLoop(makeCtx(), source);
    const steps = await loop.runScript([birth, { kind: "requestMutation", species: "spending", mode: "live" }]);
    expect(source.calls).toHaveLength(1);
    expect(source.calls[0]?.species).toBe("spending");
    expect(steps.map((s) => s.input.kind)).toEqual(["addNewborn", "requestMutation", "mutationAnswered"]);
    expect(loop.getState().pendingAsk).toEqual({});
  });

  it("does not block kit inputs while a proposal is in flight", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => (release = r));
    const slow = {
      async propose() {
        await gate;
        return { proposal: null, why: "none" as const };
      },
    };
    const loop = createEvolutionLoop(makeCtx(), slow);
    loop.dispatch(birth);
    loop.dispatch({ kind: "requestMutation", species: "spending", mode: "live" });
    loop.dispatch({ kind: "kit", type: "taskStarted", genomeId: "spending-v1", at: at(1) });
    expect(loop.getState().openTasks["spending-v1"]).toBeDefined();
    expect(Object.keys(loop.getState().pendingAsk)).toEqual(["spending"]);
    release?.();
    await loop.settled();
    expect(loop.getState().pendingAsk).toEqual({});
  });

  it("turns a throwing source into a no-proposal answer", async () => {
    const loop = createEvolutionLoop(makeCtx(), {
      propose: () => Promise.reject(new Error("boom")),
    });
    const steps = await loop.runScript([birth, { kind: "requestMutation", species: "spending", mode: "live" }]);
    const answered = steps.at(-1)?.input;
    expect(answered).toMatchObject({ kind: "mutationAnswered", proposal: null, why: "error" });
  });

  it("gives equal states when one fixed script and seed run twice", async () => {
    const script: ScriptItem[] = [
      birth,
      { kind: "kit", type: "taskStarted", genomeId: "spending-v1", at: at(1) },
      { kind: "kit", type: "taskFinished", genomeId: "spending-v1", at: at(2) },
      { kind: "requestMutation", species: "spending", mode: "live" },
    ];
    const run = async () => {
      const loop = createEvolutionLoop(makeCtx(), new FakeMutationSource({ seed: 9 }));
      await loop.runScript(script);
      return loop.getState();
    };
    expect(await run()).toEqual(await run());
  });

  it("receives proposals only through the injected source", async () => {
    const none = new FakeMutationSource({ then: "none" });
    const loop = createEvolutionLoop(makeCtx(), none);
    const steps = await loop.runScript([
      birth,
      { kind: "kit", type: "taskStarted", genomeId: "spending-v1", at: at(1) },
      { kind: "kit", type: "taskFinished", genomeId: "spending-v1", at: at(2) },
    ]);
    // No ask was made, so the source was never called and no answer arrived.
    expect(none.calls).toHaveLength(0);
    expect(steps.some((s) => s.input.kind === "mutationAnswered")).toBe(false);

    await loop.runScript([{ kind: "requestMutation", species: "spending", mode: "live" }]);
    expect(none.calls).toHaveLength(1);
    expect(loop.getState().specimens.every((s) => s.status !== "on trial")).toBe(true);
  });

  it("keeps listeners after reset and starts the next step from the new state", () => {
    const loop = createEvolutionLoop(makeCtx(), new FakeMutationSource({ then: "none" }));
    const seen: number[] = [];
    loop.subscribe((step) => seen.push(step.state.specimens.length));
    loop.dispatch(birth);
    expect(seen).toEqual([1]);
    const fresh = createEvolutionLoop(makeCtx(), new FakeMutationSource({ then: "none" })).getState();
    loop.reset(fresh);
    expect(loop.getState().specimens).toHaveLength(0);
    loop.dispatch(birth);
    expect(seen).toEqual([1, 1]);
    expect(loop.getState().specimens).toHaveLength(1);
  });

  it("gives equal states when the same script runs twice", async () => {
    await fc.assert(
      fc.asyncProperty(arbEngineScript, async ({ inputs, instants }) => {
        const run = async (items: ScriptItem[]) => {
          const loop = createEvolutionLoop(makeCtx(instants), new FakeMutationSource({ seed: 5 }));
          await loop.runScript(items);
          return loop.getState();
        };
        expect(await run(inputs)).toEqual(await run(inputs));
      }),
      { numRuns: 25 },
    );
  });
});

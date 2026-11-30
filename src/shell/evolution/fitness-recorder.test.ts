import { describe, expect, it, vi } from "vitest";
import { FITNESS_CONFIG } from "../../core/evolution/fitness-config";
import { fromRecords } from "../../core/evolution/records";
import type { EngineContext, MutationSource } from "../../core/evolution/types";
import spendingRaw from "../../demo/genomes/spending-v1.json";
import { DEMO_STORE_SCHEMA } from "../../demo/store-schema";
import { parseAppGenome } from "../../core/genome/validate";
import type { DataStore, StoreRecord } from "../../core/store";
import { scriptedClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import { createFitnessRecorder } from "./fitness-recorder";

const parsed = parseAppGenome(spendingRaw);
if (!parsed.ok) throw new Error("spending-v1 must validate");
const genome = parsed.value;
const T0 = new Date("2026-11-24T09:00:00Z");

const ctx: EngineContext = {
  clock: scriptedClock([T0]),
  random: createRandom(3),
  config: FITNESS_CONFIG,
  runMode: "interactive",
  fitnessMode: "focused",
  schema: DEMO_STORE_SCHEMA,
  t: (key) => key,
};
const source: MutationSource = { propose: async () => ({ proposal: null, why: "none" }) };

/** A store that keeps records in maps and can be told to fail its next puts. */
function fakeStore() {
  const data: Record<string, Map<string, StoreRecord>> = {};
  const state = { failPuts: 0 };
  const store = {
    put: async (_p: string, collection: string, record: StoreRecord) => {
      if (state.failPuts > 0) {
        state.failPuts -= 1;
        throw new Error("disk full");
      }
      (data[collection] ??= new Map()).set(record.id, record);
    },
    remove: async (_p: string, collection: string, id: string) => {
      data[collection]?.delete(id);
    },
  } as unknown as DataStore;
  const read = (name: string) => [...(data[name]?.values() ?? [])];
  return { store, state, read };
}

function setup(onEffects = vi.fn()) {
  const fake = fakeStore();
  const recorder = createFitnessRecorder({ store: fake.store, profileId: "demo", ctx, source, onEffects });
  return { ...fake, recorder, onEffects };
}

describe("createFitnessRecorder", () => {
  it("maps sink and window events one to one and writes the records", async () => {
    const { recorder, read } = setup();
    recorder.dispatch({ kind: "addNewborn", genome, nickname: "First", at: T0 });
    recorder.recordWindow({ action: "opened", genomeId: genome.id, species: genome.species, at: T0 });
    recorder.recordSink({ type: "taskStarted", genomeId: genome.id, blockId: "log", at: T0 });
    recorder.recordSink({ type: "step", genomeId: genome.id, blockId: "log", at: T0 });
    expect(recorder.getState().openTasks[genome.id]?.steps).toBe(1);
    recorder.recordSink({ type: "taskFinished", genomeId: genome.id, blockId: "log", at: T0 });
    await recorder.settled();
    expect(recorder.getState().tasks).toHaveLength(1);
    expect(read("tasks")).toHaveLength(1);
    const rebuilt = fromRecords({ specimens: read("specimens"), tasks: read("tasks"), selections: read("selections") });
    expect(rebuilt.specimens.map((s) => s.id)).toEqual([genome.id]);
  });

  it("keeps the state on a failed write and retries it on the next diff", async () => {
    const { recorder, read, state } = setup();
    state.failPuts = 1;
    recorder.dispatch({ kind: "addNewborn", genome, nickname: "First", at: T0 });
    await recorder.settled();
    expect(recorder.getState().specimens).toHaveLength(1);
    expect(read("specimens")).toHaveLength(0);
    recorder.recordWindow({ action: "opened", genomeId: genome.id, species: genome.species, at: T0 });
    await recorder.settled();
    expect(read("specimens").some((r) => r.id === genome.id)).toBe(true);
  });

  it("notifies subscribers and hands effects over in the same pass", () => {
    const onEffects = vi.fn();
    const { recorder } = setup(onEffects);
    const seen: number[] = [];
    const off = recorder.subscribe((s) => seen.push(s.specimens.length));
    recorder.dispatch({ kind: "addNewborn", genome, nickname: "First", at: T0 });
    expect(seen).toEqual([1]);
    off();
    recorder.dispatch({ kind: "requestMutation", species: genome.species, mode: "live" });
    expect(seen).toEqual([1]);
  });
});

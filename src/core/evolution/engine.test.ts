import { describe, expect, it } from "vitest";
import spendingRaw from "../../demo/genomes/spending-v1.json";
import { DEMO_STORE_SCHEMA } from "../../demo/store-schema";
import { parseAppGenome } from "../genome/validate";
import { scriptedClock } from "../time/clock";
import { createRandom } from "../time/random";
import { createEvolutionState, evolve } from "./engine";
import { FITNESS_CONFIG } from "./fitness-config";
import { turnOf } from "./trials";
import type { EngineContext, EvolutionInput, EvolutionState } from "./types";

const parsed = parseAppGenome(spendingRaw);
if (!parsed.ok) throw new Error("spending-v1 must validate");
const spending = parsed.value;
const T0 = new Date("2026-11-24T09:00:00Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

const ctx = (): EngineContext => ({
  clock: scriptedClock([T0]),
  random: createRandom(3),
  config: FITNESS_CONFIG,
  runMode: "interactive",
  fitnessMode: "focused",
  schema: DEMO_STORE_SCHEMA,
  t: (key) => key,
});

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

function born(): EvolutionState {
  return evolve(createEvolutionState(), { kind: "addNewborn", genome: spending, nickname: "First", at: T0 }, ctx()).state;
}

describe("evolve", () => {
  it("leaves its input state unchanged", () => {
    const inputs: EvolutionInput[] = [
      { kind: "kit", type: "taskStarted", genomeId: spending.id, at: at(1) },
      { kind: "kit", type: "step", genomeId: spending.id, at: at(2) },
      { kind: "kit", type: "taskFinished", genomeId: spending.id, at: at(3) },
      { kind: "lockGene", genomeId: spending.id, path: "blocks.log.props.fields" },
      { kind: "requestMutation", species: spending.species, mode: "live" },
      { kind: "setPilotMode", on: true },
      { kind: "tick", at: at(60 * 24 * 40) },
    ];
    let state = born();
    for (const input of inputs) {
      const frozen = deepFreeze(state);
      const snapshot = structuredClone(frozen);
      const next = evolve(frozen, input, ctx()).state;
      expect(frozen).toEqual(snapshot);
      state = next;
    }
  });

  it("emits askMutation at once for a live requestMutation", () => {
    const state = born();
    const result = evolve(state, { kind: "requestMutation", species: spending.species, mode: "live" }, ctx());
    const ask = result.effects.find((e) => e.kind === "askMutation");
    expect(ask).toMatchObject({ kind: "askMutation", species: "spending", mode: "live", nextVersion: 2 });
    expect(ask && "incumbent" in ask ? ask.incumbent.id : null).toBe(spending.id);
    expect(result.state.pendingAsk).toEqual({ spending: "live" });
  });

  it("rewrites the Incumbent's locked list on lock and unlock", () => {
    const path = "blocks.total.props.template";
    const locked = evolve(born(), { kind: "lockGene", genomeId: spending.id, path }, ctx()).state;
    const lockedList = locked.specimens[0]?.genome.locked ?? [];
    expect(lockedList).toContain(path);

    const again = evolve(locked, { kind: "lockGene", genomeId: spending.id, path }, ctx()).state;
    expect(again.specimens[0]?.genome.locked.filter((p) => p === path)).toHaveLength(1);

    const unlocked = evolve(locked, { kind: "unlockGene", genomeId: spending.id, path }, ctx()).state;
    expect(unlocked.specimens[0]?.genome.locked).not.toContain(path);
  });
});

describe("evolve: a Hybrid is a species like any other (clayos-extras 4.8)", () => {
  const hybrid = {
    ...spending,
    id: "spending-dev-news-v1",
    species: "spending-dev-news",
    gen: 2,
    parents: ["spending-v1", "dev-news-v1"],
  };
  const newborn = () =>
    evolve(createEvolutionState(), { kind: "addNewborn", genome: hybrid, nickname: "Chimera", at: T0 }, ctx()).state;

  it("goes through one mutation and one Selection", () => {
    let state = newborn();
    const asked = evolve(state, { kind: "requestMutation", species: hybrid.species, mode: "live" }, ctx());
    expect(asked.effects.find((e) => e.kind === "askMutation")).toMatchObject({ species: hybrid.species });
    const answered = evolve(
      asked.state,
      {
        kind: "mutationAnswered",
        species: hybrid.species,
        mode: "live",
        proposal: { operator: { op: "removeBlock", blockId: "week" }, hypothesis: "Fewer blocks, faster", nickname: "Lean" },
      },
      ctx(),
    );
    expect(answered.effects.some((e) => e.kind === "trialStarted")).toBe(true);
    state = answered.state;
    const selected = [];
    for (let i = 0; i < 12 && selected.length === 0; i++) {
      const id = turnOf(state, hybrid.species);
      if (!id) break;
      const t0 = at(10 + i * 10);
      state = evolve(state, { kind: "kit", type: "taskStarted", genomeId: id, at: t0 }, ctx()).state;
      const done = evolve(state, { kind: "kit", type: "taskFinished", genomeId: id, at: at(10 + i * 10 + 1) }, ctx());
      state = done.state;
      selected.push(...done.effects.filter((e) => e.kind === "selected"));
    }
    expect(selected).toHaveLength(1);
    expect(state.selections).toHaveLength(1);
    expect(state.selections[0]?.species).toBe(hybrid.species);
    expect(state.specimens.filter((s) => s.status === "fossil")).toHaveLength(1);
  });

  it("is extinguished like any species when unused", () => {
    const result = evolve(newborn(), { kind: "tick", at: at(60 * 24 * 14) }, ctx());
    expect(result.effects.find((e) => e.kind === "extinct")).toMatchObject({
      species: hybrid.species,
      formerIncumbentId: hybrid.id,
      days: 14,
    });
    expect(result.state.specimens[0]).toMatchObject({ status: "extinct", cause: { kind: "extinct", days: 14 } });
  });
});

import { describe, expect, it } from "vitest";
import { genomeContentKey } from "../../core/evolution/content-key";
import { lookupMutationCache } from "../../core/evolution/mutation-cache";
import type { EvolutionState, Specimen } from "../../core/evolution/types";
import type { AppGenome } from "../../core/genome";
import { DEMO_GENOMES } from "../../demo/genomes";
import { DEMO_STORE_SCHEMA } from "../../demo/store-schema";
import { FIXTURE_MUTATION_CACHE } from "../../pages/api/_mutate/testing/fixture-mutation-cache";
import { mutateReadyApp } from "./mutate-ready";

const CTX = { schema: DEMO_STORE_SCHEMA, now: new Date("2026-02-03T10:00:00.000Z") };

function specimen(genome: AppGenome, number: number): Specimen {
  return {
    id: genome.id,
    species: genome.species,
    genome,
    status: "alive",
    number,
    version: genome.gen,
    nickname: "",
    enteredAt: CTX.now.toISOString(),
    incumbentSince: CTX.now.toISOString(),
    askFrom: null,
    askAfter: 0,
  };
}

function stateOf(genomes: readonly AppGenome[]): EvolutionState {
  return {
    specimens: genomes.map((g, i) => specimen(g, i + 1)),
    tasks: [],
    openTasks: {},
    selections: [],
    pilotMode: false,
    nextSpecimenNumber: genomes.length + 1,
    lastClosed: {},
    pendingAsk: {},
  };
}

const apps = (gs: readonly AppGenome[]) => gs.map((g) => ({ id: g.id, species: g.species }));

describe("mutateReadyApp", () => {
  const [first, second] = DEMO_GENOMES as [AppGenome, AppGenome];
  const evo = stateOf([first, second]);
  const installed = apps([first, second]);

  it("picks the first app in Dock order with an accepted cached mutation", () => {
    expect(mutateReadyApp(installed, evo, FIXTURE_MUTATION_CACHE, CTX)).toBe(first.id);
  });

  it("skips an app whose cached proposal is absent or rejected", () => {
    const onlySecond = FIXTURE_MUTATION_CACHE.filter((e) => e.genomeId === second.id);
    expect(onlySecond.length).toBeGreaterThan(0);
    expect(mutateReadyApp(installed, evo, onlySecond, CTX)).toBe(second.id);

    // Absent: the first app has no entry at all.
    expect(mutateReadyApp(installed, evo, onlySecond, CTX)).toBe(second.id);
  });

  it("skips an app whose cached entry matches its key but applyMutation rejects it", () => {
    const firstEntry = FIXTURE_MUTATION_CACHE.find((e) => e.genomeId === first.id)!;
    const op = firstEntry.proposal.operator;
    expect(op.op).toBe("changeProp");
    const blockId = (op as { blockId: string }).blockId;

    // Lock the very block the cached proposal changes, then cache that proposal under the locked genome's key.
    const locked = { ...first, locked: [`blocks.${blockId}`] } as AppGenome;
    const rejecting = { ...firstEntry, contentKey: genomeContentKey(locked) };
    const secondEntry = FIXTURE_MUTATION_CACHE.find((e) => e.genomeId === second.id)!;
    const lockedEvo = stateOf([locked, second]);

    // The key matches, so only applyMutation's rejection can make this app be skipped.
    expect(lookupMutationCache([rejecting], locked, { ...CTX, version: 2 })).toBeNull();
    expect(mutateReadyApp(installed, lockedEvo, [rejecting], CTX)).toBeNull();
    expect(mutateReadyApp(installed, lockedEvo, [rejecting, secondEntry], CTX)).toBe(second.id);
  });

  it("returns null when nothing qualifies", () => {
    expect(mutateReadyApp(installed, evo, [], CTX)).toBeNull();
    expect(mutateReadyApp([], evo, FIXTURE_MUTATION_CACHE, CTX)).toBeNull();
  });
});

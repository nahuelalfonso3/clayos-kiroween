import { describe, expect, it, vi } from "vitest";
import { summarize } from "../evolution/fitness";
import type { MutationCache } from "../evolution/mutation-cache";
import type { AppGenome } from "../genome/schema";
import { createSimulationMutationSource } from "./mutation-source";
import { FIXTURE_CACHE, FIXTURE_GENOMES } from "./testing/fixture-cache";
import { FIXTURE_STORE_SCHEMA } from "./testing/fixture-week";

const spending = FIXTURE_GENOMES.find((g) => g.species === "spending") as AppGenome;
const ask = (source: ReturnType<typeof createSimulationMutationSource>, incumbent: AppGenome) =>
  source.propose({
    species: incumbent.species,
    mode: "compressed",
    incumbent,
    fitness: summarize([]),
    schema: FIXTURE_STORE_SCHEMA,
    nextVersion: 2,
  });

describe("createSimulationMutationSource", () => {
  it("answers a cached Incumbent with its proposal and origin cache", async () => {
    const onAsk = vi.fn();
    const answer = await ask(createSimulationMutationSource(FIXTURE_CACHE, { onAsk }), spending);
    expect(answer.proposal).not.toBeNull();
    expect(answer).toMatchObject({ origin: "cache" });
    expect(onAsk).not.toHaveBeenCalled();
  });

  it("gives no proposal for an uncached Incumbent and triggers onAsk", async () => {
    const onAsk = vi.fn();
    const answer = await ask(createSimulationMutationSource([], { onAsk }), spending);
    expect(answer.proposal).toBeNull();
    expect(onAsk).toHaveBeenCalledTimes(1);
    expect(onAsk).toHaveBeenCalledWith(spending);
  });

  it("gives no proposal when applyMutation rejects the cached one", async () => {
    const entry = FIXTURE_CACHE.find((e) => e.genomeId === spending.id)!;
    const bad: MutationCache = [
      { ...entry, proposal: { ...entry.proposal, operator: { op: "removeBlock", blockId: "does-not-exist" } } },
    ];
    const answer = await ask(createSimulationMutationSource(bad), spending);
    expect(answer.proposal).toBeNull();
  });
});

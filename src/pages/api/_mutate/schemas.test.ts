import { describe, expect, it } from "vitest";
import { genomeContentKey } from "../../../core/evolution/content-key";
import type { AppGenome } from "../../../core/genome";
import { DEMO_PROFILE_ID } from "../../../core/store";
import { DEMO_GENOMES } from "../../../demo/genomes";
import { DEMO_STORE_SCHEMA } from "../../../demo/store-schema";
import { MutationRequestSchema } from "./mutation-request";
import { lookupMutationCache, MutationCacheEntrySchema } from "./mutation-cache";
import { toProposal, type ModelProposal } from "./model-proposal-schema";
import { FIXTURE_MUTATION_CACHE } from "./testing/fixture-mutation-cache";

// Example tests for the mutation schemas and the cache lookup (Requirements 9.10, 9.11).

const SPENDING = DEMO_GENOMES.find((g) => g.species === "spending") as AppGenome;
const CTX = { schema: DEMO_STORE_SCHEMA, version: 2, now: new Date("2026-02-03T10:00:00.000Z") };

const FITNESS = {
  taskCount: 5,
  medianSeconds: 12,
  medianSteps: 4,
  abandonRate: 0,
  undoRate: 0.1,
  reopenRate: 0,
  searchRate: 0,
};

function request(overrides: Record<string, unknown> = {}): unknown {
  return {
    profileId: DEMO_PROFILE_ID,
    genome: SPENDING,
    fitness: FITNESS,
    collections: [],
    nextVersion: 2,
    ...overrides,
  };
}

describe("MutationRequestSchema", () => {
  it("accepts a well-formed request", () => {
    expect(MutationRequestSchema.safeParse(request()).success).toBe(true);
  });

  it("rejects an unknown nested field", () => {
    expect(
      MutationRequestSchema.safeParse(request({ fitness: { ...FITNESS, extra: 1 } })).success,
    ).toBe(false);
    expect(MutationRequestSchema.safeParse(request({ surprise: true })).success).toBe(false);
  });

  it("accepts nextVersion 2 and 999, and rejects 1 and 1000", () => {
    expect(MutationRequestSchema.safeParse(request({ nextVersion: 2 })).success).toBe(true);
    expect(MutationRequestSchema.safeParse(request({ nextVersion: 999 })).success).toBe(true);
    expect(MutationRequestSchema.safeParse(request({ nextVersion: 1 })).success).toBe(false);
    expect(MutationRequestSchema.safeParse(request({ nextVersion: 1000 })).success).toBe(false);
  });

  it("rejects a rate of 1.1", () => {
    expect(
      MutationRequestSchema.safeParse(request({ fitness: { ...FITNESS, abandonRate: 1.1 } })).success,
    ).toBe(false);
  });

  it("rejects a negative or infinite number", () => {
    for (const bad of [-1, Number.POSITIVE_INFINITY, Number.NaN]) {
      expect(
        MutationRequestSchema.safeParse(request({ fitness: { ...FITNESS, medianSeconds: bad } })).success,
      ).toBe(false);
    }
    expect(
      MutationRequestSchema.safeParse(request({ fitness: { ...FITNESS, undoRate: -0.1 } })).success,
    ).toBe(false);
  });
});

describe("toProposal", () => {
  const base = { hypothesis: "Fewer taps should help.", nickname: "Merged" };
  const block = { id: "m", type: "text" as const, propsJson: '{"template":"hi"}' };

  it("rejects a mergeBlocks with three ids", () => {
    const wire: ModelProposal = {
      ...base,
      operator: { op: "mergeBlocks", blockIds: ["log", "total", "week"], block },
    };
    const result = toProposal(wire);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toContain("exactly 2");
  });

  it("rejects bad propsJson", () => {
    const wire: ModelProposal = {
      ...base,
      operator: { op: "addBlock", at: 0, block: { ...block, propsJson: "{not json" } },
    };
    const result = toProposal(wire);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toContain("propsJson");
  });

  it("accepts a valid changeProp", () => {
    const wire: ModelProposal = {
      ...base,
      operator: { op: "changeProp", blockId: "week", key: "days", valueJson: "3" },
    };
    expect(toProposal(wire).ok).toBe(true);
  });
});

describe("lookupMutationCache", () => {
  it("hits on the fixture entry for the same content key", () => {
    const hit = lookupMutationCache(FIXTURE_MUTATION_CACHE, SPENDING, CTX);
    expect(hit?.entry.contentKey).toBe(genomeContentKey(SPENDING));
    expect(hit?.candidate.id).not.toBe(SPENDING.id);
  });

  it("misses on another key", () => {
    const other = DEMO_GENOMES.find((g) => g.species !== "spending") as AppGenome;
    const entries = FIXTURE_MUTATION_CACHE.filter((e) => e.contentKey === genomeContentKey(SPENDING));
    expect(lookupMutationCache(entries, other, CTX)).toBeNull();
    expect(lookupMutationCache([], SPENDING, CTX)).toBeNull();
  });

  it("misses on a proposal that touches a lock", () => {
    const entry = MutationCacheEntrySchema.parse({
      contentKey: genomeContentKey(SPENDING),
      genomeId: SPENDING.id,
      proposal: {
        operator: { op: "changeProp", blockId: "week", key: "days", value: 3 },
        hypothesis: "A shorter chart is quicker to read.",
        nickname: "Short week",
      },
      recordedWith: "fixture-primary-model",
      recordedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(lookupMutationCache([entry], SPENDING, CTX)).not.toBeNull();
    const locked: AppGenome = { ...SPENDING, locked: ["blocks.week.props.days"] };
    expect(lookupMutationCache([entry], locked, CTX)).toBeNull();
  });
});

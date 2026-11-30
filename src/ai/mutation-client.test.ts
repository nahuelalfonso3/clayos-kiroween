import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { genomeContentKey } from "../core/evolution/content-key";
import type { AppGenome } from "../core/genome";
import { fixedClock } from "../core/time/clock";
import type { CollectionSchema } from "../core/store";
import { DEMO_GENOMES } from "../demo/genomes";
import { MutationAnswerSchema } from "../pages/api/_mutate/mutation-answer";
import { FIXTURE_MUTATION_CACHE } from "../pages/api/_mutate/testing/fixture-mutation-cache";
import { createMutationClient, MUTATION_TIMEOUT_MS } from "./mutation-client";

const NOW = new Date("2026-02-03T10:00:00.000Z");
const SPENDING = DEMO_GENOMES.find((g) => g.species === "spending") as AppGenome;
// Same blocks as the demo genome except a changed purpose, so no bundled entry matches it.
const NON_DEMO: AppGenome = {
  ...SPENDING,
  purpose: "Something no cache has ever seen",
  blocks: SPENDING.blocks.map((b, i) => (i === 0 ? { ...b, id: `${b.id}-x` } : b)),
};
const FITNESS = {
  taskCount: 5,
  medianSeconds: 12,
  medianSteps: 4,
  abandonRate: 0,
  undoRate: 0.1,
  reopenRate: 0,
  searchRate: 0,
};

const COLLECTIONS = [
  { name: "apps", fields: ["id"] },
  { name: "unborn", fields: ["id"] },
  { name: "specimens", fields: ["id"] },
  { name: "tasks", fields: ["id"] },
  { name: "selections", fields: ["id"] },
  { name: "expenses", fields: ["amount", "note"] },
] as unknown as CollectionSchema[];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function make(fetchImpl: typeof fetch) {
  return createMutationClient({
    fetch: fetchImpl,
    clock: fixedClock(NOW),
    bundled: { mutations: FIXTURE_MUTATION_CACHE },
  });
}

function input(incumbent: AppGenome) {
  return {
    profileId: "demo",
    incumbent,
    fitness: FITNESS,
    collections: COLLECTIONS,
    nextVersion: 2,
  };
}

describe("mutation client", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("the fixture genome for the failure tests has no bundled entry", () => {
    expect(FIXTURE_MUTATION_CACHE.some((e) => e.contentKey === genomeContentKey(NON_DEMO))).toBe(false);
    expect(FIXTURE_MUTATION_CACHE.some((e) => e.contentKey === genomeContentKey(SPENDING))).toBe(true);
  });

  it("posts the genome, fitness and next version without the internal collections", async () => {
    const fetchMock = vi.fn(async () => json({ kind: "none" }));
    const result = await make(fetchMock as unknown as typeof fetch).requestMutation(input(SPENDING));
    expect(result).toEqual({ kind: "none" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/mutate");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body as string);
    expect(body.profileId).toBe("demo");
    expect(body.genome.id).toBe(SPENDING.id);
    expect(body.fitness).toEqual(FITNESS);
    expect(body.nextVersion).toBe(2);
    expect(body.collections.map((c: { name: string }) => c.name)).toEqual(["expenses"]);
  });

  it("aborts after 50 seconds and, for a non-demo genome, stays failed", async () => {
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    expect(MUTATION_TIMEOUT_MS).toBe(50_000);
    const pending = make(fetchMock as unknown as typeof fetch).requestMutation(input(NON_DEMO));
    await vi.advanceTimersByTimeAsync(49_999);
    const signal = (fetchMock.mock.calls[0]![1] as RequestInit).signal!;
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
    await expect(pending).resolves.toEqual({ kind: "failed" });
  });

  it("treats an answer that passes neither schema as a failed call", async () => {
    const fetchMock = vi.fn(async () => json({ hello: "world" }));
    const result = await make(fetchMock as unknown as typeof fetch).requestMutation(input(NON_DEMO));
    expect(result).toEqual({ kind: "failed" });
  });

  it("answers a demo genome from the bundled entry, stamped with the Clock, on a 503", async () => {
    const fetchMock = vi.fn(async () => json({ code: "cache_only", message: "Resting." }, 503));
    const result = await make(fetchMock as unknown as typeof fetch).requestMutation(input(SPENDING));
    const parsed = MutationAnswerSchema.parse(result);
    if (parsed.kind !== "mutated") throw new Error("expected a mutation");
    expect(parsed.origin).toBe("cache");
    expect(parsed.candidate.born).toBe(NOW.toISOString());
    expect(parsed.candidate.parents).toEqual([SPENDING.id]);
    expect(parsed.proposal.hypothesis).toBe(parsed.candidate.hypothesis);
  });

  it("stays failed for a non-demo genome after a failed call", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    const result = await make(fetchMock as unknown as typeof fetch).requestMutation(input(NON_DEMO));
    expect(result).toEqual({ kind: "failed" });
  });

  it("returns the Typed_Error the server sent for a non-demo genome", async () => {
    const error = { code: "daily_cap_reached", message: "Enough for today." };
    const fetchMock = vi.fn(async () => json(error, 429));
    const result = await make(fetchMock as unknown as typeof fetch).requestMutation(input(NON_DEMO));
    expect(result).toEqual(error);
  });
});

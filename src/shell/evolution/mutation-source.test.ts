import { describe, expect, it } from "vitest";
import type { MutationClient } from "../../ai/mutation-client";
import spendingRaw from "../../demo/genomes/spending-v1.json";
import { parseAppGenome } from "../../core/genome/validate";
import { createDesktopMutationSource } from "./mutation-source";

const parsed = parseAppGenome(spendingRaw);
if (!parsed.ok) throw new Error("spending-v1 must validate");

const FITNESS = { taskCount: 0, medianSeconds: 0, medianSteps: 0, abandonRate: 0, undoRate: 0, reopenRate: 0, searchRate: 0 };
const input = {
  species: "spending",
  mode: "live" as const,
  incumbent: parsed.value,
  fitness: FITNESS,
  schema: [],
  nextVersion: 2,
};

function sourceFor(answer: unknown) {
  const client = { requestMutation: async () => answer } as unknown as MutationClient;
  return createDesktopMutationSource(client, { profileId: "demo", schema: [] });
}

describe("createDesktopMutationSource", () => {
  it("keeps the Typed_Error code as why", async () => {
    const result = await sourceFor({ code: "daily_cap_reached", message: "x" }).propose(input);
    expect(result).toEqual({ proposal: null, why: "daily_cap_reached" });
  });

  it("maps other codes to error, none to none and a failed call to failed", async () => {
    expect(await sourceFor({ code: "too_large", message: "x" }).propose(input)).toEqual({ proposal: null, why: "error" });
    expect(await sourceFor({ kind: "none" }).propose(input)).toEqual({ proposal: null, why: "none" });
    expect(await sourceFor({ kind: "failed" }).propose(input)).toEqual({ proposal: null, why: "failed" });
  });

  it("returns the proposal with its origin", async () => {
    const proposal = { op: "x" };
    const result = await sourceFor({ kind: "mutated", proposal, candidate: {}, origin: "cache" }).propose(input);
    expect(result).toEqual({ proposal, origin: "cache" });
  });
});

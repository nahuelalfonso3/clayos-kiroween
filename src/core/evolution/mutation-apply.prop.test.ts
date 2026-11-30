import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isBindableGenome } from "../genome/bindable";
import type { AppGenome } from "../genome/schema";
import { arbAppGenome } from "../genome/testing/arbitraries";
import { parseAppGenome } from "../genome/validate";
import type { CollectionSchema } from "../store";
import { arbCollectionSchema } from "../store/testing/arbitraries";
import { applyMutation } from "./mutation-apply";
import { arbProposal } from "./testing/arbitraries";

/** A Store_Schema holding the genome's own bindings plus random extras. */
function schemaFor(genome: AppGenome, extras: readonly CollectionSchema[]): CollectionSchema[] {
  const own = new Map<string, CollectionSchema>();
  for (const b of genome.blocks) {
    for (const name of [b.reads, b.writes]) {
      if (name !== undefined) own.set(name, { name, fields: [], systemSource: false });
    }
  }
  const all = [...own.values()];
  for (const extra of extras) if (!own.has(extra.name)) all.push(extra);
  return all;
}

const arbCase = arbAppGenome.chain((genome) =>
  fc.record({
    genome: fc.constant(genome),
    extras: fc.array(arbCollectionSchema, { maxLength: 3 }),
    version: fc.integer({ min: 1, max: 50 }),
    proposal: arbProposal(genome),
  }),
);

describe("applyMutation (Property 1)", () => {
  it("returns a discard with a reason or a valid, bindable, stamped Candidate that keeps the Incumbent's fixed fields", () => {
    // **Validates: Requirements 6.9**
    fc.assert(
      fc.property(arbCase, ({ genome, extras, version, proposal }) => {
        const schema = schemaFor(genome, extras);
        const now = new Date("2026-11-24T09:12:00Z");
        const result = applyMutation(genome, proposal, { schema, version, now });

        if (result.kind === "discarded") {
          expect(result.reason.length).toBeGreaterThan(0);
          return;
        }
        const c = result.candidate;
        expect(parseAppGenome(c).ok).toBe(true);
        const preserved = new Set(genome.blocks.filter((b) => b.type === "custom").map((b) => b.id));
        expect(isBindableGenome(c, schema, undefined, preserved)).toBe(true);
        expect(new Set(c.blocks.map((b) => b.id)).size).toBe(c.blocks.length);

        expect(c.gen).toBe(genome.gen + 1);
        expect(c.parents).toEqual([genome.id]);
        expect(c.id).toBe(`${genome.species}-v${version}`);
        expect(c.species).toBe(genome.species);
        expect(c.purpose).toBe(genome.purpose);
        expect(c.request).toBe(genome.request);
        expect(c.environments).toEqual(genome.environments);
        expect(c.end).toEqual(genome.end);
        expect(c.locked).toEqual(genome.locked);
      }),
      { numRuns: 300 },
    );
  });
});

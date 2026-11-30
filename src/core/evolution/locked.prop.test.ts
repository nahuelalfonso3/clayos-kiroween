import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { AppGenome } from "../genome/schema";
import type { CollectionSchema } from "../store";
import { arbCollectionSchema } from "../store/testing/arbitraries";
import { applyMutation } from "./mutation-apply";
import { deepEqual, valueAt } from "./paths";
import { arbLockedGenome, arbProposal } from "./testing/arbitraries";

/** The genome's own collections plus random extras. */
function schemaFor(genome: AppGenome, extras: CollectionSchema[]): CollectionSchema[] {
  const names = new Set<string>();
  for (const b of genome.blocks) {
    if (b.reads !== undefined) names.add(b.reads);
    if (b.writes !== undefined) names.add(b.writes);
  }
  const own = [...names].map((name) => ({ name, fields: ["amount", "title", "entry", "done"], systemSource: false }));
  return [...own, ...extras.filter((e) => !names.has(e.name))];
}

/** Block id named by a `blocks.<id>…` path. */
function blockIdOf(path: string): string | undefined {
  const s = path.split(".");
  return s[0] === "blocks" && s.length >= 2 ? s[1] : undefined;
}

const NOW = new Date("2026-11-24T09:12:00Z");

describe("Property 2: No accepted mutation changes a locked path", () => {
  // **Validates: Requirements 6.10**
  it("keeps every locked value and the relative order of the locked blocks", () => {
    let accepted = 0;
    fc.assert(
      fc.property(
        arbLockedGenome.chain((genome) =>
          fc.tuple(
            fc.constant(genome),
            fc.array(arbCollectionSchema, { maxLength: 3 }),
            arbProposal(genome),
            fc.integer({ min: 2, max: 50 }),
          ),
        ),
        ([incumbent, extras, proposal, version]) => {
          const result = applyMutation(incumbent, proposal, {
            schema: schemaFor(incumbent, extras),
            version,
            now: NOW,
          });
          if (result.kind !== "candidate") return;
          accepted += 1;
          const candidate = result.candidate;

          // Locked content, including absent on both sides.
          for (const path of incumbent.locked) {
            expect(deepEqual(valueAt(incumbent, path), valueAt(candidate, path))).toBe(true);
          }

          // Relative order of the blocks named by locked paths (computed here, not via lockedOrderChanged).
          const named = new Set(incumbent.locked.map(blockIdOf).filter((id): id is string => id !== undefined));
          const before = incumbent.blocks.map((b) => b.id).filter((id) => named.has(id));
          const after = candidate.blocks.map((b) => b.id).filter((id) => named.has(id));
          const afterSet = new Set(after);
          expect(before.filter((id) => afterSet.has(id))).toEqual(after);
        },
      ),
      { numRuns: 300 },
    );
    expect(accepted).toBeGreaterThan(0);
  });
});

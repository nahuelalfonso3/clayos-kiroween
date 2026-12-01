import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { acceptVisual } from "./acceptance";
import { checkAa } from "./contrast";
import { applyGeneChanges } from "./gene-changes";
import { GENE_PATHS, geneValue, isLockedGene } from "./genes";
import type { VisualGenome } from "./schema";
import { stampVisual } from "./stamping";
import {
  arbCandidateChanges,
  arbLockedList,
  arbVisualGenomeAaMixed,
} from "./testing/arbitraries";

const NUM_RUNS = 100;

/**
 * `arbVisualGenomeAaMixed` draws free-form density and motion strings, so its genes
 * are usually outside the bounds and the gate would reject every candidate at the
 * bounds check before it reaches contrast. The current genome here keeps the mixed
 * colors and locks but gets in-bounds genes, so candidates can be accepted.
 */
function withInBoundsGenes(genome: VisualGenome): VisualGenome {
  return {
    ...genome,
    type: { display: "Instrument Serif", ui: "Geist", mono: "Geist Mono", scale: 1 },
    shape: { radius: 18, density: "comfortable" },
    motion: { style: "organic", durationMs: 240 },
  };
}

/** A current genome and a batch of changes drawn for that exact genome. */
const arbCurrentAndChanges = arbVisualGenomeAaMixed.map(withInBoundsGenes).chain((current) =>
  arbCandidateChanges(current).map((changes) => ({ current, changes })),
);

/** Like the above, with the `locked` list drawn by `arbLockedList`. */
const arbLockedCurrentAndChanges = arbVisualGenomeAaMixed
  .map(withInBoundsGenes)
  .chain((base) =>
    arbLockedList(base).chain((locked) => {
      const current: VisualGenome = { ...base, locked };
      return arbCandidateChanges(current).map((changes) => ({ current, changes }));
    }),
  );

describe("acceptVisual properties", () => {
  // Feature: clayos-visual-dna, Property 1: Every accepted Visual_Candidate passes AA for every Required_Text_Pair
  it("Property 1: every accepted Visual_Candidate passes AA for every Required_Text_Pair", () => {
    // **Validates: Requirements 6.6**
    let acceptedCount = 0;
    fc.assert(
      fc.property(arbCurrentAndChanges, ({ current, changes }) => {
        const result = acceptVisual(current, applyGeneChanges(current, changes));
        if (result.kind !== "accepted") return;
        acceptedCount += 1;
        expect(checkAa(result.genome).pass).toBe(true);
        const stamped = stampVisual(current, result.genome, {
          reason: "property test",
          takenIds: new Set([current.id]),
        });
        expect(checkAa(stamped).pass).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
    expect(acceptedCount).toBeGreaterThan(0);
  });

  // Feature: clayos-visual-dna, Property 2: No accepted Visual_Candidate changes a Locked_Gene
  it("Property 2: no accepted Visual_Candidate changes a Locked_Gene", () => {
    // **Validates: Requirements 6.7**
    let acceptedCount = 0;
    let lockedTouchedRejected = 0;
    fc.assert(
      fc.property(arbLockedCurrentAndChanges, ({ current, changes }) => {
        const result = acceptVisual(current, applyGeneChanges(current, changes));
        const touchesLocked = changes.some((change) => isLockedGene(change.path, current.locked));
        if (result.kind !== "accepted") {
          if (touchesLocked) lockedTouchedRejected += 1;
          return;
        }
        acceptedCount += 1;
        for (const path of GENE_PATHS) {
          if (!isLockedGene(path, current.locked)) continue;
          expect(geneValue(result.genome, path)).toEqual(geneValue(current, path));
        }
        expect(result.genome.locked).toEqual(current.locked);
      }),
      { numRuns: NUM_RUNS },
    );
    expect(acceptedCount).toBeGreaterThan(0);
    expect(lockedTouchedRejected).toBeGreaterThan(0);
  });
});

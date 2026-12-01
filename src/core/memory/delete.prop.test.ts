import fc from "fast-check";
import { describe, it } from "vitest";
import { planDeletion } from "./delete";
import { listFacts } from "./facts";
import { applyPlan, holdsRef } from "./plan";
import { arbProfileRecords, MEMORY_OPTIONS } from "./testing/arbitraries";
import type { DerivedItem, RecordRef } from "./types";

const refKey = (ref: RecordRef): string => `${ref.collection}\u0000${ref.id}\u0000${ref.part ?? ""}`;

/** The stored Derived_Items of a fact; computed items (featured place, future wears) hold nothing. */
const storedRefs = (items: readonly DerivedItem[]): RecordRef[] =>
  items.flatMap((item): RecordRef[] => {
    switch (item.kind) {
      case "look-proposal":
      case "generation":
      case "selection-numbers":
      case "cause-numbers":
        return [item.ref];
      case "trial-counts":
        return item.refs;
      default:
        return [];
    }
  });

describe("complete deletion", () => {
  // Feature: clayos-adapt, Property 2: Deleting a Learned_Fact removes it and everything derived from it
  it("removes the fact, every fact sharing its Evidence, and every stored ref it held", () => {
    fc.assert(
      fc.property(arbProfileRecords, fc.nat(), (records, pick) => {
        const facts = listFacts(records, MEMORY_OPTIONS);
        if (facts.length === 0) return true;
        const fact = facts[pick % facts.length]!;

        const after = applyPlan(records, planDeletion(records, fact.id, MEMORY_OPTIONS));
        const remaining = listFacts(after, MEMORY_OPTIONS);

        const evidenceKeys = new Set(fact.evidence.map(refKey));
        if (remaining.some((r) => r.id === fact.id)) return false;
        if (remaining.some((r) => r.evidence.some((ref) => evidenceKeys.has(refKey(ref))))) return false;

        const held = [...fact.evidence, ...storedRefs(fact.derived)];
        return held.every((ref) => !holdsRef(after, ref, MEMORY_OPTIONS));
      }),
      { numRuns: 200 },
    );
  });
});

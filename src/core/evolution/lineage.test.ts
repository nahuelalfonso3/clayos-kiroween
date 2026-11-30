import { describe, expect, it } from "vitest";
import { isAcyclic, lineageGraph, nextSpecimenNumber, nextVersion, parentsOf } from "./lineage";

const sp = (id: string, parents: string[]) => ({ id, genome: { parents } }) as never;

describe("lineageGraph", () => {
  const graph = lineageGraph([sp("a-v1", []), sp("a-v2", ["a-v1"]), sp("b-v1", []), sp("h-v1", ["a-v2", "b-v1"])]);

  it("keeps nodes with 0, 1 and 2 parents", () => {
    expect(parentsOf(graph, "a-v1")).toEqual([]);
    expect(parentsOf(graph, "a-v2")).toEqual(["a-v1"]);
    expect(parentsOf(graph, "h-v1")).toEqual(["a-v2", "b-v1"]);
    expect(parentsOf(graph, "unknown")).toEqual([]);
  });

  it("has one edge per parent link", () => {
    expect(graph.edges).toEqual([
      { from: "a-v1", to: "a-v2" },
      { from: "a-v2", to: "h-v1" },
      { from: "b-v1", to: "h-v1" },
    ]);
  });

  it("drops a duplicated parent", () => {
    expect(parentsOf(lineageGraph([sp("x", ["p", "p"])]), "x")).toEqual(["p"]);
  });

  it("is acyclic, and detects a cycle", () => {
    expect(isAcyclic(graph)).toBe(true);
    expect(isAcyclic(lineageGraph([sp("a", ["b"]), sp("b", ["a"])]))).toBe(false);
  });
});

describe("nextVersion", () => {
  const list = [
    { species: "s", version: 1 },
    { species: "s", version: 2 },
    { species: "s", version: 3 },
    { species: "t", version: 9 },
  ];
  it("is one more than the highest version of the species", () => {
    expect(nextVersion(list, "s")).toBe(4);
    expect(nextVersion(list, "new")).toBe(1);
  });
  it("gives a distinct id after a lost Trial or a revert (gen differs from version)", () => {
    // v3 lost, v1 revived: the next child of v1 has gen 2 but must be v4, not v2.
    const ids = new Set(list.filter((x) => x.species === "s").map((x) => `s-v${x.version}`));
    expect(ids.has(`s-v${nextVersion(list, "s")}`)).toBe(false);
  });
});

describe("nextSpecimenNumber", () => {
  it("uses the counter and stays above numbers in use", () => {
    expect(nextSpecimenNumber(5, [{ number: 2 }])).toBe(5);
    expect(nextSpecimenNumber(3, [{ number: 7 }])).toBe(8);
  });
});

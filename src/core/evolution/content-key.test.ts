import { describe, expect, it } from "vitest";
import { DEMO_GENOMES } from "../../demo/genomes";
import { genomeContentKey } from "./content-key";

const spending = DEMO_GENOMES.find((g) => g.species === "spending")!;

describe("genomeContentKey", () => {
  it("matches the gck-<16 hex> format", () => {
    expect(genomeContentKey(spending)).toMatch(/^gck-[0-9a-f]{16}$/);
  });

  it("ignores id, born, request and key order", () => {
    const other = {
      ...spending,
      id: "spending-v9",
      born: "2027-01-01T00:00:00Z",
      request: "Something else",
      blocks: spending.blocks.map((b) => Object.fromEntries(Object.entries(b).reverse())) as typeof spending.blocks,
    };
    expect(genomeContentKey(other)).toBe(genomeContentKey(spending));
  });

  it("changes when a prop changes", () => {
    const changed = {
      ...spending,
      blocks: spending.blocks.map((b) =>
        b.id === "week" ? { ...b, props: { ...b.props, days: 14 } } : b,
      ),
    };
    expect(genomeContentKey(changed)).not.toBe(genomeContentKey(spending));
  });
});

import { describe, expect, it } from "vitest";
import { DEMO_GENOMES } from "../../demo/genomes";
import { lockablePaths, touches, valueAt } from "./paths";

const spending = DEMO_GENOMES.find((g) => g.species === "spending")!;

describe("valueAt", () => {
  it("resolves a path through a block id", () => {
    expect(valueAt(spending, "blocks.log.props.fields")).toEqual([
      { name: "entry", kind: "free-text", placeholder: "Coffee 180" },
    ]);
  });

  it("returns undefined for a missing segment", () => {
    expect(valueAt(spending, "blocks.nope.props.fields")).toBeUndefined();
    expect(valueAt(spending, "blocks.log.props.missing")).toBeUndefined();
  });
});

describe("touches", () => {
  it("is true for a changed nested value", () => {
    const changed = {
      ...spending,
      blocks: spending.blocks.map((b) =>
        b.id === "week" ? { ...b, props: { ...b.props, days: 14 } } : b,
      ),
    };
    expect(touches(spending, changed, "blocks.week.props.days")).toBe(true);
    expect(touches(spending, changed, "blocks.log.props.fields")).toBe(false);
  });

  it("is true for a value present on one side only", () => {
    const without = { ...spending, blocks: spending.blocks.filter((b) => b.id !== "list") };
    expect(touches(spending, without, "blocks.list")).toBe(true);
    expect(touches(without, spending, "blocks.list")).toBe(true);
  });
});

describe("lockablePaths", () => {
  it("lists every block and every props key", () => {
    const expected = spending.blocks.flatMap((b) => [
      `blocks.${b.id}`,
      ...Object.keys(b.props).map((k) => `blocks.${b.id}.props.${k}`),
    ]);
    expect(lockablePaths(spending)).toEqual(expected);
    expect(lockablePaths(spending)).toContain("blocks.log.props.fields");
    expect(lockablePaths(spending)).toContain("blocks.week.props.days");
  });
});

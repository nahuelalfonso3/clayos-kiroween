import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { genomeAccent } from "./accent";
import { parseAppGenome } from "./validate";
const base = {
  format: 1,
  id: "demo-v1",
  species: "demo",
  gen: 1,
  parents: [],
  born: "2026-12-03T10:00:00.000Z",
  request: "demo",
  purpose: "demo",
  environments: ["any"],
  locked: [],
  hypothesis: null,
};
const withBlock = (type: string, props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  ...base,
  ...extra,
  blocks: [{ id: "b", type, props, reads: "items" }],
});
describe("look props in the genome schema (22.1)", () => {
  it.each([
    ["chart", { title: "Pages", kind: "progress", goal: 20 }],
    ["chart", { kind: "line" }],
    ["list", { style: "timeline", title: "Log" }],
    ["list", { style: "compact" }],
    ["cards", { layout: "grid", accentField: "cuisine" }],
    ["text", { style: "stat", title: "Total" }],
    ["form", { submitLabel: "Log pages" }],
    ["timer", { title: "Round" }],
  ])("accepts %s %j", (type, props) => {
    expect(parseAppGenome(withBlock(type, props)).ok).toBe(true);
  });
  it.each([
    ["chart", { kind: "pie" }, "blocks.0.props.kind"],
    ["chart", { goal: -3 }, "blocks.0.props.goal"],
    ["chart", { goal: "20" }, "blocks.0.props.goal"],
    ["list", { style: "fancy" }, "blocks.0.props.style"],
    ["cards", { layout: "masonry" }, "blocks.0.props.layout"],
    ["text", { style: "huge" }, "blocks.0.props.style"],
    ["form", { submitLabel: "" }, "blocks.0.props.submitLabel"],
    ["list", { title: 5 }, "blocks.0.props.title"],
  ])("rejects %s %j at %s", (type, props, path) => {
    const result = parseAppGenome(withBlock(type, props));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.map((e) => e.path)).toContain(path);
  });
  it("accepts a palette token accent and rejects a raw color or unknown token", () => {
    for (const accent of ["accent", "life", "muted"]) {
      expect(parseAppGenome(withBlock("list", {}, { accent })).ok).toBe(true);
    }
    expect(parseAppGenome(withBlock("list", {}, { accent: "#ff0000" })).ok).toBe(false);
    expect(parseAppGenome(withBlock("list", {}, { accent: "ink" })).ok).toBe(false);
  });
  it("genomeAccent reads a token and ignores anything else", () => {
    expect(genomeAccent({ accent: "life" })).toBe("life");
    expect(genomeAccent({ accent: "#fff" })).toBeUndefined();
    expect(genomeAccent(null)).toBeUndefined();
  });
  it("every demo and cached genome still validates", () => {
    const genomes: unknown[] = [];
    for (const f of readdirSync("src/demo/genomes").filter((n) => n.endsWith(".json"))) {
      genomes.push(JSON.parse(readFileSync(`src/demo/genomes/${f}`, "utf8")));
    }
    for (const f of readdirSync("src/demo/cache/birth").filter((n) => n.endsWith(".json"))) {
      const entry = JSON.parse(readFileSync(`src/demo/cache/birth/${f}`, "utf8")) as { answer?: { genome?: unknown } };
      if (entry.answer?.genome !== undefined) genomes.push(entry.answer.genome);
    }
    expect(genomes.length).toBeGreaterThan(3);
    for (const genome of genomes) expect(parseAppGenome(genome).ok).toBe(true);
  });
});

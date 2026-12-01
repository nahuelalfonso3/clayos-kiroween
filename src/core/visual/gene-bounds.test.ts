import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkBounds } from "./gene-bounds";
import { VisualGenomeSchema, type VisualGenome } from "./schema";

const SHIPPED_GENOMES = ["arcilla-viva.json", "dusk.json", "library.json"] as const;

function readShipped(file: string): VisualGenome {
  const path = fileURLToPath(new URL(`../../../genomes/visual/${file}`, import.meta.url));
  return VisualGenomeSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

function edited(mutate: (g: VisualGenome) => void): VisualGenome {
  const genome = readShipped("arcilla-viva.json");
  mutate(genome);
  return genome;
}

describe("checkBounds (Requirements 5.7, 5.8)", () => {
  it.each(SHIPPED_GENOMES)("passes the shipped generation %s", (file) => {
    expect(checkBounds(readShipped(file))).toEqual([]);
  });

  it("flags a radius of 999", () => {
    expect(checkBounds(edited((g) => void (g.shape.radius = 999)))).toEqual(["shape.radius"]);
  });

  it("flags a non-integer radius of 3.5", () => {
    expect(checkBounds(edited((g) => void (g.shape.radius = 3.5)))).toEqual(["shape.radius"]);
  });

  it("flags a scale of 1.6", () => {
    expect(checkBounds(edited((g) => void (g.type.scale = 1.6)))).toEqual(["type.scale"]);
  });

  it("flags a duration of 601", () => {
    expect(checkBounds(edited((g) => void (g.motion.durationMs = 601)))).toEqual(["motion.durationMs"]);
  });

  it("flags an off-catalog font", () => {
    expect(checkBounds(edited((g) => void (g.type.ui = "Comic Sans MS")))).toEqual(["type.ui"]);
  });
});

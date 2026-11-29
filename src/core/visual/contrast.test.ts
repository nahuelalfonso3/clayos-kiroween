import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { InvalidColorError, REQUIRED_TEXT_PAIRS, checkAa, contrastRatio, type Colors } from "./contrast";
import { VisualGenomeSchema, type VisualGenome } from "./schema";

// Unit tests for the contrast function and the AA check (Requirements 7.1, 8.1).
// Nothing is mocked: the shipped genomes are read from disk and every case goes
// through the real `contrastRatio` and `checkAa`.

const SHIPPED_GENOMES = ["arcilla-viva.json", "dusk.json", "library.json"] as const;

/** Reads and validates one file of `genomes/visual/`. */
function readShippedGenome(file: string): VisualGenome {
  const path = fileURLToPath(new URL(`../../../genomes/visual/${file}`, import.meta.url));
  return VisualGenomeSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

/** Arcilla viva with some of its colors replaced. */
function withColors(overrides: Partial<Colors>): VisualGenome {
  const base = readShippedGenome("arcilla-viva.json");
  return { ...base, colors: { ...base.colors, ...overrides } };
}

describe("contrastRatio (Requirement 7.1)", () => {
  it("is 21 for black on white and for white on black", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBe(21);
    expect(contrastRatio("#FFFFFF", "#000000")).toBe(21);
  });

  it("is 1 for two equal colors", () => {
    expect(contrastRatio("#A85A33", "#A85A33")).toBe(1);
    expect(contrastRatio("#000000", "#000000")).toBe(1);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBe(1);
  });

  it("matches the known WCAG reference ratios for mid greys on white", () => {
    // #767676 is the lightest grey that passes AA on white; #777777 just misses.
    expect(contrastRatio("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });

  it("reads hex digits in either case", () => {
    expect(contrastRatio("#a85a33", "#fbf8f3")).toBe(contrastRatio("#A85A33", "#FBF8F3"));
  });

  it.each(["#FFF", "FFFFFF", "#GGGGGG", "#FFFFFFFF", "red", ""])("throws InvalidColorError for %j", (bad) => {
    expect(() => contrastRatio(bad, "#FFFFFF")).toThrow(InvalidColorError);
    expect(() => contrastRatio("#FFFFFF", bad)).toThrow(InvalidColorError);
  });

  it("keeps the rejected input on the error", () => {
    try {
      contrastRatio("#FFFFFF", "#12345");
      expect.unreachable("contrastRatio should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidColorError);
      expect((error as InvalidColorError).value).toBe("#12345");
    }
  });
});

describe("REQUIRED_TEXT_PAIRS (Requirement 8.1)", () => {
  it("is the four pairs, in the order checkAa reports them", () => {
    expect(REQUIRED_TEXT_PAIRS).toEqual([
      ["ink", "ground"],
      ["ink", "surface"],
      ["muted", "surface"],
      ["onAccent", "accent"],
    ]);
  });

  it("equals the pairs genome-format.md lists", () => {
    const doc = readFileSync(
      fileURLToPath(new URL("../../../.kiro/steering/genome-format.md", import.meta.url)),
      "utf8",
    );
    const rule = /^- Text pairs must pass WCAG AA:.*$/m.exec(doc)?.[0] ?? "";
    const documented = [...rule.matchAll(/`(\w+)`\/`(\w+)`/g)].map((match) => [match[1] ?? "", match[2] ?? ""]);

    expect(rule).toContain("4.5");
    expect(documented).toEqual(REQUIRED_TEXT_PAIRS);
  });
});

describe("checkAa (Requirements 8.1)", () => {
  it.each(SHIPPED_GENOMES)("passes for %s", (file) => {
    expect(checkAa(readShippedGenome(file))).toEqual({ pass: true });
  });

  it("names the one failing pair and its ratio", () => {
    // Muted text with the surface color as its own color is invisible: ratio 1.
    const result = checkAa(withColors({ muted: "#FBF8F3" }));

    expect(result).toEqual({ pass: false, failing: [{ pair: ["muted", "surface"], ratio: 1 }] });
  });

  it("names every failing pair, in REQUIRED_TEXT_PAIRS order", () => {
    // Ink as light as the ground and the surface breaks both ink pairs.
    const result = checkAa(withColors({ ink: "#F4EFE6" }));

    expect(result.pass).toBe(false);
    if (result.pass) return;
    expect(result.failing.map((entry) => entry.pair)).toEqual([
      ["ink", "ground"],
      ["ink", "surface"],
    ]);
    expect(result.failing[0]?.ratio).toBe(1);
    expect(result.failing.every((entry) => entry.ratio < 4.5)).toBe(true);
  });

  it("passes at 4.54 and fails at 4.48, so the limit is 4.5", () => {
    expect(checkAa(withColors({ onAccent: "#FFFFFF", accent: "#767676" }))).toEqual({ pass: true });

    const result = checkAa(withColors({ onAccent: "#FFFFFF", accent: "#777777" }));
    expect(result.pass).toBe(false);
    if (result.pass) return;
    expect(result.failing).toHaveLength(1);
    expect(result.failing[0]?.pair).toEqual(["onAccent", "accent"]);
    expect(result.failing[0]?.ratio).toBeCloseTo(4.48, 2);
  });

  it("ignores colors outside the four required pairs", () => {
    // `border` against `ground` is nearly invisible, but it is not a text pair.
    expect(checkAa(withColors({ border: "#F4EFE6", life: "#F4EFE6", fossil: "#F4EFE6" }))).toEqual({ pass: true });
  });
});

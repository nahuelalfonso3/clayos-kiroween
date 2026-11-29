import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { InvalidColorError } from "./contrast";
import { cssVariablesToRootRule, toCssVariables } from "./css-variables";
import { VisualGenomeSchema, type VisualGenome } from "./schema";

// Unit tests for the CSS variable generator (Requirement 9.1). Nothing is
// mocked: Arcilla viva is read from disk and every case goes through the real
// `toCssVariables` and `cssVariablesToRootRule`.

/** Reads and validates `genomes/visual/arcilla-viva.json`. A fresh object on every call. */
function readArcillaViva(): VisualGenome {
  const path = fileURLToPath(new URL("../../../genomes/visual/arcilla-viva.json", import.meta.url));
  return VisualGenomeSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

/** The 20 properties for Arcilla viva, in the generator's fixed order. */
const ARCILLA_VIVA_ENTRIES: [string, string][] = [
  ["--clay-color-ground", "#F4EFE6"],
  ["--clay-color-surface", "#FBF8F3"],
  ["--clay-color-ink", "#1C1A17"],
  ["--clay-color-muted", "#6B655C"],
  ["--clay-color-accent", "#A85A33"],
  ["--clay-color-on-accent", "#FFFFFF"],
  ["--clay-color-border", "#E3DBCD"],
  ["--clay-color-life", "#56624A"],
  ["--clay-color-life-soft", "#E9EDE2"],
  ["--clay-color-fossil", "#A39E93"],
  ["--clay-color-field", "#FFFFFF"],
  ["--clay-color-accent-soft", "#F1E1D3"],
  ["--clay-type-display", '"Instrument Serif"'],
  ["--clay-type-ui", '"Geist"'],
  ["--clay-type-mono", '"Geist Mono"'],
  ["--clay-type-scale", "1"],
  ["--clay-shape-radius", "18px"],
  ["--clay-shape-density", '"comfortable"'],
  ["--clay-motion-style", '"organic"'],
  ["--clay-motion-duration-ms", "240ms"],
];

describe("toCssVariables (Requirement 9.1)", () => {
  it("produces exactly the 20 properties for Arcilla viva, in a fixed order", () => {
    const variables = toCssVariables(readArcillaViva());

    expect(Object.entries(variables)).toEqual(ARCILLA_VIVA_ENTRIES);
  });

  it("writes colors as hex, radius in px, duration in ms and the scale without a unit", () => {
    const variables = toCssVariables(readArcillaViva());

    expect(variables["--clay-color-ground"]).toBe("#F4EFE6");
    expect(variables["--clay-shape-radius"]).toBe("18px");
    expect(variables["--clay-motion-duration-ms"]).toBe("240ms");
    expect(variables["--clay-type-scale"]).toBe("1");
  });

  it("writes font families as quoted CSS strings", () => {
    const variables = toCssVariables(readArcillaViva());

    expect(variables["--clay-type-display"]).toBe('"Instrument Serif"');
    expect(variables["--clay-type-mono"]).toBe('"Geist Mono"');
  });

  it("emits no variable that sets a cursor and none for metadata", () => {
    const names = Object.keys(toCssVariables(readArcillaViva()));

    expect(names.filter((name) => /cursor|reason|locked|parents|-id$|-gen$/.test(name))).toEqual([]);
  });

  it("writes hostile font text as an escaped CSS string that cannot end its declaration", () => {
    const genome = readArcillaViva();
    genome.type.display = 'Evil"; } </style>';

    expect(toCssVariables(genome)["--clay-type-display"]).toBe('"Evil\\"\\3B  \\7D  \\3C /style>"');
  });

  it("throws InvalidColorError for a color that is not #RRGGBB", () => {
    const genome = readArcillaViva();
    genome.colors.ground = "red; cursor: pointer";

    expect(() => toCssVariables(genome)).toThrow(InvalidColorError);
  });
});

describe("cssVariablesToRootRule", () => {
  it("writes a :root rule with one declaration per line", () => {
    const rule = cssVariablesToRootRule(toCssVariables(readArcillaViva()));
    const lines = rule.split("\n");

    expect(lines[0]).toBe(":root {");
    expect(lines.at(-1)).toBe("}");
    expect(lines.slice(1, -1)).toEqual(ARCILLA_VIVA_ENTRIES.map(([name, value]) => `  ${name}: ${value};`));
  });

  it("refuses a value that holds a raw ; or a name that is not a --clay variable", () => {
    expect(() => cssVariablesToRootRule({ "--clay-color-ink": "#000000; color: red" })).toThrow();
    expect(() => cssVariablesToRootRule({ "--other": "#000000" })).toThrow();
  });
});

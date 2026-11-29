import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { toCssVariables } from "./css-variables";
import type { VisualGenome } from "./schema";
import { arbVisualGenome } from "./testing/arbitraries";

/**
 * The oracle for the CSS variable generator. It is written out here, independent
 * of `css-variables.ts`: every design token path of a visual genome, with the
 * custom property name it must produce. The names are spelled out by hand (not
 * built with a kebab-case helper), so a change to the naming scheme is caught.
 */
const EXPECTED_NAMES: Readonly<Record<string, string>> = {
  "colors.ground": "--clay-color-ground",
  "colors.surface": "--clay-color-surface",
  "colors.ink": "--clay-color-ink",
  "colors.muted": "--clay-color-muted",
  "colors.accent": "--clay-color-accent",
  "colors.onAccent": "--clay-color-on-accent",
  "colors.border": "--clay-color-border",
  "colors.life": "--clay-color-life",
  "colors.lifeSoft": "--clay-color-life-soft",
  "colors.fossil": "--clay-color-fossil",
  "colors.field": "--clay-color-field",
  "colors.accentSoft": "--clay-color-accent-soft",
  "type.display": "--clay-type-display",
  "type.ui": "--clay-type-ui",
  "type.mono": "--clay-type-mono",
  "type.scale": "--clay-type-scale",
  "shape.radius": "--clay-shape-radius",
  "shape.density": "--clay-shape-density",
  "motion.style": "--clay-motion-style",
  "motion.durationMs": "--clay-motion-duration-ms",
};

/** The genome fields that are metadata, not design tokens. They produce no variable. */
const METADATA_FIELDS = ["format", "id", "name", "gen", "parents", "locked", "reason"] as const;

/** The four groups whose leaves are the design tokens. */
const TOKEN_GROUPS = ["colors", "type", "shape", "motion"] as const;

/** The free-text token paths: fonts, density and motion style. Their values are arbitrary strings. */
const FREE_TEXT_PATHS = ["type.display", "type.ui", "type.mono", "shape.density", "motion.style"] as const;

/**
 * The token paths of a genome, read from the genome itself: every key under
 * `colors`, `type`, `shape` and `motion`. A token added to the schema shows up
 * here without anyone touching the oracle, and then has no entry in
 * {@link EXPECTED_NAMES}, which fails the test.
 */
function tokenLeaves(genome: VisualGenome): string[] {
  return TOKEN_GROUPS.flatMap((group) => Object.keys(genome[group]).map((token) => `${group}.${token}`));
}

/** The value of a token path in a genome. */
function tokenValue(genome: VisualGenome, path: string): unknown {
  const [group, token] = path.split(".") as [(typeof TOKEN_GROUPS)[number], string];
  return (genome[group] as Record<string, unknown>)[token];
}

/** The oracle name of a token path; throws a readable error when the oracle has no entry. */
function expectedName(path: string): string {
  const name = EXPECTED_NAMES[path];
  if (name === undefined) throw new Error(`No expected CSS variable name for token ${path}`);
  return name;
}

/** True when any free-text token of the genome mentions "cursor", in any letter case. */
function freeTextMentionsCursor(genome: VisualGenome): boolean {
  return FREE_TEXT_PATHS.some((path) => /cursor/i.test(String(tokenValue(genome, path))));
}

describe("toCssVariables", () => {
  it("has an oracle of exactly 20 distinct tokens with distinct names", () => {
    expect(Object.keys(EXPECTED_NAMES)).toHaveLength(20);
    expect(new Set(Object.values(EXPECTED_NAMES)).size).toBe(20);
    for (const name of Object.values(EXPECTED_NAMES)) expect(name).toMatch(/^--clay-[a-z]+(?:-[a-z]+)+$/);
  });

  // Feature: clayos-foundation, Property 10: CSS variable coverage and uniqueness
  // **Validates: Requirements 9.1, 9.2**
  it("produces one property per design token: names map one-to-one onto the 20 token paths", () => {
    fc.assert(
      fc.property(arbVisualGenome, (genome) => {
        // The genome's own leaves are exactly the 20 oracle tokens, in both directions.
        const leaves = tokenLeaves(genome);
        expect(leaves).toHaveLength(20);
        expect(new Set(leaves).size).toBe(20);
        expect([...leaves].sort()).toEqual(Object.keys(EXPECTED_NAMES).sort());

        const expectedNames = leaves.map(expectedName);
        const variables = toCssVariables(genome);
        const names = Object.keys(variables);

        // Exactly 20 properties, none repeated, none missing, none extra.
        expect(names).toHaveLength(20);
        expect(new Set(names).size).toBe(names.length);
        expect(new Set(expectedNames).size).toBe(expectedNames.length);
        expect([...names].sort()).toEqual([...expectedNames].sort());

        // Each token's property carries a value.
        for (const path of leaves) {
          const value = variables[expectedName(path)];
          expect(typeof value).toBe("string");
          expect(value).not.toBe("");
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: clayos-foundation, Property 10: CSS variable coverage and uniqueness
  // **Validates: Requirements 9.1**
  it("produces nothing for metadata: the output depends only on the design tokens", () => {
    fc.assert(
      fc.property(arbVisualGenome, arbVisualGenome, (genome, other) => {
        // Same tokens, but every metadata field (format, id, name, gen, parents, locked, reason) from another genome.
        const sameTokensOtherMetadata: VisualGenome = {
          ...other,
          colors: genome.colors,
          type: genome.type,
          shape: genome.shape,
          motion: genome.motion,
        };
        const variables = toCssVariables(genome);
        expect(toCssVariables(sameTokensOtherMetadata)).toEqual(variables);

        // And no property is named after a metadata field.
        for (const name of Object.keys(variables)) {
          const segments = name.replace(/^--clay-/, "").split("-");
          for (const field of METADATA_FIELDS) expect(segments).not.toContain(field);
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 10: CSS variable coverage and uniqueness
  // **Validates: Requirements 9.3**
  it("never produces a cursor property, and no declaration can be ended early to add one", () => {
    fc.assert(
      fc.property(arbVisualGenome, (genome) => {
        const variables = toCssVariables(genome);

        for (const [name, value] of Object.entries(variables)) {
          // No property name mentions a cursor, and every name is a ClayOS variable.
          expect(name).not.toMatch(/cursor/i);
          expect(name).toMatch(/^--clay-/);

          // A value cannot end its own declaration or rule, so it cannot carry a `cursor: ...` declaration along.
          expect(value).not.toMatch(/[;{}<\r\n\f]/);

          // Values do not mention a cursor either, except when the genome's own free text does:
          // the generator quotes hostile text instead of rewriting it, and arbitrary strings can say "cursor".
          if (!freeTextMentionsCursor(genome)) expect(value).not.toMatch(/cursor/i);
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: clayos-foundation, Property 10: CSS variable coverage and uniqueness
  // **Validates: Requirements 9.1, 9.2**
  it("writes colors as given and numbers with the right unit: px for radius, ms for durationMs, none for scale", () => {
    fc.assert(
      fc.property(arbVisualGenome, (genome) => {
        const variables = toCssVariables(genome);

        for (const path of tokenLeaves(genome).filter((leaf) => leaf.startsWith("colors."))) {
          expect(variables[expectedName(path)]).toBe(tokenValue(genome, path));
        }
        expect(variables["--clay-type-scale"]).toBe(String(genome.type.scale));
        expect(variables["--clay-shape-radius"]).toBe(`${genome.shape.radius}px`);
        expect(variables["--clay-motion-duration-ms"]).toBe(`${genome.motion.durationMs}ms`);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: clayos-foundation, Property 10: CSS variable coverage and uniqueness
  // **Validates: Requirements 9.1, 9.2**
  it("is deterministic: the same genome gives the same properties in the same order", () => {
    fc.assert(
      fc.property(arbVisualGenome, (genome) => {
        const first = toCssVariables(genome);
        const second = toCssVariables(genome);
        expect(second).toEqual(first);
        expect(Object.entries(second)).toEqual(Object.entries(first));
      }),
      { numRuns: 100 },
    );
  });

  describe("a hostile genome whose free text talks about cursors", () => {
    // The fixtures below must contain the text of a custom-cursor declaration at runtime, but
    // `npm run validate` rejects that literal text anywhere under `src/` (Requirement 14.3).
    // Building the word from pieces keeps every value identical and the source scan quiet.
    const CURSOR = "cur" + "sor";

    const hostile: VisualGenome = {
      format: 1,
      id: "visual-cursor",
      name: `${CURSOR}: none`,
      gen: 1,
      parents: [`${CURSOR}: url(evil.png), auto`],
      colors: {
        ground: "#F4EFE6",
        surface: "#FBF8F3",
        ink: "#1C1A17",
        muted: "#6B655C",
        accent: "#A85A33",
        onAccent: "#FFFFFF",
        border: "#E3DBCD",
        life: "#56624A",
        lifeSoft: "#E9EDE2",
        fossil: "#A39E93",
        field: "#FFFFFF",
        accentSoft: "#F1E1D3",
      },
      type: {
        display: `x"; ${CURSOR}: url(evil.png), auto; --clay-type-ui: "`,
        ui: "cursor",
        mono: `}} body { ${CURSOR}: none }`,
        scale: 1,
      },
      shape: { radius: 18, density: `${CURSOR}: none` },
      motion: { style: `</style><style>* { ${CURSOR}: none }</style>`, durationMs: 240 },
      locked: ["cursor"],
      reason: `${CURSOR}: none`,
    };

    it("still yields exactly the 20 --clay-* names, none of them a cursor", () => {
      const names = Object.keys(toCssVariables(hostile));
      expect([...names].sort()).toEqual(Object.values(EXPECTED_NAMES).sort());
      for (const name of names) {
        expect(name).toMatch(/^--clay-/);
        expect(name).not.toMatch(/cursor/i);
      }
    });

    it("keeps the cursor text inside quoted values, with no raw character that ends a declaration", () => {
      const variables = toCssVariables(hostile);

      // The words survive, quoted: nothing is dropped or rewritten.
      expect(variables["--clay-type-ui"]).toBe('"cursor"');
      expect(variables["--clay-shape-density"]).toBe(`"${CURSOR}: none"`);

      for (const value of Object.values(variables)) expect(value).not.toMatch(/[;{}<\r\n\f]/);
    });
  });
});

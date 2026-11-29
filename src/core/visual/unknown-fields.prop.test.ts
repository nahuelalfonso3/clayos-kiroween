import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arbAppGenome } from "../genome/testing/arbitraries";
import { parseAppGenome, type ValidationResult } from "../genome";
import { parseVisualGenome } from "./schema";
import { arbVisualGenome } from "./testing/arbitraries";

/**
 * Property 4 for both genome formats: a key that format 1 does not define is
 * rejected at any object level, never ignored (Requirements 3.5, 6.2, 6.3).
 *
 * Each draw starts from a valid genome, forces the object level under test to
 * exist, inserts one foreign key there and expects the parse to fail with an
 * error at exactly that key's path. Because the untouched genome is checked to
 * be valid first and the inserted key is the only change, the one error the
 * parse may report is the unknown key.
 */

// ---------------------------------------------------------------------------
// Format 1 keys, per object level
// ---------------------------------------------------------------------------

// Written out from `.kiro/steering/genome-format.md` and not read from the
// schemas, so this test never depends on the code it checks. `cursor` is in none
// of these lists, on purpose: the format has no cursor gene.

const APP_KEYS = {
  top: [
    "format", "id", "species", "gen", "parents", "born", "request", "purpose",
    "environments", "blocks", "end", "locked", "hypothesis",
  ],
  // `piece` belongs to `custom` blocks only. It is kept out of the pool for every
  // block so a kit block never receives it here; Property 5 covers that pair.
  block: ["id", "type", "props", "reads", "writes", "piece"],
  end: ["when", "message"],
} as const;

const VISUAL_KEYS = {
  top: ["format", "id", "name", "gen", "parents", "colors", "type", "shape", "motion", "locked", "reason"],
  colors: [
    "ground", "surface", "ink", "muted", "accent", "onAccent", "border",
    "life", "lifeSoft", "fossil", "field", "accentSoft",
  ],
  type: ["display", "ui", "mono", "scale"],
  shape: ["radius", "density"],
  motion: ["style", "durationMs"],
} as const;

type AppLevel = keyof typeof APP_KEYS;
type VisualLevel = keyof typeof VISUAL_KEYS;

const APP_LEVELS = Object.keys(APP_KEYS) as AppLevel[];
const VISUAL_LEVELS = Object.keys(VISUAL_KEYS) as VisualLevel[];

const ALL_APP_KEYS: readonly string[] = [...new Set(Object.values(APP_KEYS).flat())];
const ALL_VISUAL_KEYS: readonly string[] = [...new Set(Object.values(VISUAL_KEYS).flat())];

// ---------------------------------------------------------------------------
// The inserted key and value
// ---------------------------------------------------------------------------

/** Names that trip a lookup written with `in` or a plain object, and near misses of the cursor key. */
const ODD_KEYS = [
  "", " ", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty",
  "Cursor", "CURSOR", "cursor ", "cursor.none", "cursor-color", "cursorStyle", "extra",
] as const;

/**
 * A key that is not defined at this level. Each draw takes one of:
 *
 * - `cursor`, the key the format deliberately leaves out;
 * - a hand-picked odd name;
 * - a format 1 key that belongs to another level (`id` inside `colors`, `blocks`
 *   inside `end`), or a near miss of one at this level (`FORMAT`, `ground `);
 * - an arbitrary string.
 *
 * Everything is filtered against `known`, the keys format 1 defines at this level.
 * `__proto__` is always excluded: assigning it does not create an ordinary own key.
 */
function arbForeignKey(known: readonly string[], everyLevel: readonly string[]): fc.Arbitrary<string> {
  const isForeign = (key: string): boolean => key !== "__proto__" && !known.includes(key);
  const borrowed = everyLevel.filter(isForeign);
  const nearMisses = known.flatMap((key) => [key.toUpperCase(), `${key} `]).filter(isForeign);

  return fc.oneof(
    { weight: 4, arbitrary: fc.constant("cursor") },
    { weight: 2, arbitrary: fc.constantFrom(...ODD_KEYS.filter(isForeign)) },
    { weight: 2, arbitrary: fc.constantFrom(...borrowed, ...nearMisses) },
    { weight: 4, arbitrary: fc.string().filter(isForeign) },
  );
}

/** What the foreign key is set to: cursor-like values most of the time, any JSON otherwise. */
const arbInsertedValue: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 2, arbitrary: fc.constantFrom("none", "url(x)", "url(cursor.png) 4 4, auto", "pointer") },
  { weight: 1, arbitrary: fc.jsonValue({ maxDepth: 1 }) },
);

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

type Path = readonly (string | number)[];

/** One draw: a valid genome, the same genome with one foreign key added, and where that key went. */
interface Scenario {
  level: string;
  /** The valid genome, untouched. */
  base: unknown;
  /** A copy of `base` with `key` added as an own enumerable property at `path`. */
  mutated: unknown;
  key: string;
  /** The dotted path an unknown-key error must carry: `path` plus `key`. */
  expectedPath: string;
}

/**
 * Adds `key` as an own, enumerable property of the object found at `path` inside
 * `root`. `Object.defineProperty` is used so odd names (`""`, `constructor`)
 * become ordinary own keys.
 */
function insertAt(root: unknown, path: Path, key: string, value: unknown): void {
  let target = root;
  for (const segment of path) {
    target = (target as Record<string | number, unknown>)[segment];
  }
  if (typeof target !== "object" || target === null) {
    throw new Error(`Test setup: there is no object at "${path.join(".")}"`);
  }
  if (Object.hasOwn(target, key)) {
    throw new Error(`Test setup: "${key}" is already defined at "${path.join(".")}"`);
  }
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/** Every scenario for one valid genome, one object level and the foreign key to put there. */
function scenarioAt(
  level: string,
  valid: object,
  path: Path,
  known: readonly string[],
  everyLevel: readonly string[],
): fc.Arbitrary<Scenario> {
  return fc.tuple(arbForeignKey(known, everyLevel), arbInsertedValue).map(([key, value]) => {
    const base = structuredClone(valid);
    const mutated = structuredClone(valid);
    insertAt(mutated, path, key, value);
    return { level, base, mutated, key, expectedPath: [...path, key].join(".") };
  });
}

/** A valid `end` condition, used when the draw needs the `end` level to exist. */
const arbEnd = fc.record({ when: fc.string(), message: fc.string() });

/**
 * App genome scenarios. The level is the top level, a block chosen by index, or
 * `end`. `end` is optional in the format, so for that level it is added when the
 * generated genome lacks one; for the other levels it stays as generated, so
 * genomes with and without `end` are both covered.
 */
const arbAppScenario: fc.Arbitrary<Scenario> = fc
  .tuple(arbAppGenome, fc.constantFrom(...APP_LEVELS), fc.nat(), arbEnd)
  .chain(([genome, level, pick, end]) => {
    const valid = structuredClone(genome);
    if (level === "end" && valid.end === undefined) valid.end = end;

    switch (level) {
      case "top":
        return scenarioAt(level, valid, [], APP_KEYS.top, ALL_APP_KEYS);
      case "block":
        return scenarioAt(level, valid, ["blocks", pick % valid.blocks.length], APP_KEYS.block, ALL_APP_KEYS);
      case "end":
        return scenarioAt(level, valid, ["end"], APP_KEYS.end, ALL_APP_KEYS);
    }
  });

/** Visual genome scenarios: the top level, `colors`, `type`, `shape` or `motion`. */
const arbVisualScenario: fc.Arbitrary<Scenario> = fc
  .tuple(arbVisualGenome, fc.constantFrom(...VISUAL_LEVELS))
  .chain(([genome, level]) =>
    scenarioAt(level, genome, level === "top" ? [] : [level], VISUAL_KEYS[level], ALL_VISUAL_KEYS),
  );

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

/**
 * The untouched genome must be valid, so a failure can only come from the
 * inserted key. The mutated genome must then be rejected, and the only reported
 * field is the inserted key at its own path.
 */
function expectOnlyTheForeignKeyRejected(
  parse: (input: unknown) => ValidationResult<unknown>,
  scenario: Scenario,
): void {
  expect(parse(scenario.base).ok).toBe(true);

  const result = parse(scenario.mutated);

  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.errors.map((error) => error.path)).toEqual([scenario.expectedPath]);
}

describe("keys outside format 1", () => {
  // Feature: clayos-foundation, Property 4: Unknown fields are rejected at any level
  // **Validates: Requirements 3.5**
  it("rejects an app genome with a foreign key at the top level, in a block or in end", () => {
    fc.assert(
      fc.property(arbAppScenario, (scenario) => {
        expectOnlyTheForeignKeyRejected(parseAppGenome, scenario);
      }),
      { numRuns: 300 },
    );
  });

  // Feature: clayos-foundation, Property 4: Unknown fields are rejected at any level
  // **Validates: Requirements 6.2, 6.3**
  it("rejects a visual genome with a foreign key at the top level, in colors, type, shape or motion", () => {
    fc.assert(
      fc.property(arbVisualScenario, (scenario) => {
        expectOnlyTheForeignKeyRejected(parseVisualGenome, scenario);
      }),
      { numRuns: 300 },
    );
  });

  // Feature: clayos-foundation, Property 4: Unknown fields are rejected at any level
  // **Validates: Requirements 3.5, 6.2, 6.3**
  it("draws every object level, including end present, and the cursor key at each", () => {
    // A fixed seed keeps this coverage check itself deterministic.
    const app = fc.sample(arbAppScenario, { numRuns: 400, seed: 4 });
    const visual = fc.sample(arbVisualScenario, { numRuns: 400, seed: 4 });

    expect([...new Set(app.map((scenario) => scenario.level))].sort()).toEqual([...APP_LEVELS].sort());
    expect([...new Set(visual.map((scenario) => scenario.level))].sort()).toEqual([...VISUAL_LEVELS].sort());

    for (const level of [...APP_LEVELS, ...VISUAL_LEVELS]) {
      const drawn = [...app, ...visual].filter((scenario) => scenario.level === level);
      expect(drawn.some((scenario) => scenario.key === "cursor")).toBe(true);
    }
  });
});

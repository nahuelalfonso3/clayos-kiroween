import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppGenomeSchema } from "../src/core/genome/schema";
import { VisualGenomeSchema } from "../src/core/visual/schema";
import { VALIDATION_REGISTRY, routeFile, type RegistryEntry } from "./validation-registry";

// Property 20 (Validation_Registry routing): the router returns the first entry whose pattern matches,
// returns null ("not validated yet") when none does, and appending an entry changes the result only for
// paths that newly match it. The router is pure, so nothing here touches the file system.
//
// The oracle below is independent of `routeFile` and of `path.posix.matchesGlob`: a tiny recursive
// matcher for the pattern grammar this file generates. The generators never produce a segment that starts
// with `.` (the router does not match those with `*` or `**`) and every generated path ends in a file
// name ending `.json`, so the oracle does not model the dotfile rule or directory-only paths.

// ---------------------------------------------------------------------------------------------
// Oracle: first matching entry by a small glob matcher (`**`, `*.json`, literal segments)
// ---------------------------------------------------------------------------------------------

/** One non-`**` pattern segment against one path segment: a literal, or `*<suffix>` such as `*.json`. */
function matchSegment(patternSegment: string, segment: string): boolean {
  if (patternSegment.startsWith("*")) {
    return segment.endsWith(patternSegment.slice(1));
  }
  return patternSegment === segment;
}

/** `**` matches zero or more whole segments; every other pattern segment matches exactly one. */
function matchSegments(pattern: readonly string[], segments: readonly string[]): boolean {
  const [head, ...rest] = pattern;
  if (head === undefined) {
    return segments.length === 0;
  }
  if (head === "**") {
    for (let skipped = 0; skipped <= segments.length; skipped += 1) {
      if (matchSegments(rest, segments.slice(skipped))) {
        return true;
      }
    }
    return false;
  }
  const [first, ...others] = segments;
  return first !== undefined && matchSegment(head, first) && matchSegments(rest, others);
}

function oracleMatches(pattern: string, path: string): boolean {
  return matchSegments(pattern.split("/"), path.split("/"));
}

function oracleRoute(registry: readonly RegistryEntry[], path: string): RegistryEntry | null {
  return registry.find((candidate) => oracleMatches(candidate.pattern, path)) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------------------------

const DIRS = ["genomes", "visual", "apps", "src", "demo", "powers", "references", "x", "y", "a-b"];
const FILES = ["x", "y", "a-b", "spending-v2", "requests"].map((name) => `${name}.json`);

const arbDir = fc.constantFrom(...DIRS);
const arbFile = fc.constantFrom(...FILES);
const dirsExcept = (...excluded: string[]) => fc.constantFrom(...DIRS.filter((dir) => !excluded.includes(dir)));
const arbDirsUpTo = (max: number) => fc.array(arbDir, { maxLength: max });

/** Joins path parts, where a part is one segment or a list of segments. */
function join(...parts: (string | readonly string[])[]): string {
  return parts.flat().join("/");
}

/** A literal directory prefix: random segments, or one of the prefixes the real registry uses. */
const arbPrefix = fc.oneof(
  { weight: 3, arbitrary: fc.array(arbDir, { minLength: 1, maxLength: 3 }).map((dirs) => dirs.join("/")) },
  {
    weight: 2,
    arbitrary: fc.constantFrom("genomes/visual", "genomes/apps", "src/demo/genomes", "src/demo", "powers", "genomes"),
  },
);

/** The pattern grammar: literal prefix + `**`, `*.json`, exact file paths, `**` + `/references/` + `**`. */
const arbPattern: fc.Arbitrary<string> = fc.oneof(
  { weight: 3, arbitrary: arbPrefix.map((prefix) => `${prefix}/**`) },
  { weight: 2, arbitrary: arbPrefix.map((prefix) => `${prefix}/*.json`) },
  { weight: 1, arbitrary: fc.constant("*.json") },
  { weight: 2, arbitrary: fc.tuple(arbPrefix, arbFile).map(([prefix, file]) => `${prefix}/${file}`) },
  { weight: 1, arbitrary: arbFile },
  { weight: 2, arbitrary: fc.constant("**/references/**") },
  { weight: 2, arbitrary: arbPrefix.map((prefix) => `${prefix}/**/references/**`) },
  { weight: 1, arbitrary: fc.constant("**/*.json") },
);

/** Frozen, with a distinct `schemaName` and a distinct schema object, so identity can be asserted. */
function makeEntry(pattern: string, index: number): RegistryEntry {
  return Object.freeze({ pattern, schemaName: `entry-${index}`, schema: z.object({}) });
}

function makeRegistry(patterns: readonly string[]): readonly RegistryEntry[] {
  return Object.freeze(patterns.map(makeEntry));
}

/** Fills a pattern with random segments so the result matches it: `**` becomes 0 to 2 directories. */
function instantiate(pattern: string, fillers: readonly (readonly string[])[], fileName: string): string {
  const patternSegments = pattern.split("/");
  const out: string[] = [];
  let nextFiller = 0;
  for (const segment of patternSegments) {
    if (segment === "**") {
      out.push(...(fillers[nextFiller] ?? []));
      nextFiller += 1;
    } else if (segment.startsWith("*")) {
      out.push(fileName);
    } else {
      out.push(segment);
    }
  }
  if (patternSegments.at(-1) === "**") {
    out.push(fileName);
  }
  return out.join("/");
}

/** A random path, or (twice as often) one built from one of the patterns, so paths match one, several or no entries. */
function arbPathFor(patterns: readonly string[]): fc.Arbitrary<string> {
  const arbRandom = fc.tuple(arbDirsUpTo(4), arbFile).map(([dirs, file]) => join(dirs, file));
  if (patterns.length === 0) {
    return arbRandom;
  }
  const arbFromPattern = fc
    .record({
      index: fc.nat({ max: patterns.length - 1 }),
      fillers: fc.array(arbDirsUpTo(2), { minLength: 2, maxLength: 2 }),
      file: arbFile,
    })
    .map(({ index, fillers, file }) => instantiate(patterns[index] ?? "", fillers, file));
  return fc.oneof({ weight: 1, arbitrary: arbRandom }, { weight: 2, arbitrary: arbFromPattern });
}

interface RegistryAndPath {
  readonly registry: readonly RegistryEntry[];
  readonly path: string;
}

/** A registry of 0 to 5 entries and a path that matches one, several or none of them. */
const arbRegistryAndPath: fc.Arbitrary<RegistryAndPath> = fc
  .array(arbPattern, { maxLength: 5 })
  .chain((patterns) => arbPathFor(patterns).map((path) => ({ registry: makeRegistry(patterns), path })));

interface AppendScenario extends RegistryAndPath {
  /** An entry that is not in `registry`; the path may match it, the registry, both or neither. */
  readonly extra: RegistryEntry;
}

/** A registry of 0 to 5 entries, one more entry to add, and a path drawn from all of their patterns. */
const arbAppendScenario: fc.Arbitrary<AppendScenario> = fc
  .tuple(fc.array(arbPattern, { maxLength: 5 }), arbPattern)
  .chain(([patterns, extraPattern]) =>
    arbPathFor([...patterns, extraPattern]).map((path) => ({
      registry: makeRegistry(patterns),
      extra: makeEntry(extraPattern, patterns.length),
      path,
    })),
  );

const RUNS = { numRuns: 200 } as const;

// ---------------------------------------------------------------------------------------------
// Properties over generated registries
// ---------------------------------------------------------------------------------------------

describe("routeFile with generated registries", () => {
  // Feature: clayos-foundation, Property 20: Validation_Registry routing
  // **Validates: Requirements 14.1, 14.10, 14.11, 14.12**
  it("returns the first entry whose pattern matches, and null when no entry matches", () => {
    fc.assert(
      fc.property(arbRegistryAndPath, ({ registry, path }) => {
        // `toBe`: the entry returned is the registry's own object, not a copy.
        expect(routeFile(path, registry)).toBe(oracleRoute(registry, path));
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 20: Validation_Registry routing
  // **Validates: Requirements 14.1, 14.10, 14.11, 14.12**
  it("changes the result by appending an entry only for a path that matched nothing before and matches the new entry", () => {
    fc.assert(
      fc.property(arbAppendScenario, ({ registry, extra, path }) => {
        const before = routeFile(path, registry);
        const after = routeFile(path, [...registry, extra]);
        const newlyMatched = before === null && oracleMatches(extra.pattern, path);

        expect(after !== before).toBe(newlyMatched);
        expect(after).toBe(newlyMatched ? extra : before);
        // Appending built a new array; the original registry is untouched.
        expect(routeFile(path, registry)).toBe(before);
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 20: Validation_Registry routing
  // **Validates: Requirements 14.1, 14.10, 14.11, 14.12**
  it("lets an entry placed first take every path it matches, and changes nothing for the others", () => {
    fc.assert(
      fc.property(arbAppendScenario, ({ registry, extra, path }) => {
        const before = routeFile(path, registry);
        const after = routeFile(path, [extra, ...registry]);

        expect(after).toBe(oracleMatches(extra.pattern, path) ? extra : before);
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 20: Validation_Registry routing
  // **Validates: Requirements 14.1, 14.10, 14.11, 14.12**
  it("lets the earlier of two entries with the same pattern win", () => {
    fc.assert(
      fc.property(arbAppendScenario, ({ registry, extra, path }) => {
        const duplicate = makeEntry(extra.pattern, registry.length + 1);
        const withOnce = [...registry, extra];
        const withTwice = [...registry, extra, duplicate];

        const routed = routeFile(path, withTwice);

        expect(routed).not.toBe(duplicate);
        expect(routed).toBe(routeFile(path, withOnce));
        // Swapping the two hands the path to whichever came first, unless an earlier entry matches.
        const swapped = routeFile(path, [...registry, duplicate, extra]);
        const fromDuplicate = oracleMatches(extra.pattern, path) ? duplicate : null;
        expect(swapped).toBe(routeFile(path, registry) ?? fromDuplicate);
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 20: Validation_Registry routing
  // **Validates: Requirements 14.1, 14.10, 14.11, 14.12**
  it("is deterministic and never changes the registry or its entries", () => {
    fc.assert(
      fc.property(arbRegistryAndPath, ({ registry, path }) => {
        const entriesBefore = [...registry];
        const fieldsBefore = registry.map((candidate) => [candidate.pattern, candidate.schemaName, candidate.schema]);

        const first = routeFile(path, registry);
        const second = routeFile(path, registry);

        expect(second).toBe(first);
        expect(registry).toHaveLength(entriesBefore.length);
        registry.forEach((candidate, index) => {
          expect(candidate).toBe(entriesBefore[index]);
          expect([candidate.pattern, candidate.schemaName, candidate.schema]).toEqual(fieldsBefore[index]);
        });
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 20: Validation_Registry routing
  // **Validates: Requirements 14.1, 14.10, 14.11, 14.12**
  it("routes ./p, p with doubled slashes and p with backslashes like p", () => {
    fc.assert(
      fc.property(arbRegistryAndPath, ({ registry, path }) => {
        const expected = routeFile(path, registry);

        expect(routeFile(`./${path}`, registry)).toBe(expected);
        expect(routeFile(path.replaceAll("/", "//"), registry)).toBe(expected);
        expect(routeFile(path.replaceAll("/", "\\"), registry)).toBe(expected);
        expect(routeFile(`.//${path.replaceAll("/", "//")}`, registry)).toBe(expected);
      }),
      RUNS,
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Properties over the real VALIDATION_REGISTRY
// ---------------------------------------------------------------------------------------------

const arbRoutedByRealRegistry: fc.Arbitrary<{ index: number; path: string }> = fc.oneof(
  fc.tuple(arbDirsUpTo(3), arbFile).map(([dirs, file]) => ({ index: 0, path: join("genomes", "visual", dirs, file) })),
  fc.tuple(arbDirsUpTo(3), arbFile).map(([dirs, file]) => ({ index: 1, path: join("genomes", "apps", dirs, file) })),
  fc
    .tuple(arbDirsUpTo(3), arbFile)
    .map(([dirs, file]) => ({ index: 2, path: join("src", "demo", "genomes", dirs, file) })),
  fc
    .tuple(arbDirsUpTo(2), arbDirsUpTo(2), arbFile)
    .map(([before, after, file]) => ({ index: 3, path: join("powers", before, "references", after, file) })),
);

/** Paths the four built-in patterns all miss: JSON files that are "not validated yet". */
const arbNotValidatedYet: fc.Arbitrary<string> = fc.oneof(
  // src/demo/ outside src/demo/genomes/ (requests.json, cache/, week/, ...)
  arbFile.filter((file) => file !== "requests.json").map((file) => join("src", "demo", file)),
  fc
    .tuple(dirsExcept("genomes"), arbDirsUpTo(2), arbFile)
    .map(([dir, dirs, file]) => join("src", "demo", dir, dirs, file)),
  fc.tuple(dirsExcept("demo"), arbDirsUpTo(2), arbFile).map(([dir, dirs, file]) => join("src", dir, dirs, file)),
  // genomes/<anything but visual or apps>/**
  arbFile.map((file) => join("genomes", file)),
  fc
    .tuple(dirsExcept("visual", "apps"), arbDirsUpTo(2), arbFile)
    .map(([dir, dirs, file]) => join("genomes", dir, dirs, file)),
  // powers/** with no references/ directory
  fc.tuple(fc.array(dirsExcept("references"), { maxLength: 3 }), arbFile).map(([dirs, file]) => join("powers", dirs, file)),
  // not under genomes/, src/ or powers/ at the repo root
  arbFile,
  fc
    .tuple(dirsExcept("genomes", "src", "powers"), arbDirsUpTo(3), arbFile)
    .map(([dir, dirs, file]) => join(dir, dirs, file)),
);

describe("routeFile with the built-in VALIDATION_REGISTRY", () => {
  // Feature: clayos-foundation, Property 20: Validation_Registry routing
  // **Validates: Requirements 14.1, 14.10, 14.11, 14.12**
  it("routes genomes/visual/** to visual-genome and genomes/apps/**, src/demo/genomes/**, powers/**/references/** to app-genome", () => {
    fc.assert(
      fc.property(arbRoutedByRealRegistry, ({ index, path }) => {
        const routed = routeFile(path);

        expect(routed).toBe(VALIDATION_REGISTRY[index]);
        expect(routed?.schemaName).toBe(index === 0 ? "visual-genome" : "app-genome");
        expect(routed?.schema).toBe(index === 0 ? VisualGenomeSchema : AppGenomeSchema);
        expect(routeFile(path, VALIDATION_REGISTRY)).toBe(routed);
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 20: Validation_Registry routing
  // **Validates: Requirements 14.1, 14.10, 14.11, 14.12**
  it("returns null, never a failure, for src/demo/ outside src/demo/genomes/, genomes/<other>/** and every other unmatched JSON path", () => {
    fc.assert(
      fc.property(arbNotValidatedYet, (path) => {
        expect(routeFile(path)).toBeNull();
      }),
      RUNS,
    );
  });

  // Feature: clayos-foundation, Property 20: Validation_Registry routing
  // **Validates: Requirements 14.1, 14.10, 14.11, 14.12**
  it("agrees with the oracle on paths drawn from its own patterns and leaves the registry unchanged", () => {
    const entriesBefore = [...VALIDATION_REGISTRY];
    const fieldsBefore = VALIDATION_REGISTRY.map((candidate) => [candidate.pattern, candidate.schemaName, candidate.schema]);

    fc.assert(
      fc.property(
        arbPathFor(VALIDATION_REGISTRY.map((candidate) => candidate.pattern)),
        (path) => {
          expect(routeFile(path)).toBe(oracleRoute(VALIDATION_REGISTRY, path));
        },
      ),
      RUNS,
    );

    expect(VALIDATION_REGISTRY).toHaveLength(entriesBefore.length);
    VALIDATION_REGISTRY.forEach((candidate, index) => {
      expect(candidate).toBe(entriesBefore[index]);
      expect([candidate.pattern, candidate.schemaName, candidate.schema]).toEqual(fieldsBefore[index]);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// The generator itself
// ---------------------------------------------------------------------------------------------

describe("arbRegistryAndPath", () => {
  it("draws registries from empty to five entries and paths matching none, one and several entries", () => {
    // A fixed seed keeps this coverage check itself deterministic.
    const samples = fc.sample(arbRegistryAndPath, { numRuns: 500, seed: 20 });
    const matchCounts = samples.map(
      ({ registry, path }) => registry.filter((candidate) => oracleMatches(candidate.pattern, path)).length,
    );

    expect(new Set(samples.map(({ registry }) => registry.length))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    expect(matchCounts.some((count) => count === 0)).toBe(true);
    expect(matchCounts.some((count) => count === 1)).toBe(true);
    expect(matchCounts.some((count) => count >= 2)).toBe(true);
  });
});

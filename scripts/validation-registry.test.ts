import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppGenomeSchema } from "../src/core/genome/schema";
import { VisualGenomeSchema } from "../src/core/visual/schema";
import { RequestsFileSchema } from "../src/pages/api/_birth/requests-file";
import { CacheEntrySchema } from "../src/pages/api/_birth/response-cache";
import { MutationCacheEntrySchema } from "../src/pages/api/_mutate/mutation-cache";
import { NewsSnapshotSchema } from "../src/pages/api/_news/news-schema";
import { PieceCacheEntrySchema } from "../src/core/pieces/schema";
import { SimulatedWeekSchema } from "../src/core/simulation/week-schema";
import { VisualCacheEntrySchema } from "../src/pages/api/_visual/visual-cache";
import { VALIDATION_REGISTRY, routeFile, type RegistryEntry } from "./validation-registry";

// Unit tests for the Validation_Registry and its router (Requirements 14.1, 14.8, 14.9, 14.10, 14.12).
// The router is pure, so nothing here touches the file system.

const EXAMPLE_DEV_NEWS = "powers/clayos-genome/skills/write-app-genome/references/example-dev-news.json";

function entry(pattern: string, schemaName: string): RegistryEntry {
  return { pattern, schemaName, schema: z.unknown() };
}

describe("VALIDATION_REGISTRY", () => {
  it("has the eleven entries, the new ones appended after the four from the design (Requirements 14.8, 14.9, 20.1, 20.2, 20.3)", () => {
    expect(
      VALIDATION_REGISTRY.map(({ pattern, schemaName, schema }) => ({ pattern, schemaName, schema })),
    ).toEqual([
      { pattern: "genomes/visual/**", schemaName: "visual-genome", schema: VisualGenomeSchema },
      { pattern: "genomes/apps/**", schemaName: "app-genome", schema: AppGenomeSchema },
      { pattern: "src/demo/genomes/**", schemaName: "app-genome", schema: AppGenomeSchema },
      { pattern: "powers/**/references/**", schemaName: "app-genome", schema: AppGenomeSchema },
      { pattern: "src/demo/cache/birth/**", schemaName: "cache-entry", schema: CacheEntrySchema },
      { pattern: "src/demo/cache/news-snapshot.json", schemaName: "news-snapshot", schema: NewsSnapshotSchema },
      { pattern: "src/demo/requests.json", schemaName: "requests-file", schema: RequestsFileSchema },
      { pattern: "src/demo/cache/mutate/**", schemaName: "mutation-cache-entry", schema: MutationCacheEntrySchema },
      { pattern: "src/demo/cache/visual/**", schemaName: "visual-cache-entry", schema: VisualCacheEntrySchema },
      { pattern: "src/demo/week/**", schemaName: "simulated-week", schema: SimulatedWeekSchema },
      { pattern: "src/demo/cache/pieces/**", schemaName: "piece-cache-entry", schema: PieceCacheEntrySchema },
    ]);
  });

  it("uses the real schema objects, not copies", () => {
    expect(VALIDATION_REGISTRY[0]?.schema).toBe(VisualGenomeSchema);
    for (const appEntry of VALIDATION_REGISTRY.slice(1, 4)) {
      expect(appEntry.schema).toBe(AppGenomeSchema);
    }
    expect(VALIDATION_REGISTRY[4]?.schema).toBe(CacheEntrySchema);
    expect(VALIDATION_REGISTRY[5]?.schema).toBe(NewsSnapshotSchema);
    expect(VALIDATION_REGISTRY[6]?.schema).toBe(RequestsFileSchema);
  });

  it("routes src/demo/cache/pieces/ files to piece-cache-entry (Requirement 8.7)", () => {
    const routed = routeFile("src/demo/cache/pieces/timer.json");
    expect(routed?.schemaName).toBe("piece-cache-entry");
    expect(routed?.schema).toBe(PieceCacheEntrySchema);
  });
  it("is frozen, entries included, so a check cannot reroute files by accident", () => {
    expect(Object.isFrozen(VALIDATION_REGISTRY)).toBe(true);
    for (const registryEntry of VALIDATION_REGISTRY) {
      expect(Object.isFrozen(registryEntry)).toBe(true);
    }
  });
});

describe("routeFile with the built-in registry", () => {
  it.each(["arcilla-viva", "dusk", "library"])(
    "routes the shipped visual genome %s.json to visual-genome (Requirement 14.8)",
    (name) => {
      const routed = routeFile(`genomes/visual/${name}.json`);
      expect(routed?.schemaName).toBe("visual-genome");
      expect(routed?.schema).toBe(VisualGenomeSchema);
    },
  );

  it("routes nested paths under genomes/visual/ to visual-genome", () => {
    expect(routeFile("genomes/visual/sub/x.json")?.schemaName).toBe("visual-genome");
    expect(routeFile("genomes/visual/a/b/c.json")?.schemaName).toBe("visual-genome");
  });

  it("routes example-dev-news.json to app-genome through powers/**/references/** (Requirement 14.9)", () => {
    const routed = routeFile(EXAMPLE_DEV_NEWS);
    expect(routed?.pattern).toBe("powers/**/references/**");
    expect(routed?.schemaName).toBe("app-genome");
    expect(routed?.schema).toBe(AppGenomeSchema);
  });

  it("lets ** span zero segments: powers/references/x.json matches powers/**/references/**", () => {
    expect(routeFile("powers/references/x.json")?.pattern).toBe("powers/**/references/**");
  });

  it.each(["genomes/apps/spending-v2.json", "src/demo/genomes/dev-news-v1.json"])(
    "routes %s to app-genome (Requirement 14.9)",
    (path) => {
      expect(routeFile(path)?.schemaName).toBe("app-genome");
    },
  );

  it.each([
    ["src/demo/cache/birth/x.json", "cache-entry", CacheEntrySchema],
    ["src/demo/cache/birth/sub/y.json", "cache-entry", CacheEntrySchema],
    ["src/demo/cache/news-snapshot.json", "news-snapshot", NewsSnapshotSchema],
    ["src/demo/requests.json", "requests-file", RequestsFileSchema],
  ])("routes %s to %s (Requirements 20.1, 20.2, 20.3)", (path, schemaName, schema) => {
    const routed = routeFile(path);
    expect(routed?.schemaName).toBe(schemaName);
    expect(routed?.schema).toBe(schema);
  });

  it("routes src/demo/cache/mutate/x.json to mutation-cache-entry and keeps the birth cache on its own schema (Requirement 9.10)", () => {
    const routed = routeFile("src/demo/cache/mutate/x.json");
    expect(routed?.schemaName).toBe("mutation-cache-entry");
    expect(routed?.schema).toBe(MutationCacheEntrySchema);
    expect(routeFile("src/demo/cache/birth/x.json")?.schema).toBe(CacheEntrySchema);
    expect(routeFile("src/demo/genomes/x.json")?.schema).toBe(AppGenomeSchema);
    expect(routeFile("genomes/visual/x.json")?.schema).toBe(VisualGenomeSchema);
  });

  it("still routes src/demo/genomes/x.json to app-genome (Requirement 20.6)", () => {
    expect(routeFile("src/demo/genomes/x.json")?.schemaName).toBe("app-genome");
    expect(routeFile("src/demo/genomes/x.json")?.schema).toBe(AppGenomeSchema);
  });

  it("routes src/demo/week/simulated-week.json to simulated-week and leaves every other path on its schema (Requirement 9.5)", () => {
    const routed = routeFile("src/demo/week/simulated-week.json");
    expect(routed?.schemaName).toBe("simulated-week");
    expect(routed?.schema).toBe(SimulatedWeekSchema);
    expect(routeFile("genomes/visual/x.json")?.schema).toBe(VisualGenomeSchema);
    expect(routeFile("genomes/apps/x.json")?.schema).toBe(AppGenomeSchema);
    expect(routeFile("src/demo/genomes/x.json")?.schema).toBe(AppGenomeSchema);
    expect(routeFile(EXAMPLE_DEV_NEWS)?.schema).toBe(AppGenomeSchema);
    expect(routeFile("src/demo/cache/birth/x.json")?.schema).toBe(CacheEntrySchema);
    expect(routeFile("src/demo/cache/mutate/x.json")?.schema).toBe(MutationCacheEntrySchema);
    expect(routeFile("src/demo/cache/visual/x.json")?.schema).toBe(VisualCacheEntrySchema);
    expect(routeFile("src/demo/cache/news-snapshot.json")?.schema).toBe(NewsSnapshotSchema);
    expect(routeFile("src/demo/requests.json")?.schema).toBe(RequestsFileSchema);
  });

  it.each([
    "src/demo/cache/x.json",
    "src/demo/unrouted/x.json",
    "src/demo/week.json",
    "package.json",
    "genomes/other/x.json",
    "genomes/x.json",
    "powers/clayos-genome/plugin.json",
    "powers/clayos-genome/skills/write-app-genome/SKILL.md",
    "docs/genomes/visual/x.json",
  ])("returns null for %s: not validated yet (Requirement 14.10)", (path) => {
    expect(routeFile(path)).toBeNull();
  });

  it("returns null for an empty path", () => {
    expect(routeFile("")).toBeNull();
  });
});

describe("visual cache routing (Requirements 9.7, 9.9)", () => {
  const valid = {
    requests: ["make it feel like a library at night"],
    changes: [{ path: "colors.accent", value: "#112233" }],
    name: "Library at night",
    reason: "Warm lamplight on dark wood.",
    recordedOn: "visual-arcilla-viva",
    recordedWith: "some-model",
    recordedAt: "2026-01-05T12:00:00.000Z",
  };

  it("routes src/demo/cache/visual/x.json to visual-cache-entry and keeps other paths on their schemas", () => {
    const routed = routeFile("src/demo/cache/visual/x.json");
    expect(routed?.schemaName).toBe("visual-cache-entry");
    expect(routed?.schema).toBe(VisualCacheEntrySchema);
    expect(routeFile("src/demo/cache/birth/x.json")?.schema).toBe(CacheEntrySchema);
    expect(routeFile("src/demo/cache/mutate/x.json")?.schema).toBe(MutationCacheEntrySchema);
    expect(routeFile("genomes/visual/x.json")?.schema).toBe(VisualGenomeSchema);
    expect(routeFile("src/demo/genomes/x.json")?.schema).toBe(AppGenomeSchema);
  });

  it("accepts a complete entry", () => {
    expect(VisualCacheEntrySchema.safeParse(valid).success).toBe(true);
  });

  it("fails an entry without recordedWith", () => {
    const { recordedWith: _omit, ...rest } = valid;
    expect(VisualCacheEntrySchema.safeParse(rest).success).toBe(false);
  });

  it("fails an entry with a non-UTC recordedAt", () => {
    expect(
      VisualCacheEntrySchema.safeParse({ ...valid, recordedAt: "2026-01-05T12:00:00+02:00" }).success,
    ).toBe(false);
  });
});

describe("routeFile path handling", () => {
  it("normalizes a leading ./ and repeated separators", () => {
    expect(routeFile("./genomes/visual/x.json")?.schemaName).toBe("visual-genome");
    expect(routeFile("genomes//visual/x.json")?.schemaName).toBe("visual-genome");
  });

  it("normalizes Windows separators", () => {
    expect(routeFile("genomes\\visual\\x.json")?.schemaName).toBe("visual-genome");
    expect(routeFile(EXAMPLE_DEV_NEWS.replaceAll("/", "\\"))?.schemaName).toBe("app-genome");
  });

  it("routes by the path a .. segment actually points to", () => {
    expect(routeFile("genomes/visual/../apps/x.json")?.pattern).toBe("genomes/apps/**");
    expect(routeFile("genomes/apps/../other/x.json")).toBeNull();
  });

  it("never matches absolute paths or paths that leave the repo", () => {
    expect(routeFile("/repo/genomes/visual/x.json")).toBeNull();
    expect(routeFile("C:/repo/genomes/visual/x.json")).toBeNull();
    expect(routeFile("../genomes/visual/x.json")).toBeNull();
  });
});

describe("routeFile with a custom registry", () => {
  it("returns the first matching entry when several match (first match wins)", () => {
    const broad = entry("src/demo/**", "broad");
    const narrow = entry("src/demo/genomes/**", "narrow");

    expect(routeFile("src/demo/genomes/x.json", [broad, narrow])).toBe(broad);
    expect(routeFile("src/demo/genomes/x.json", [narrow, broad])).toBe(narrow);
    expect(routeFile("src/demo/unrouted/x.json", [narrow, broad])).toBe(broad);
  });

  it("returns null for any path when the registry is empty", () => {
    expect(routeFile("genomes/visual/arcilla-viva.json", [])).toBeNull();
  });

  it("returns the entry object itself, not a copy", () => {
    const only = entry("a/**", "only");
    expect(routeFile("a/b.json", [only])).toBe(only);
  });

  it("lets a later spec append an entry without changing earlier results (Requirement 14.12)", () => {
    const cache = entry("src/demo/unrouted/**", "week");
    const extended = [...VALIDATION_REGISTRY, cache];
    const earlier = [
      "genomes/visual/arcilla-viva.json",
      "genomes/apps/x.json",
      "src/demo/genomes/x.json",
      EXAMPLE_DEV_NEWS,
      "src/demo/requests.json",
      "package.json",
    ];

    for (const path of earlier) {
      expect(routeFile(path, extended), path).toBe(routeFile(path));
    }
    expect(routeFile("src/demo/unrouted/x.json")).toBeNull();
    expect(routeFile("src/demo/unrouted/x.json", extended)).toBe(cache);
    // The built-in registry itself is untouched.
    expect(VALIDATION_REGISTRY).toHaveLength(11);
  });

  it("does not let an appended entry take over a path an earlier entry already matches", () => {
    const greedy = entry("**", "greedy");
    const extended = [...VALIDATION_REGISTRY, greedy];

    expect(routeFile("genomes/visual/arcilla-viva.json", extended)?.schemaName).toBe("visual-genome");
    expect(routeFile("package.json", extended)).toBe(greedy);
  });
});

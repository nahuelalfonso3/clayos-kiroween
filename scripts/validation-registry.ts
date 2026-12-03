/**
 * Validation_Registry: which schema applies to which JSON file (Requirement 14).
 *
 * `npm run validate` does not guess a schema from a file's shape. It asks this
 * module: the registry is an ordered list of `{ pattern, schemaName, schema }`
 * entries, and `routeFile` returns the FIRST entry whose glob matches the path,
 * or `null` when none does. A `null` means "not validated yet": the script lists
 * the file and never counts it as a failure (Requirements 14.10, 14.11).
 *
 * A later spec adds a registry entry (for example the AI-response cache schema
 * for `src/demo/cache/**`) without touching any check the script runs
 * (Requirement 14.12).
 *
 * Glob engine: Node's `path.posix.matchesGlob`, not `picomatch`.
 * `path.matchesGlob` was experimental when it arrived in Node 22.5 and was
 * marked stable in Node 24.8.0 and 22.20.0 (https://nodejs.org/api/path.html).
 * The project requires Node >= 22.23.4 (`engines.node`), which is past both
 * versions, so the API is stable on every supported runtime and prints no
 * ExperimentalWarning. That keeps this module free of a new dependency. The
 * `posix` variant is used so matching does not change with the host platform.
 *
 * Path contract:
 *  - Callers pass repo-relative paths with `/` separators, for example
 *    `genomes/visual/arcilla-viva.json`. They should normalize before calling.
 *  - `routeFile` still normalizes defensively with `path.posix.normalize`, after
 *    turning `\` into `/`: `./genomes/visual/x.json`, `genomes//visual/x.json`
 *    and `genomes\visual\x.json` all route like `genomes/visual/x.json`, and
 *    `genomes/visual/../apps/x.json` routes by the path it actually points to.
 *  - Absolute paths (`/repo/genomes/...`, `C:/repo/...`) and paths that leave
 *    the repo (`../genomes/...`) never match, because the router does not know
 *    the repo root. They route to `null`; resolve them against the root first.
 *
 * Glob semantics (minimatch, which is what Node uses inside `matchesGlob`):
 *  - `**` matches zero or more path segments, so `genomes/visual/**` matches
 *    nested paths such as `genomes/visual/sub/x.json`, and
 *    `powers/**\/references/**` matches both
 *    `powers/clayos-genome/skills/write-app-genome/references/example.json` and
 *    `powers/references/x.json`.
 *  - A segment that starts with `.` is not matched by `*` or `**`, so a dotfile
 *    such as `genomes/visual/.draft.json` routes to `null` and shows up in the
 *    "not validated yet" list. The script discovers files itself, so this never
 *    hides a file; it only means a dotfile is not validated by a wildcard entry.
 *
 * Pure: no file I/O, no `fs`, no `process`, no clock, no randomness.
 */

import { posix } from "node:path";
import type { ZodType } from "zod";
import { AppGenomeSchema } from "../src/core/genome/schema";
import { PieceCacheEntrySchema } from "../src/core/pieces/schema";
import { SimulatedWeekSchema } from "../src/core/simulation/week-schema";
import { VisualGenomeSchema } from "../src/core/visual/schema";
import { RequestsFileSchema } from "../src/pages/api/_birth/requests-file";
import { CacheEntrySchema } from "../src/pages/api/_birth/response-cache";
import { MutationCacheEntrySchema } from "../src/pages/api/_mutate/mutation-cache";
import { NewsSnapshotSchema } from "../src/pages/api/_news/news-schema";
import { VisualCacheEntrySchema } from "../src/pages/api/_visual/visual-cache";

/** The schema names used by the built-in entries. Later specs may use any other string. */
export type BuiltInSchemaName =
  | "visual-genome"
  | "app-genome"
  | "cache-entry"
  | "news-snapshot"
  | "requests-file"
  | "mutation-cache-entry"
  | "visual-cache-entry"
  | "simulated-week"
  | "piece-cache-entry";

/** One routing rule: files whose repo-relative path matches `pattern` are validated with `schema`. */
export interface RegistryEntry {
  /** Glob over a repo-relative POSIX path, for example `genomes/visual/**`. */
  readonly pattern: string;
  /** Human-readable schema name for reports. `string` so later specs can add entries without a type change. */
  readonly schemaName: string;
  readonly schema: ZodType;
}

/**
 * The built-in entries, in the order the design fixes (first match wins).
 * The array and each entry are frozen, so a check cannot change the routing by accident;
 * to extend routing, build a new array (`[...VALIDATION_REGISTRY, entry]`).
 */
export const VALIDATION_REGISTRY: readonly RegistryEntry[] = Object.freeze(
  [
    { pattern: "genomes/visual/**", schemaName: "visual-genome", schema: VisualGenomeSchema }, // Req 14.8
    { pattern: "genomes/apps/**", schemaName: "app-genome", schema: AppGenomeSchema }, // Req 14.9
    { pattern: "src/demo/genomes/**", schemaName: "app-genome", schema: AppGenomeSchema }, // Req 14.9
    { pattern: "powers/**/references/**", schemaName: "app-genome", schema: AppGenomeSchema }, // Req 14.9
    { pattern: "src/demo/cache/birth/**", schemaName: "cache-entry", schema: CacheEntrySchema }, // Req 20.1
    { pattern: "src/demo/cache/news-snapshot.json", schemaName: "news-snapshot", schema: NewsSnapshotSchema }, // Req 20.2
    { pattern: "src/demo/requests.json", schemaName: "requests-file", schema: RequestsFileSchema }, // Req 20.3
    { pattern: "src/demo/cache/mutate/**", schemaName: "mutation-cache-entry", schema: MutationCacheEntrySchema }, // Req 9.10
    { pattern: "src/demo/cache/visual/**", schemaName: "visual-cache-entry", schema: VisualCacheEntrySchema }, // Req 9.7
    { pattern: "src/demo/week/**", schemaName: "simulated-week", schema: SimulatedWeekSchema }, // Req 9.5
    { pattern: "src/demo/cache/pieces/**", schemaName: "piece-cache-entry", schema: PieceCacheEntrySchema }, // Req 8.7
  ].map((entry): RegistryEntry => Object.freeze(entry)),
);

/** Turns `\` into `/` and collapses `.`, `..` and repeated separators. See the path contract above. */
function normalizeRepoPath(filePath: string): string {
  return posix.normalize(filePath.replaceAll("\\", "/"));
}

/**
 * Returns the first registry entry whose pattern matches `filePath`, or `null` when none does
 * ("not validated yet"). Pure and total: it never throws for a string input.
 */
export function routeFile(
  filePath: string,
  registry: readonly RegistryEntry[] = VALIDATION_REGISTRY,
): RegistryEntry | null {
  const normalized = normalizeRepoPath(filePath);
  return registry.find((entry) => posix.matchesGlob(normalized, entry.pattern)) ?? null;
}

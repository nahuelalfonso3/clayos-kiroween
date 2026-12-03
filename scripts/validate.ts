/**
 * `npm run validate`: the one command that catches invalid genomes, failing contrast,
 * custom cursors and a core that leaks into other layers (Requirements 2.3, 14).
 *
 * Seven checks run on every invocation and ALL failures are collected before the
 * script reports anything, so one run shows everything that is wrong:
 *
 *  1. Schema validation. Every JSON file under `genomes/`, `src/demo/` and each
 *     `powers/** /references/` folder is routed with `routeFile` (see
 *     `validation-registry.ts`). A routed file must be valid JSON and must pass the
 *     schema of its registry entry. A file no entry matches is listed as "not
 *     validated yet"; it is never parsed and never counts as a failure (14.10, 14.11).
 *     The schemas are never loosened to accept a file: a genome that does not match
 *     `genome-format.md` is reported as a mismatch (14.6).
 *  2. AA contrast. Every file routed to `VisualGenomeSchema` that passed check 1 goes
 *     through `checkAa`; each failing pair is reported with its ratio (14.2).
 *  3. Custom cursor scan over the text files under `src/` (14.3).
 *  4. Core import boundary scan over `src/core/` (2.3).
 *  5. Core determinism scan over `src/core/` outside `src/core/time/` (14.7).
 *  6. Kit import boundary scan over `src/kit/`: no imports of the shell, the AI
 *     clients or the store (clayos-desktop 10.3).
 *  7. API key name scan over `src/` outside `src/pages/api/`: no line may contain
 *     `ANTHROPIC_API_KEY` (clayos-birth 14.5, 20.4).
 *
 * Module layout
 *  - `runValidation(root, registry)`: reads the file system and returns a
 *    {@link ValidationReport}. It never prints, never throws on a failing check and
 *    never calls `process.exit`.
 *  - `formatReport(report)`: pure; turns a report into the text the CLI prints.
 *  - `main(argv)`: the CLI. Sets `process.exitCode` (1 when any check fails, 0
 *    otherwise) and never calls `process.exit`, so all output is flushed.
 *
 * CLI: `tsx scripts/validate.ts [root]`. `root` defaults to `process.cwd()`.
 * Everything is printed to stdout, failures included, so the whole report stays in
 * one stream in CI logs and in `npm run validate | tee`. The exit code carries the
 * verdict. Importing this module (as the tests do) does not run the CLI.
 *
 * File discovery
 *  - Paths handed to `routeFile` and to the scans are repo-relative with `/` separators.
 *  - Missing scanned folders are skipped silently. A missing ROOT is a usage error
 *    that the CLI reports (a typo must not look like a clean run).
 *  - `node_modules`, `.git`, `.astro`, `dist` and `.vercel` are never entered.
 *  - Symbolic links are not followed, which also rules out link cycles.
 *  - Text scanning reads only files whose extension is in {@link TEXT_EXTENSIONS},
 *    so binary assets under `src/` are never decoded.
 *
 * Output order is deterministic: files are sorted by path (code-unit order, not by
 * locale), findings by file then line, and field errors keep the schema's own order.
 */

import { readFileSync, readdirSync, realpathSync, statSync, type Dirent } from "node:fs";
import { join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { toFieldErrors, type FieldError } from "../src/core/genome/validate";
import { simulatedWeekSchemaWithKeys } from "../src/core/simulation/week-schema";
import { checkAa } from "../src/core/visual/contrast";
import { VisualGenomeSchema, type VisualGenome } from "../src/core/visual/schema";
import { toWallpaperVariables, wallpaperLegibility, WALLPAPER_AA } from "../src/core/visual/wallpaper";
import {
  findCoreBoundaryViolations,
  findApiKeyNameOutsideApi,
  findCustomCursors,
  findDeterminismViolations,
  findKitBoundaryViolations,
  type Finding,
  type SourceFile,
} from "./scans";
import { VALIDATION_REGISTRY, routeFile, type RegistryEntry } from "./validation-registry";

// ---------------------------------------------------------------------------
// Report types
// ---------------------------------------------------------------------------

/**
 * A routed JSON file that could not be validated: either it is not readable JSON
 * (`message` names the problem) or it parsed but broke its schema (`errors` holds one
 * entry per failing field, with the reason).
 */
export type SchemaFailure =
  | { readonly file: string; readonly schemaName: string; readonly errors: readonly FieldError[] }
  | { readonly file: string; readonly schemaName: string; readonly message: string };

/** A visual genome whose required text pairs fall below 4.5:1. */
export interface ContrastFailure {
  readonly file: string;
  /** Every failing pair as `[foreground, background]`, with its ratio, in `checkAa` order. */
  readonly failing: readonly { readonly pair: readonly [string, string]; readonly ratio: number }[];
}

/** Everything one validation run found. Every list is sorted for stable output. */
export interface ValidationReport {
  /** Check 1: files that are not JSON, unreadable, or fail their schema. */
  readonly schema: readonly SchemaFailure[];
  /** Check 2: visual genomes that fail AA. */
  readonly contrast: readonly ContrastFailure[];
  /** Check 2b: visual genomes whose wallpaper CSS holds `url(` or `data:` (reported with the file). */
  readonly wallpaperCss: readonly Finding[];
  /** Check 3: files under `src/` with a custom cursor. */
  readonly customCursors: readonly Finding[];
  /** Check 4: core modules that break the import boundary. */
  readonly coreBoundary: readonly Finding[];
  /** Check 5: core modules that read the wall clock or entropy directly. */
  readonly determinism: readonly Finding[];
  /** Check 6: kit modules that import the shell, the AI clients or the store. */
  readonly kitBoundary: readonly Finding[];
  /** Check 7: files outside `src/pages/api/` that name `ANTHROPIC_API_KEY`. */
  readonly apiKeyName: readonly Finding[];
  /** Repo-relative paths of the files that passed their schema (they may still fail contrast). */
  readonly validated: readonly string[];
  /** Repo-relative paths of JSON files no registry entry matches. Never affects `ok`. */
  readonly notValidatedYet: readonly string[];
  /** True exactly when every failure list above is empty. */
  readonly ok: boolean;
}

// ---------------------------------------------------------------------------
// File discovery
// ---------------------------------------------------------------------------

/** Directories the walk never enters, at any depth. */
const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([
  "node_modules",
  ".git",
  ".astro",
  "dist",
  ".vercel",
]);

/**
 * Extensions of the files under `src/` that are read as text for the scans. `.jsx` is
 * included next to the extensions the task lists, because it is plain source text too.
 */
const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
  ".astro",
  ".css",
  ".scss",
  ".html",
  ".md",
  ".mdx",
  ".json",
  ".svg",
  ".txt",
  ".yaml",
  ".yml",
  ".webmanifest",
]);

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Whether a failed `readdir` means "that folder is not there", which is not an error. */
function isMissingFolder(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

function readDirectory(directory: string): Dirent[] {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (isMissingFolder(error)) return [];
    throw error;
  }
}

/** Every regular file under `folder` (relative to `rootDir`), as sorted repo-relative POSIX paths. */
function listFiles(rootDir: string, folder: string): string[] {
  const files: string[] = [];
  const visit = (relativeDirectory: string): void => {
    for (const entry of readDirectory(join(rootDir, relativeDirectory))) {
      const relativePath = `${relativeDirectory}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) visit(relativePath);
      } else if (entry.isFile()) {
        files.push(relativePath);
      }
    }
  };
  visit(folder);
  return files.sort(compare);
}

function isJson(path: string): boolean {
  return path.toLowerCase().endsWith(".json");
}

/**
 * The JSON files the schema check looks at: everything under `genomes/` and `src/demo/`,
 * and the files in any `references/` folder under `powers/`. Sorted, without duplicates.
 */
function discoverJsonFiles(rootDir: string): string[] {
  const found = new Set<string>();
  for (const path of listFiles(rootDir, "genomes")) if (isJson(path)) found.add(path);
  for (const path of listFiles(rootDir, "src/demo")) if (isJson(path)) found.add(path);
  for (const path of listFiles(rootDir, "powers")) {
    if (isJson(path) && path.includes("/references/")) found.add(path);
  }
  return [...found].sort(compare);
}

/**
 * Every text file under `src/` and `public/`, for the scans (each scan filters the paths it
 * applies to). Binary files (PNG, fonts) are skipped by extension.
 */
function readSourceFiles(rootDir: string): SourceFile[] {
  return [...listFiles(rootDir, "src"), ...listFiles(rootDir, "public")]
    .filter((path) => TEXT_EXTENSIONS.has(posix.extname(path).toLowerCase()))
    .map((path) => ({ path, content: readFileSync(join(rootDir, path), "utf8") }));
}

// ---------------------------------------------------------------------------
// Check 1 and 2 helpers
// ---------------------------------------------------------------------------

type LoadedJson = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string };

/** Collapses a message to one line, so a parser error with a snippet cannot break the report layout. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Reads and parses a JSON file. Failures become a message; no stack ever reaches the report. */
function loadJson(rootDir: string, path: string): LoadedJson {
  let text: string;
  try {
    text = readFileSync(join(rootDir, path), "utf8");
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException | null)?.code ?? String(error);
    return { ok: false, message: `could not read the file (${reason})` };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, message: `invalid JSON: ${oneLine(reason)}` };
  }
}

/** The keys of `src/i18n/en.json` (flat catalog). Empty when the file is missing or unreadable. */
function catalogKeys(rootDir: string): ReadonlySet<string> {
  const loaded = loadJson(rootDir, "src/i18n/en.json");
  if (!loaded.ok || loaded.value === null || typeof loaded.value !== "object") return new Set();
  return new Set(Object.keys(loaded.value));
}

/** The Visual_Genomes a parsed Simulated_Week holds: the genome of every `born` visual record. */
function weekVisualGenomes(week: unknown): VisualGenome[] {
  const visuals = (week as { records: { visuals: readonly { kind: string; genome?: VisualGenome }[] } }).records.visuals;
  return visuals.flatMap((record) => (record.kind === "born" && record.genome ? [record.genome] : []));
}

/**
 * Wallpaper checks for one genome that has a wallpaper (Requirement 5.4): `ink` must stay legible
 * (`wallpaperLegibility` not `fail`, reported as an `ink/wallpaper` pair in the contrast list) and the
 * generated CSS must hold no `url(` and no `data:` (no image can ever be loaded).
 */
function checkWallpaper(
  file: string,
  genome: VisualGenome,
  contrast: ContrastFailure[],
  wallpaperCss: Finding[],
): void {
  if (genome.wallpaper === undefined) return;
  const legibility = wallpaperLegibility(genome);
  if (legibility.kind === "fail") {
    const entry = { pair: ["ink", "wallpaper"] as const, ratio: legibility.ratio };
    const existing = contrast.findIndex((failure) => failure.file === file);
    if (existing >= 0) {
      const current = contrast[existing] as ContrastFailure;
      contrast[existing] = { file, failing: [...current.failing, entry] };
    } else {
      contrast.push({ file, failing: [entry] });
    }
  }
  const css = Object.values(toWallpaperVariables(genome)).join(" ");
  const found = /url\(|data:/i.exec(css);
  if (found) {
    wallpaperCss.push({ file, reason: `wallpaper CSS contains "${found[0]}"; wallpapers must be generated gradients only` });
  }
}

// ---------------------------------------------------------------------------
// runValidation
// ---------------------------------------------------------------------------

/**
 * Runs the seven checks over the repository at `root` and returns what it found.
 *
 * Never throws because of a failing check, and does not print. It can still throw on an
 * unexpected file-system error (for example a permission error on a folder), which the
 * CLI reports. `registry` defaults to the built-in {@link VALIDATION_REGISTRY}; a later
 * spec adds a registry entry without any change to the checks here (Requirement 14.12).
 */
export function runValidation(
  root: string,
  registry: readonly RegistryEntry[] = VALIDATION_REGISTRY,
): ValidationReport {
  const rootDir = resolve(root);

  const schema: SchemaFailure[] = [];
  const contrast: ContrastFailure[] = [];
  const wallpaperCss: Finding[] = [];
  const validated: string[] = [];
  const notValidatedYet: string[] = [];

  // Checks 1 and 2: registry-routed schema validation, then AA on the visual genomes.
  for (const file of discoverJsonFiles(rootDir)) {
    const entry = routeFile(file, registry);
    if (entry === null) {
      notValidatedYet.push(file); // Requirements 14.10, 14.11: listed, never parsed, never a failure.
      continue;
    }

    const loaded = loadJson(rootDir, file);
    if (!loaded.ok) {
      schema.push({ file, schemaName: entry.schemaName, message: loaded.message });
      continue;
    }

    // A Simulated_Week also needs every event key to exist in en.json (Requirement 9.5).
    const isWeek = entry.schemaName === "simulated-week";
    const activeSchema = isWeek ? simulatedWeekSchemaWithKeys(catalogKeys(rootDir)) : entry.schema;
    const parsed = activeSchema.safeParse(loaded.value);
    if (!parsed.success) {
      schema.push({ file, schemaName: entry.schemaName, errors: toFieldErrors(parsed.error) });
      continue;
    }
    validated.push(file);

    // Every Visual_Genome the week holds (born visual records) must pass AA too.
    if (isWeek) {
      const genomes = weekVisualGenomes(parsed.data);
      const failing = genomes.flatMap((genome) => {
        const aa = checkAa(genome);
        return aa.pass ? [] : aa.failing;
      });
      if (failing.length > 0) contrast.push({ file, failing });
      for (const genome of genomes) checkWallpaper(file, genome, contrast, wallpaperCss);
      continue;
    }

    // `checkAa` needs a parsed visual genome, so it only runs for files that passed the schema.
    if (entry.schema === VisualGenomeSchema) {
      const aa = checkAa(parsed.data as VisualGenome);
      if (!aa.pass) contrast.push({ file, failing: aa.failing });
      checkWallpaper(file, parsed.data as VisualGenome, contrast, wallpaperCss);
    }
  }

  // Checks 3 to 7: source scans. Each scan filters the paths it applies to.
  const sources = readSourceFiles(rootDir);
  const customCursors = findCustomCursors(sources);
  const coreBoundary = findCoreBoundaryViolations(sources);
  const determinism = findDeterminismViolations(sources);
  const kitBoundary = findKitBoundaryViolations(sources);
  const apiKeyName = findApiKeyNameOutsideApi(sources);

  const ok =
    schema.length === 0 &&
    contrast.length === 0 &&
    wallpaperCss.length === 0 &&
    customCursors.length === 0 &&
    coreBoundary.length === 0 &&
    determinism.length === 0 &&
    kitBoundary.length === 0 &&
    apiKeyName.length === 0;

  return { schema, contrast, wallpaperCss, customCursors, coreBoundary, determinism, kitBoundary, apiKeyName, validated, notValidatedYet, ok };
}

// ---------------------------------------------------------------------------
// formatReport
// ---------------------------------------------------------------------------

/**
 * How many problems a report holds: one per failing file for the schema and contrast
 * checks, one per finding for the scans. This is the number each section header shows
 * and the number in the final `FAILED (n problems)` line.
 */
export function countProblems(report: ValidationReport): number {
  return (
    report.schema.length +
    report.contrast.length +
    report.wallpaperCss.length +
    report.customCursors.length +
    report.coreBoundary.length +
    report.determinism.length +
    report.kitBoundary.length +
    report.apiKeyName.length
  );
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** A ratio rounded DOWN to two decimals, so 4.499 prints as 4.49 and never as "4.50 is below 4.5". */
function formatRatio(ratio: number): string {
  return (Math.floor(ratio * 100) / 100).toFixed(2);
}

function formatFinding(finding: Finding): string {
  const where = finding.line === undefined ? finding.file : `${finding.file}:${finding.line}`;
  return `${where}: ${finding.reason}`;
}

function schemaLines(failure: SchemaFailure): string[] {
  if ("message" in failure) return [`${failure.file}: ${failure.message}`];
  return failure.errors.map(({ path, message }) => `${failure.file}: ${path}: ${message}`);
}

function contrastLines(failure: ContrastFailure): string[] {
  return failure.failing.map(
    ({ pair: [foreground, background], ratio }) =>
      `${failure.file}: ${foreground} on ${background} has contrast ${formatRatio(ratio)}:1, below the ${WALLPAPER_AA}:1 AA minimum`,
  );
}

/**
 * Renders a report as plain ASCII text, without a trailing newline:
 *
 * ```text
 * ClayOS validate
 *
 * FAIL Schema validation (1)
 *   genomes/apps/bad.json: blocks.0.type: Missing or invalid value; ...
 *
 * Passed schema validation (4)
 *   genomes/visual/arcilla-viva.json
 *
 * Not validated yet (1)
 *   src/demo/requests.json
 *
 * validate: FAILED (1 problem)
 * ```
 *
 * Sections appear in check order (schema, contrast, custom cursor, core boundary,
 * kit boundary, determinism, API key name), only for checks that have failures. `Passed schema validation` (a file
 * listed there can still fail contrast) and `Not validated yet` are printed whenever they
 * are not empty. The last line is `validate: OK (n files validated)` or
 * `validate: FAILED (n problems)`. Pure: the output depends only on the report, in the
 * order the report lists things (`runValidation` sorts them).
 */
export function formatReport(report: ValidationReport): string {
  const lines: string[] = ["ClayOS validate", ""];

  const addSection = (title: string, count: number, entries: readonly string[], failed: boolean): void => {
    if (count === 0) return;
    lines.push(`${failed ? "FAIL " : ""}${title} (${count})`, ...entries.map((entry) => `  ${entry}`), "");
  };

  addSection("Schema validation", report.schema.length, report.schema.flatMap(schemaLines), true);
  addSection("AA contrast", report.contrast.length, report.contrast.flatMap(contrastLines), true);
  addSection("Wallpaper CSS", report.wallpaperCss.length, report.wallpaperCss.map(formatFinding), true);
  addSection("Custom cursor", report.customCursors.length, report.customCursors.map(formatFinding), true);
  addSection("Core import boundary", report.coreBoundary.length, report.coreBoundary.map(formatFinding), true);
  addSection("Kit import boundary", report.kitBoundary.length, report.kitBoundary.map(formatFinding), true);
  addSection("Core determinism", report.determinism.length, report.determinism.map(formatFinding), true);
  addSection("API key name outside src/pages/api", report.apiKeyName.length, report.apiKeyName.map(formatFinding), true);
  addSection("Passed schema validation", report.validated.length, report.validated, false);
  addSection("Not validated yet", report.notValidatedYet.length, report.notValidatedYet, false);

  const problems = countProblems(report);
  lines.push(
    report.ok
      ? `validate: OK (${plural(report.validated.length, "file")} validated)`
      : `validate: FAILED (${plural(problems, "problem")})`,
  );
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const USAGE = "usage: tsx scripts/validate.ts [root]";

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The CLI. `argv` holds the arguments after the script name (`process.argv.slice(2)`):
 * at most one, the repository root, which defaults to `process.cwd()`.
 *
 * Prints the report to stdout and sets `process.exitCode` to 1 when any check fails and
 * to 0 otherwise. Files listed as "not validated yet" never change the exit status.
 * A usage mistake (extra arguments, a root that is not a directory) or an unexpected
 * error also sets exit code 1 and prints one line, without a stack trace.
 *
 * @param write where output goes; stdout by default, replaceable in tests.
 * @returns the report, or `null` when the run could not start.
 */
export function main(
  argv: readonly string[] = process.argv.slice(2),
  write: (text: string) => void = (text) => process.stdout.write(text),
): ValidationReport | null {
  if (argv.length > 1) {
    write(`validate: too many arguments\n${USAGE}\n`);
    process.exitCode = 1;
    return null;
  }

  const root = resolve(argv[0] ?? process.cwd());
  if (!isDirectory(root)) {
    write(`validate: root is not a directory: ${root}\n${USAGE}\n`);
    process.exitCode = 1;
    return null;
  }

  try {
    const report = runValidation(root);
    write(`${formatReport(report)}\n`);
    process.exitCode = report.ok ? 0 : 1;
    return report;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    write(`validate: could not complete the run: ${oneLine(reason)}\n`);
    process.exitCode = 1;
    return null;
  }
}

/**
 * True when this module is the script being run (`tsx scripts/validate.ts`) and not an
 * import from a test. Compares the real paths of `import.meta.url` and `process.argv[1]`,
 * so a symlinked checkout (for example `/tmp` on macOS) still matches.
 */
function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) main();

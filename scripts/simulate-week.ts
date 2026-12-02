/**
 * Simulate_Week_Script: `npm run simulate-week`.
 *
 * Runs the real evolution engines headless on the seeded Simulated_User, builds the
 * Simulated_Week and writes `src/demo/week/simulated-week.json` only when the week meets the
 * Week_Minimums. The Mutation_Cache is read with `fs` (never the Vite glob, which `tsx` does not
 * run), and so are the Shipped_Generations.
 *
 * A normal run creates no AiProvider, never reads `ANTHROPIC_API_KEY` and makes no network call.
 * `--record` (by hand, with a key) asks the model once for each Incumbent without an entry,
 * writes the entry to the Mutation_Cache and runs again until nothing new is written.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { genomeContentKey } from "../src/core/evolution/content-key";
import { summarize } from "../src/core/evolution/fitness";
import { lookupMutationCache, MutationCacheEntrySchema, type MutationCache } from "../src/core/evolution/mutation-cache";
import type { AppGenome } from "../src/core/genome";
import { systemClock, type Clock } from "../src/core/time/clock";
import { createRandom } from "../src/core/time/random";
import type { AiProvider } from "../src/pages/api/_ai/ai-provider";
import { createAnthropicAdapter } from "../src/pages/api/_ai/anthropic-adapter";
import { redact } from "../src/pages/api/_ai/redact";
import { readServerEnv } from "../src/pages/api/_ai/server-env";
import { runMutation as defaultRunMutation } from "../src/pages/api/_mutate/mutation-pipeline";
import { MUTATION_FIXED_PROMPT } from "../src/pages/api/_mutate/prompt";
import { safeFileName } from "./record-cache";
import { SIMULATION_CONFIG, type SimulationConfig } from "../src/core/simulation/config";
import { createSimulationMutationSource } from "../src/core/simulation/mutation-source";
import { runSimulation } from "../src/core/simulation/run";
import { buildSimulatedWeek, weekIncumbents, weekMinimumsMet } from "../src/core/simulation/week";
import { parseVisualGenome, type VisualGenome } from "../src/core/visual";
import { DEMO_GENOMES } from "../src/demo/genomes";
import { DEMO_STORE_SCHEMA } from "../src/demo/store-schema";
import en from "../src/i18n/en.json";
import { createTranslator } from "../src/i18n/translate";

export interface SimulateWeekDeps {
  /** From the Seed_Flag; overrides `argv`. */
  seed?: number;
  demoGenomes?: readonly AppGenome[];
  /** Defaults to the entries read from `cacheDir`. */
  cache?: MutationCache;
  /** Defaults to `src/demo/cache/mutate/` of this repository. */
  cacheDir?: string;
  /** Defaults to `genomes/visual/` of this repository. */
  shippedDir?: string;
  /** Defaults to `src/demo/week/simulated-week.json` of this repository. */
  outFile?: string;
  env?: NodeJS.ProcessEnv;
  print?: (line: string) => void;
  /** Command-line arguments after the script name. */
  argv?: readonly string[];
  /** Defaults to SIMULATION_CONFIG; tests inject a short one. */
  config?: SimulationConfig;
  /** Record_Flag only. Defaults to the Anthropic_Adapter built from `env`; tests pass a FakeAiProvider. */
  ai?: AiProvider;
  /** Record_Flag only. Defaults to the Spec 4 `runMutation`; used in-process, with no limiter or cap. */
  runMutation?: typeof defaultRunMutation;
  /** Record_Flag only: the clock that stamps `recordedAt`. Defaults to the system clock. */
  clock?: Clock;
  /** Record_Flag only. Defaults to `src/demo/cache/mutate/` of this repository. */
  mutateOutDir?: string;
}

const DEFAULT_CACHE_DIR = fileURLToPath(new URL("../src/demo/cache/mutate/", import.meta.url));
const DEFAULT_MUTATE_OUT_DIR = DEFAULT_CACHE_DIR;
const DEFAULT_SHIPPED_DIR = fileURLToPath(new URL("../genomes/visual/", import.meta.url));
const DEFAULT_OUT_FILE = fileURLToPath(new URL("../src/demo/week/simulated-week.json", import.meta.url));

const MAX_SEED = 4_294_967_295;
export const SEED_FORM = "--seed=<n>, where n is a whole number from 0 to 4294967295";

export type ParsedArgs = { ok: true; seed: number | null; record: boolean } | { ok: false; message: string };

/** Parses `--seed=<n>` and `--record`. */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  let seed: number | null = null;
  let record = false;
  for (const arg of argv) {
    if (arg === "--record") record = true;
    if (arg.startsWith("--seed")) {
      const match = /^--seed=(\d+)$/.exec(arg);
      const value = match ? Number(match[1]) : Number.NaN;
      if (!match || !Number.isSafeInteger(value) || value > MAX_SEED) {
        return { ok: false, message: `Invalid seed "${arg}". Use ${SEED_FORM}. Nothing was run or written.` };
      }
      seed = value;
    }
  }
  return { ok: true, seed, record };
}

async function readJsonFiles(dir: string): Promise<unknown[]> {
  let names: string[];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith(".json")).sort();
  } catch {
    return [];
  }
  const out: unknown[] = [];
  for (const name of names) {
    try {
      out.push(JSON.parse(await readFile(`${dir.replace(/\/$/, "")}/${name}`, "utf8")));
    } catch {
      // An unreadable file is the same as a missing entry.
    }
  }
  return out;
}

/** Reads every Mutation_Cache_Entry from `dir` with `fs` and the schema; invalid files are skipped. */
export async function readMutationCache(dir: string): Promise<MutationCache> {
  const entries: MutationCache[number][] = [];
  for (const raw of await readJsonFiles(dir)) {
    const parsed = MutationCacheEntrySchema.safeParse(raw);
    if (parsed.success) entries.push(parsed.data);
  }
  return entries;
}

async function readShipped(dir: string): Promise<VisualGenome[]> {
  const out: VisualGenome[] = [];
  for (const raw of await readJsonFiles(dir)) {
    const parsed = parseVisualGenome(raw);
    if (parsed.ok) out.push(parsed.value);
  }
  return out;
}

/** Runs the script and returns the process exit code. */
export async function main(deps: SimulateWeekDeps = {}): Promise<number> {
  const print = deps.print ?? ((line: string) => console.info(line));

  // The seed is checked before anything runs or any file is read.
  const args = parseArgs(deps.argv ?? []);
  if (!args.ok) {
    print(args.message);
    return 1;
  }
  const seed = deps.seed ?? args.seed ?? SIMULATION_CONFIG.defaultSeed;

  // Record_Flag: the key is checked before the Simulation runs or any file is read or written.
  // Without the flag the key is never read.
  const serverEnv = args.record ? readServerEnv(deps.env ?? {}) : null;
  if (serverEnv !== null && serverEnv.apiKey === "") {
    print("Recording needs ANTHROPIC_API_KEY. It is empty or unset. Set it in .env or the environment, then run again. Nothing was run or written.");
    return 1;
  }

  let cache = deps.cache ?? (await readMutationCache(deps.cacheDir ?? DEFAULT_CACHE_DIR));
  const shipped = await readShipped(deps.shippedDir ?? DEFAULT_SHIPPED_DIR);
  const outFile = deps.outFile ?? DEFAULT_OUT_FILE;
  const demoGenomes = deps.demoGenomes ?? DEMO_GENOMES;

  const simulate = async (current: MutationCache, onAsk?: (incumbent: AppGenome) => void) =>
    runSimulation({
      ...(deps.config ? { config: deps.config } : {}),
      seed,
      demoGenomes,
      schema: DEMO_STORE_SCHEMA,
      shipped,
      t: createTranslator(en as Record<string, string>),
      source: (clock) => createSimulationMutationSource(current, { clock, ...(onAsk ? { onAsk } : {}) }),
    });

  let asked = new Map<string, AppGenome>();
  let result = await simulate(cache, (g) => asked.set(genomeContentKey(g), g));
  let week = buildSimulatedWeek(result);

  if (serverEnv !== null) {
    const clock = deps.clock ?? systemClock;
    const ai = deps.ai ?? createAnthropicAdapter({ env: serverEnv });
    const ask = deps.runMutation ?? defaultRunMutation;
    const outDir = (deps.mutateOutDir ?? DEFAULT_MUTATE_OUT_DIR).replace(/\/$/, "");
    const random = createRandom(seed);
    const attempted = new Set<string>();

    // Each pass records what has no entry yet, then runs again with the enlarged cache.
    for (;;) {
      const end = new Date(week.end);
      const pending = new Map<string, AppGenome>();
      for (const genome of [...asked.values(), ...weekIncumbents(week)]) {
        const key = genomeContentKey(genome);
        if (attempted.has(key) || pending.has(key)) continue;
        if (lookupMutationCache(cache, genome, { schema: DEMO_STORE_SCHEMA, version: genome.gen + 1, now: end })) continue;
        pending.set(key, genome);
      }
      if (pending.size === 0) break;

      const added: MutationCache[number][] = [];
      for (const [key, genome] of pending) {
        attempted.add(key);
        const versions = result.evolution.specimens.filter((s) => s.species === genome.species).map((s) => s.version);
        const nextVersion = Math.max(genome.gen, ...versions) + 1;
        const tasks = result.evolution.tasks.filter((t) => t.genomeId === genome.id);
        try {
          const { answer } = await ask(
            { genome, fitness: summarize(tasks), collections: DEMO_STORE_SCHEMA, nextVersion },
            { ai, clock, random, cache: [], fixedPrompt: MUTATION_FIXED_PROMPT, primaryModel: serverEnv.primaryModel },
          );
          if (answer.kind === "none" || answer.origin === "cache") {
            print(`${genome.id} | not recorded: no mutation from a model`);
            continue;
          }
          const model = answer.origin === "fallback-model" ? serverEnv.fallbackModel : serverEnv.primaryModel;
          const parsed = MutationCacheEntrySchema.safeParse({
            contentKey: key,
            genomeId: genome.id,
            proposal: answer.proposal,
            recordedWith: model,
            recordedAt: clock.now().toISOString(),
          });
          if (!parsed.success) {
            print(`${genome.id} | not recorded: the entry failed MutationCacheEntrySchema`);
            continue;
          }
          await mkdir(outDir, { recursive: true });
          await writeFile(`${outDir}/${safeFileName(genome.id)}.json`, `${JSON.stringify(parsed.data, null, 2)}\n`, "utf8");
          added.push(parsed.data);
          print(`${genome.id} | ${model} | recorded`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          print(`${genome.id} | not recorded: ${redact(message, serverEnv.apiKey)}`);
        }
      }
      if (added.length === 0) break;
      cache = [...cache, ...added];
      asked = new Map();
      result = await simulate(cache, (g) => asked.set(genomeContentKey(g), g));
      week = buildSimulatedWeek(result);
    }
  }
  const missing = weekMinimumsMet(week, (deps.config ?? SIMULATION_CONFIG).minimums);

  let written = false;
  if (missing.length === 0) {
    await mkdir(outFile.replace(/\/[^/]*$/, ""), { recursive: true });
    await writeFile(outFile, `${JSON.stringify(week, null, 2)}\n`, "utf8");
    written = true;
  }

  const count = (kind: string): number => week.events.filter((e) => e.kind === kind).length;
  const visuals = week.records.visuals.filter(
    (v) => (v as Record<string, unknown>)["kind"] === "born",
  ).length;
  const fossils = week.records.specimens.filter((s) => {
    const status = (s as Record<string, unknown>)["status"];
    return status === "fossil" || status === "extinct";
  }).length;

  print(`Seed: ${seed}`);
  print(`Selections: ${week.records.selections.length}`);
  print(`Fossils: ${fossils}`);
  print(`Extinctions: ${count("extinction")}`);
  print(`Visual generations: ${visuals}`);
  print(`Environment switches: ${count("environment")}`);
  print("Week incumbents:");
  const now = new Date(week.end);
  for (const genome of weekIncumbents(week)) {
    const hit = lookupMutationCache(cache, genome, { schema: DEMO_STORE_SCHEMA, version: genome.gen + 1, now });
    print(`  ${genome.id} | ${hit ? "Mutation_Cache_Entry answers it" : "no Mutation_Cache_Entry"}`);
  }
  for (const name of missing) print(`Missing minimum: ${name}`);
  print(written ? `Written: ${outFile}` : `Not written: the week misses ${missing.length} minimum(s); the existing file is unchanged.`);
  return written ? 0 : 1;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main({ argv: process.argv.slice(2), env: process.env }).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
}

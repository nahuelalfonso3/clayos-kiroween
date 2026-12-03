/**
 * Record_Cache_Script: `npm run record-cache`.
 *
 * Runs each Demo_Path_Request once through the real Birth_Pipeline, in-process, and writes
 * a Cache_Entry to `src/demo/cache/birth/<species>.json` only for a Born_Answer that a model
 * wrote (origin `model` or `fallback-model`). Anything else leaves the existing file alone,
 * is named in the report, and makes the script exit non-zero.
 *
 * This file never imports a module that uses `import.meta.glob` (such as `cache-files.ts`),
 * because `tsx` does not run Vite. The environment comes in as a parameter, so tests pass an
 * empty one and never see `.env`.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { genomeContentKey } from "../src/core/evolution/content-key";
import type { FitnessSummary } from "../src/core/evolution/types";
import type { AppGenome } from "../src/core/genome";
import type { CollectionSchema } from "../src/core/store";
import { systemClock, type Clock } from "../src/core/time/clock";
import { createRandom, type Random } from "../src/core/time/random";
import { DEMO_GENOMES } from "../src/demo/genomes";
import { DEMO_STORE_SCHEMA } from "../src/demo/store-schema";
import { runMutation } from "../src/pages/api/_mutate/mutation-pipeline";
import { MutationCacheEntrySchema } from "../src/pages/api/_mutate/mutation-cache";
import { MUTATION_FIXED_PROMPT } from "../src/pages/api/_mutate/prompt";
import { stamp } from "../src/pages/api/_birth/stamping";
import type { AiProvider } from "../src/pages/api/_ai/ai-provider";
import { createAnthropicAdapter } from "../src/pages/api/_ai/anthropic-adapter";
import { redact } from "../src/pages/api/_ai/redact";
import { readServerEnv, type ServerEnv } from "../src/pages/api/_ai/server-env";
import { runBirth } from "../src/pages/api/_birth/birth-pipeline";
import { FIXED_PROMPT } from "../src/pages/api/_birth/prompt";
import { CacheEntrySchema, lookupCache, type CacheEntry } from "../src/pages/api/_birth/response-cache";
import { DEMO_PATH_REQUESTS } from "../src/pages/api/_birth/testing/fixture-cache";
import { DEFAULT_VISUAL_GENOME } from "../src/core/visual/default";
import { VISUAL_FIXED_PROMPT } from "../src/pages/api/_visual/prompt";
import { VISUAL_DEMO_REQUEST, VisualCacheEntrySchema } from "../src/pages/api/_visual/visual-cache";
import { runVisual } from "../src/pages/api/_visual/visual-pipeline";
import { PieceCacheEntrySchema, pieceSpeciesOf } from "../src/core/pieces";
import { PIECE_DEMO_REQUEST } from "../src/demo/piece-demo";
import { runPiece } from "../src/pages/api/_piece/piece-pipeline";
import { PIECE_FIXED_PROMPT } from "../src/pages/api/_piece/piece-prompt";
import { parseRecordOnly, type RecordGroup } from "./record-only";

export interface RecordCacheDeps {
  /** Defaults to the Anthropic_Adapter built from the environment. Tests pass a FakeAiProvider. */
  ai?: AiProvider;
  clock?: Clock;
  /** Defaults to `src/demo/cache/birth/` of this repository. */
  outDir?: string;
  /** Defaults to `src/demo/cache/mutate/` of this repository. */
  mutateOutDir?: string;
  /** Defaults to the six Demo_Path_Requests. */
  requests?: readonly string[];
  /** Defaults to `src/demo/cache/visual/` of this repository. */
  visualOutDir?: string;
  /** Command-line arguments after the script name; defaults to none (all groups). */
  argv?: readonly string[];
  /** Defaults to `src/demo/cache/pieces/` of this repository. */
  pieceOutDir?: string;
  print?: (line: string) => void;
}

const DEFAULT_VISUAL_OUT_DIR = fileURLToPath(new URL("../src/demo/cache/visual/", import.meta.url));
const DEFAULT_OUT_DIR = fileURLToPath(new URL("../src/demo/cache/birth/", import.meta.url));
const DEFAULT_PIECE_OUT_DIR = fileURLToPath(new URL("../src/demo/cache/pieces/", import.meta.url));
const DEFAULT_MUTATE_OUT_DIR = fileURLToPath(new URL("../src/demo/cache/mutate/", import.meta.url));

/** A species name is already kebab-case, but never let it leave the output directory. */
export function safeFileName(species: string): string {
  return species.replace(/[^a-z0-9-]/gi, "-");
}

interface RecordContext {
  ai: AiProvider;
  clock: Clock;
  random: Random;
  serverEnv: ServerEnv;
  print: (line: string) => void;
}

/** Runs the script and returns the process exit code. */
export async function main(
  env: Record<string, string | undefined>,
  deps: RecordCacheDeps = {},
): Promise<number> {
  const print = deps.print ?? ((line: string) => console.info(line));

  // The flag is checked before the key, the adapter and any directory work.
  const only = parseRecordOnly(deps.argv ?? []);
  if (!only.ok) {
    print(only.error.message);
    return 1;
  }

  const serverEnv = readServerEnv(env);
  if (serverEnv.apiKey === "") {
    print("ANTHROPIC_API_KEY is empty or unset. Set it in .env or the environment, then run again. Nothing was requested or written.");
    return 1;
  }

  const clock = deps.clock ?? systemClock;
  const ai = deps.ai ?? createAnthropicAdapter({ env: serverEnv });
  const outDir = deps.outDir ?? DEFAULT_OUT_DIR;
  const mutateOutDir = deps.mutateOutDir ?? DEFAULT_MUTATE_OUT_DIR;
  const visualOutDir = deps.visualOutDir ?? DEFAULT_VISUAL_OUT_DIR;
  const requests = deps.requests ?? DEMO_PATH_REQUESTS;
  const ctx: RecordContext = { ai, clock, random: createRandom(clock.now().getTime()), serverEnv, print };

  const RECORDERS: Record<RecordGroup, (c: RecordContext) => Promise<number>> = {
    births: (c) => recordBirths({ ...c, requests, outDir }),
    mutations: (c) => recordMutations({ ...c, requests, birthDir: outDir, mutateOutDir }),
    visual: (c) => recordVisual({ ...c, visualOutDir }),
    pieces: (c) => recordPieces({ ...c, outDir, pieceOutDir: deps.pieceOutDir ?? DEFAULT_PIECE_OUT_DIR }),
  };

  let problems = 0;
  for (const group of only.groups) {
    print(`${group}:`);
    problems += await RECORDERS[group](ctx);
  }
  print(`Recorded ${only.groups.join(", ")}: ${problems} problem(s).`);
  return problems === 0 ? 0 : 1;
}

/** Records one birth Cache_Entry per Demo_Path_Request. Returns the number of problems. */
async function recordBirths(args: RecordContext & { requests: readonly string[]; outDir: string }): Promise<number> {
  const { ai, clock, random, serverEnv, print, requests, outDir } = args;
  const writtenSpecies = new Set<string>();
  let failed = 0;

  for (const text of requests) {
    // An empty cache: the recorded answer must come from the model, never from an older entry.
    const { answer } = await runBirth(
      { text, schema: DEMO_STORE_SCHEMA },
      {
        ai,
        clock,
        random,
        cache: [],
        fixedPrompt: FIXED_PROMPT,
        primaryModel: serverEnv.primaryModel,
      },
    );

    const modelAnswered = answer.origin === "model" || answer.origin === "fallback-model";
    if (answer.classification === "not yet" || !modelAnswered) {
      failed += 1;
      const why =
        answer.classification === "not yet"
          ? "a not-yet answer is never cached"
          : `origin ${answer.origin}, not written by a model`;
      print(`"${text}" | ${answer.classification} | - | not written: ${why}; existing file untouched`);
      continue;
    }

    const model = answer.origin === "fallback-model" ? serverEnv.fallbackModel : serverEnv.primaryModel;
    const species = answer.genome.species;
    const parsed = CacheEntrySchema.safeParse({
      requests: [text],
      answer,
      recordedWith: model,
      recordedAt: clock.now().toISOString(),
    });
    if (!parsed.success) {
      failed += 1;
      print(`"${text}" | ${answer.classification} | ${model} | not written: the entry failed CacheEntrySchema`);
      continue;
    }
    if (writtenSpecies.has(species)) {
      failed += 1;
      print(`"${text}" | ${answer.classification} | ${model} | not written: species "${species}" was already recorded in this run`);
      continue;
    }

    try {
      await mkdir(outDir, { recursive: true });
      const file = `${outDir.replace(/\/$/, "")}/${safeFileName(species)}.json`;
      await writeFile(file, `${JSON.stringify(parsed.data, null, 2)}\n`, "utf8");
      writtenSpecies.add(species);
      print(`"${text}" | ${answer.classification} | ${model} | written: ${safeFileName(species)}.json`);
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      print(`"${text}" | ${answer.classification} | ${model} | not written: ${redact(message, serverEnv.apiKey)}`);
    }
  }

  print(`${requests.length - failed} of ${requests.length} entries written.`);
  return failed;
}

/** Records the Visual_Demo_Request answer from the model into `library-at-night.json`. Returns the problem count. */
async function recordVisual(args: RecordContext & { visualOutDir: string }): Promise<number> {
  const { ai, clock, random, serverEnv, print, visualOutDir } = args;
  const label = `"${VISUAL_DEMO_REQUEST}"`;
  const { answer } = await runVisual(
    { genome: DEFAULT_VISUAL_GENOME, request: VISUAL_DEMO_REQUEST },
    {
      ai,
      clock,
      random,
      cache: [],
      fixedPrompt: VISUAL_FIXED_PROMPT,
      primaryModel: serverEnv.primaryModel,
    },
  );

  if (answer.kind !== "mutated" || answer.origin === "cache") {
    const why = answer.kind === "rejected" ? `rejected (${answer.reason.kind})` : "not written by a model";
    print(`${label} | - | - | not written: ${why}; existing file untouched`);
    return 1;
  }

  const model = answer.origin === "fallback-model" ? serverEnv.fallbackModel : serverEnv.primaryModel;
  const paths = answer.changes.map((change) => change.path).join(", ");
  const parsed = VisualCacheEntrySchema.safeParse({
    requests: [VISUAL_DEMO_REQUEST],
    changes: answer.changes,
    name: answer.name,
    reason: answer.reason,
    recordedOn: DEFAULT_VISUAL_GENOME.id,
    recordedWith: model,
    recordedAt: clock.now().toISOString(),
  });
  if (!parsed.success) {
    print(`${label} | ${model} | ${paths} | not written: the entry failed VisualCacheEntrySchema`);
    return 1;
  }
  try {
    await mkdir(visualOutDir, { recursive: true });
    await writeFile(`${visualOutDir.replace(/\/$/, "")}/library-at-night.json`, `${JSON.stringify(parsed.data, null, 2)}\n`, "utf8");
    print(`${label} | ${model} | ${paths} | written`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    print(`${label} | ${model} | ${paths} | not written: ${redact(message, serverEnv.apiKey)}`);
    return 1;
  }
}

/** The species of the Piece_Demo_Request: the same rule the shell uses, so the Piece binds to what it offers. */
const PIECE_DEMO_SPECIES = pieceSpeciesOf(PIECE_DEMO_REQUEST);
/** Stable name of both cache files; independent of the species. */
const PIECE_DEMO_FILE = "sketch-pad";

/**
 * Records the Birth_Answer and the Piece for the Piece_Demo_Request. Writes both files or
 * neither; the birth file is written last-checked so a failed Piece never leaves a lone entry.
 */
async function recordPieces(args: RecordContext & { outDir: string; pieceOutDir: string }): Promise<number> {
  const { ai, clock, random, serverEnv, print, outDir, pieceOutDir } = args;
  const label = `"${PIECE_DEMO_REQUEST}"`;

  const { answer } = await runBirth(
    { text: PIECE_DEMO_REQUEST, schema: DEMO_STORE_SCHEMA },
    { ai, clock, random, cache: [], fixedPrompt: FIXED_PROMPT, primaryModel: serverEnv.primaryModel },
  );
  if (answer.classification !== "not yet" || (answer.origin !== "model" && answer.origin !== "fallback-model")) {
    const why =
      answer.classification !== "not yet"
        ? `the birth answer is ${answer.classification}, not a not-yet answer`
        : `origin ${answer.origin}, not written by a model`;
    print(`${label} | - | not written: ${why}; no file written`);
    return 1;
  }
  const birthModel = answer.origin === "fallback-model" ? serverEnv.fallbackModel : serverEnv.primaryModel;
  const birthEntry = CacheEntrySchema.safeParse({
    requests: [PIECE_DEMO_REQUEST],
    answer,
    recordedWith: birthModel,
    recordedAt: clock.now().toISOString(),
  });
  if (!birthEntry.success) {
    print(`${label} | ${birthModel} | not written: the birth entry failed CacheEntrySchema; no file written`);
    return 1;
  }

  const collections: CollectionSchema[] = [
    ...DEMO_STORE_SCHEMA,
    { name: PIECE_DEMO_SPECIES, fields: ["value", "at"], systemSource: false },
  ];
  const result = await runPiece(
    { text: PIECE_DEMO_REQUEST, needs: answer.needs, collections },
    { ai, clock, fixedPrompt: PIECE_FIXED_PROMPT, primaryModel: serverEnv.primaryModel },
  );
  if (!result.ok || result.answer.origin === "cache") {
    const why = result.ok ? "not written by a model" : `the piece was ${result.code}`;
    print(`${label} | ${birthModel} | not written: ${why}; no file written`);
    return 1;
  }
  const pieceModel = result.answer.origin === "fallback-model" ? serverEnv.fallbackModel : serverEnv.primaryModel;
  const pieceEntry = PieceCacheEntrySchema.safeParse({
    requests: [PIECE_DEMO_REQUEST],
    piece: { ...result.answer.piece, recordedWith: pieceModel, recordedAt: clock.now().toISOString() },
  });
  if (!pieceEntry.success) {
    print(`${label} | ${pieceModel} | not written: the piece entry failed PieceCacheEntrySchema; no file written`);
    return 1;
  }

  try {
    await mkdir(outDir, { recursive: true });
    await mkdir(pieceOutDir, { recursive: true });
    const name = `${safeFileName(PIECE_DEMO_FILE)}.json`;
    await writeFile(`${outDir.replace(/\/$/, "")}/${name}`, `${JSON.stringify(birthEntry.data, null, 2)}\n`, "utf8");
    await writeFile(`${pieceOutDir.replace(/\/$/, "")}/${name}`, `${JSON.stringify(pieceEntry.data, null, 2)}\n`, "utf8");
    print(`${label} | ${birthModel} | ${pieceModel} | written: birth/${name}, pieces/${name}`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    print(`${label} | not written: ${redact(message, serverEnv.apiKey)}`);
    return 1;
  }
}

/** An empty summary: no Task was ever recorded for a freshly born genome. */
const ZERO_FITNESS: FitnessSummary = {
  taskCount: 0,
  medianSeconds: 0,
  medianSteps: 0,
  abandonRate: 0,
  undoRate: 0,
  reopenRate: 0,
  searchRate: 0,
};

interface DemoPathGenome {
  genome: AppGenome;
  /** The request it was born from, or null for a Demo_Genome. */
  request: string | null;
  collections: readonly CollectionSchema[];
}

/** Reads every birth Cache_Entry from `dir` with `fs` and `CacheEntrySchema`. Unreadable files are skipped. */
async function readBirthEntries(dir: string): Promise<CacheEntry[]> {
  let names: string[];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith(".json")).sort();
  } catch {
    return [];
  }
  const entries: CacheEntry[] = [];
  for (const name of names) {
    try {
      const parsed = CacheEntrySchema.safeParse(JSON.parse(await readFile(`${dir.replace(/\/$/, "")}/${name}`, "utf8")));
      if (parsed.success) entries.push(parsed.data);
    } catch {
      // A broken file is the same as a missing entry: the request is named in the report.
    }
  }
  return entries;
}

/**
 * Records one Mutation_Cache_Entry per distinct Genome_Content_Key of the Demo_Path_Genomes.
 * Returns the number of problems (missing birth entries and genomes not written).
 */
async function recordMutations(args: {
  ai: AiProvider;
  clock: Clock;
  random: Random;
  serverEnv: ServerEnv;
  requests: readonly string[];
  birthDir: string;
  mutateOutDir: string;
  print: (line: string) => void;
}): Promise<number> {
  const { ai, clock, random, serverEnv, print } = args;
  let problems = 0;

  const birthEntries = await readBirthEntries(args.birthDir);
  const genomes: DemoPathGenome[] = DEMO_GENOMES.map((genome) => ({
    genome,
    request: null,
    collections: DEMO_STORE_SCHEMA,
  }));
  for (const request of args.requests) {
    const entry = lookupCache(birthEntries, request);
    if (entry === null) {
      problems += 1;
      print(`"${request}" | no birth Cache_Entry | - | - | not written: record the births first`);
      continue;
    }
    if (entry.answer.classification === "not yet") {
      problems += 1;
      print(`"${request}" | not yet | - | - | not used: only a buildable answer gives a demo genome`);
      continue;
    }
    const { genome, newCollection } = entry.answer;
    const named = new Set(DEMO_STORE_SCHEMA.map((c) => c.name));
    genomes.push({
      genome: stamp(genome, { request, now: clock.now() }),
      request,
      collections:
        newCollection !== undefined && !named.has(newCollection.name)
          ? [...DEMO_STORE_SCHEMA, newCollection]
          : DEMO_STORE_SCHEMA,
    });
  }

  const seenKeys = new Set<string>();
  const writtenFiles = new Set<string>();
  for (const item of genomes) {
    const key = genomeContentKey(item.genome);
    const label = item.request === null ? "demo genome" : `"${item.request}"`;
    if (seenKeys.has(key)) continue; // The key is never printed; a shared key is recorded once.
    seenKeys.add(key);
    const id = item.genome.id;

    const { answer } = await runMutation(
      { genome: item.genome, fitness: ZERO_FITNESS, collections: item.collections, nextVersion: 2 },
      {
        ai,
        clock,
        random,
        cache: [],
        fixedPrompt: MUTATION_FIXED_PROMPT,
        primaryModel: serverEnv.primaryModel,
      },
    );

    if (answer.kind === "none" || answer.origin === "cache") {
      problems += 1;
      print(`${id} | ${label} | - | - | not written: no mutation from a model; existing file untouched`);
      continue;
    }
    const operator = answer.proposal.operator.op;
    const model = answer.origin === "fallback-model" ? serverEnv.fallbackModel : serverEnv.primaryModel;
    const parsed = MutationCacheEntrySchema.safeParse({
      contentKey: key,
      genomeId: id,
      proposal: answer.proposal,
      recordedWith: model,
      recordedAt: clock.now().toISOString(),
    });
    // Distinct keys never share a file: the id alone can repeat (a birth genome can be `spending-v1`).
    const fileName = `${safeFileName(id)}-${key.replace(/^gck-/, "").slice(0, 8)}.json`;
    if (!parsed.success || writtenFiles.has(fileName)) {
      problems += 1;
      const why = parsed.success ? "another genome already wrote this file" : "the entry failed MutationCacheEntrySchema";
      print(`${id} | ${label} | ${operator} | ${model} | not written: ${why}`);
      continue;
    }
    try {
      await mkdir(args.mutateOutDir, { recursive: true });
      await writeFile(`${args.mutateOutDir.replace(/\/$/, "")}/${fileName}`, `${JSON.stringify(parsed.data, null, 2)}\n`, "utf8");
      writtenFiles.add(fileName);
      print(`${id} | ${label} | ${operator} | ${model} | written`);
    } catch (error) {
      problems += 1;
      const message = error instanceof Error ? error.message : String(error);
      print(`${id} | ${label} | ${operator} | ${model} | not written: ${redact(message, serverEnv.apiKey)}`);
    }
  }
  return problems;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.env, { argv: process.argv.slice(2) }).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(redact(message, process.env["ANTHROPIC_API_KEY"] ?? ""));
      process.exitCode = 1;
    },
  );
}

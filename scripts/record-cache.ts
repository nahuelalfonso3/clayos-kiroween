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
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { systemClock, type Clock } from "../src/core/time/clock";
import { createRandom } from "../src/core/time/random";
import { DEMO_STORE_SCHEMA } from "../src/demo/store-schema";
import type { AiProvider } from "../src/pages/api/_ai/ai-provider";
import { createAnthropicAdapter } from "../src/pages/api/_ai/anthropic-adapter";
import { redact } from "../src/pages/api/_ai/redact";
import { readServerEnv } from "../src/pages/api/_ai/server-env";
import { runBirth } from "../src/pages/api/_birth/birth-pipeline";
import { FIXED_PROMPT } from "../src/pages/api/_birth/prompt";
import { CacheEntrySchema } from "../src/pages/api/_birth/response-cache";
import { DEMO_PATH_REQUESTS } from "../src/pages/api/_birth/testing/fixture-cache";

export interface RecordCacheDeps {
  /** Defaults to the Anthropic_Adapter built from the environment. Tests pass a FakeAiProvider. */
  ai?: AiProvider;
  clock?: Clock;
  /** Defaults to `src/demo/cache/birth/` of this repository. */
  outDir?: string;
  /** Defaults to the six Demo_Path_Requests. */
  requests?: readonly string[];
  print?: (line: string) => void;
}

const DEFAULT_OUT_DIR = fileURLToPath(new URL("../src/demo/cache/birth/", import.meta.url));

/** A species name is already kebab-case, but never let it leave the output directory. */
function safeFileName(species: string): string {
  return species.replace(/[^a-z0-9-]/gi, "-");
}

/** Runs the script and returns the process exit code. */
export async function main(
  env: Record<string, string | undefined>,
  deps: RecordCacheDeps = {},
): Promise<number> {
  const print = deps.print ?? ((line: string) => console.info(line));
  const serverEnv = readServerEnv(env);

  if (serverEnv.apiKey === "") {
    print("ANTHROPIC_API_KEY is empty or unset. Set it in .env or the environment, then run again. Nothing was requested or written.");
    return 1;
  }

  const clock = deps.clock ?? systemClock;
  const ai = deps.ai ?? createAnthropicAdapter({ env: serverEnv });
  const outDir = deps.outDir ?? DEFAULT_OUT_DIR;
  const requests = deps.requests ?? DEMO_PATH_REQUESTS;
  const random = createRandom(clock.now().getTime());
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
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.env).then(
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

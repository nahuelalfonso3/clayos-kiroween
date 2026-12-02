import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SimulationConfig } from "../src/core/simulation/config";
import { FIXTURE_CACHE, FIXTURE_GENOMES } from "../src/core/simulation/testing/fixture-cache";
import { FIXTURE_CONFIG } from "../src/core/simulation/testing/fixture-config";
import { weekIncumbents } from "../src/core/simulation/week";
import { FakeAiProvider } from "../src/pages/api/_ai/testing/fake-ai-provider";
import type { runMutation } from "../src/pages/api/_mutate/mutation-pipeline";
import { main } from "./simulate-week";

// Example tests for the Simulate_Week_Script (Requirements 10.1 to 10.6, 11.2 to 11.5).
// Temp directories, the fixture config, genomes and cache entries, no network. Nothing reads
// src/demo/cache or src/demo/week. Recording with the fake provider is covered in
// simulate-week.record.test.ts.

const SHIPPED_DIR = fileURLToPath(new URL("../genomes/visual/", import.meta.url));

let dir: string;
let providerCalls: number;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "simulate-week-"));
  providerCalls = 0;
  await mkdir(join(dir, "mutate"), { recursive: true });
  for (const entry of FIXTURE_CACHE) {
    await writeFile(join(dir, "mutate", `${entry.genomeId}.json`), JSON.stringify(entry), "utf8");
  }
  await cp(SHIPPED_DIR, join(dir, "shipped"), { recursive: true });
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const countingMutation = (async () => {
  providerCalls += 1;
  return { answer: { kind: "none" }, failures: [] };
}) as unknown as typeof runMutation;

function run(extra: { argv?: string[]; env?: NodeJS.ProcessEnv; config?: SimulationConfig; outFile?: string } = {}) {
  const lines: string[] = [];
  const outFile = extra.outFile ?? join(dir, "week", "simulated-week.json");
  const promise = main({
    argv: extra.argv ?? [],
    env: extra.env ?? {},
    config: extra.config ?? FIXTURE_CONFIG,
    demoGenomes: FIXTURE_GENOMES,
    cacheDir: join(dir, "mutate"),
    shippedDir: join(dir, "shipped"),
    mutateOutDir: join(dir, "mutate-out"),
    outFile,
    ai: FakeAiProvider.throwing(),
    runMutation: countingMutation,
    print: (l) => lines.push(l),
  });
  return promise.then((code) => ({ code, lines, outFile }));
}

const exists = (path: string) => readFile(path, "utf8").then(() => true, () => false);

describe("simulate-week normal run", () => {
  it("writes the file, calls no provider and never reads ANTHROPIC_API_KEY", { timeout: 120_000 }, async () => {
    let reads = 0;
    const env: NodeJS.ProcessEnv = {};
    Object.defineProperty(env, "ANTHROPIC_API_KEY", {
      enumerable: true,
      get() {
        reads += 1;
        return "should-not-be-read";
      },
    });
    const { code, outFile } = await run({ env });
    expect(code).toBe(0);
    expect(JSON.parse(await readFile(outFile, "utf8")).events.length).toBeGreaterThan(0);
    expect(providerCalls).toBe(0);
    expect(reads).toBe(0);
  });

  it("writes the same bytes for the same seed", { timeout: 120_000 }, async () => {
    const a = await run({ argv: ["--seed=11"], outFile: join(dir, "a.json") });
    const b = await run({ argv: ["--seed=11"], outFile: join(dir, "b.json") });
    expect(a.code).toBe(0);
    expect(b.code).toBe(0);
    expect(await readFile(join(dir, "a.json"), "utf8")).toBe(await readFile(join(dir, "b.json"), "utf8"));
  });

  it("lists each Week_Incumbent with its cache status", { timeout: 120_000 }, async () => {
    const { lines, outFile } = await run();
    const week = JSON.parse(await readFile(outFile, "utf8"));
    const incumbents = weekIncumbents(week);
    expect(incumbents.length).toBeGreaterThan(0);
    for (const genome of incumbents) {
      expect(lines).toContainEqual(expect.stringMatching(new RegExp(`^\\s+${genome.id} \\| (Mutation_Cache_Entry answers it|no Mutation_Cache_Entry)$`)));
    }
  });
});

describe("simulate-week seed flag", () => {
  it.each(["--seed=-1", "--seed=abc"])("%s exits non-zero and writes nothing", async (arg) => {
    const { code, lines, outFile } = await run({ argv: [arg] });
    expect(code).not.toBe(0);
    expect(lines.join("\n")).toContain("--seed=<n>");
    expect(await exists(outFile)).toBe(false);
  });
});

describe("simulate-week missing minimums", () => {
  it("leaves the existing file byte-identical, names extinctions and exits non-zero", { timeout: 120_000 }, async () => {
    const user = FIXTURE_CONFIG.user as unknown as {
      sessions: { day: number; species: string; atLocalMinute: number; intent: true }[];
    };
    const neverDrops = {
      ...FIXTURE_CONFIG,
      user: {
        ...user,
        sessions: [
          ...user.sessions,
          ...[1, 2].flatMap((day) =>
            [0, 1, 2].map((i) => ({ day, species: "dev-news", atLocalMinute: 490 + i * 15, intent: true as const })),
          ),
        ],
        dropAfterDay: {},
      },
    } as unknown as SimulationConfig;

    const outFile = join(dir, "week", "simulated-week.json");
    await mkdir(join(dir, "week"), { recursive: true });
    await writeFile(outFile, "existing bytes\n", "utf8");
    const { code, lines } = await run({ config: neverDrops });
    expect(code).not.toBe(0);
    expect(lines.join("\n")).toContain("extinctions");
    expect(await readFile(outFile, "utf8")).toBe("existing bytes\n");
  });
});

describe("simulate-week --record without a key", () => {
  it("exits non-zero before writing anything", async () => {
    const { code, outFile } = await run({ argv: ["--record"], env: { ANTHROPIC_API_KEY: "" } });
    expect(code).not.toBe(0);
    expect(await exists(outFile)).toBe(false);
    expect(await exists(join(dir, "mutate-out"))).toBe(false);
    expect(providerCalls).toBe(0);
  });
});

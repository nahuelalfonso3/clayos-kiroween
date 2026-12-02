import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { genomeContentKey } from "../src/core/evolution/content-key";
import { MutationCacheEntrySchema } from "../src/core/evolution/mutation-cache";
import { fixedClock } from "../src/core/time/clock";
import { FakeAiProvider } from "../src/pages/api/_ai/testing/fake-ai-provider";
import type { runMutation } from "../src/pages/api/_mutate/mutation-pipeline";
import { main } from "./simulate-week";

// Record_Flag example tests (Requirements 11.2 to 11.5). Fake provider, temp directories, no network.

const TEST_KEY = `test-${Math.random().toString(36).slice(2)}-key`;
const ENV = { ANTHROPIC_API_KEY: TEST_KEY, ANTHROPIC_MODEL: "test-primary", ANTHROPIC_FALLBACK_MODEL: "test-fallback" };

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "simulate-week-record-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const base = () => ({
  cache: [],
  shippedDir: join(dir, "no-shipped"),
  outFile: join(dir, "week", "simulated-week.json"),
  mutateOutDir: join(dir, "mutate"),
});

describe("simulate-week --record", () => {
  it("with an empty key prints that recording needs it and touches nothing", async () => {
    const lines: string[] = [];
    let calls = 0;
    const code = await main({
      ...base(),
      argv: ["--record"],
      env: { ANTHROPIC_API_KEY: "" },
      ai: FakeAiProvider.throwing(),
      runMutation: (async () => {
        calls += 1;
        return { answer: { kind: "none" }, failures: [] };
      }) as typeof runMutation,
      print: (l) => lines.push(l),
    });
    expect(code).not.toBe(0);
    expect(lines.join("\n")).toMatch(/needs ANTHROPIC_API_KEY/);
    expect(calls).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });

  it("sends each missing Incumbent once and writes model answers as entries", async () => {
    const lines: string[] = [];
    const asked: string[] = [];
    const fake = (async (input) => {
      asked.push(genomeContentKey(input.genome));
      const block = input.genome.blocks[0];
      return {
        answer: {
          kind: "mutated",
          proposal: {
            operator: { op: "changeProp", blockId: block?.id ?? "x", key: "k", value: 1 },
            hypothesis: "One small change.",
            nickname: "Tweak",
          },
          candidate: input.genome,
          origin: "model",
        },
        failures: [],
      };
    }) as typeof runMutation;

    await main({
      ...base(),
      argv: ["--record"],
      env: ENV,
      ai: FakeAiProvider.throwing(),
      runMutation: fake,
      clock: fixedClock(new Date("2026-02-03T10:00:00.000Z")),
      print: (l) => lines.push(l),
    });

    expect(asked.length).toBeGreaterThan(0);
    expect(new Set(asked).size).toBe(asked.length); // once per genome content
    const files = await readdir(join(dir, "mutate"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const entry = MutationCacheEntrySchema.parse(JSON.parse(await readFile(join(dir, "mutate", file), "utf8")));
      expect(file).toBe(`${entry.genomeId}.json`);
      expect(entry.recordedWith).toBe("test-primary");
      expect(entry.recordedAt).toBe("2026-02-03T10:00:00.000Z");
    }
    expect(lines.join("\n")).not.toContain(TEST_KEY);
  }, 120_000);
});

import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixedClock } from "../src/core/time/clock";
import type { ProviderResult } from "../src/pages/api/_ai/ai-provider";
import { FakeAiProvider } from "../src/pages/api/_ai/testing/fake-ai-provider";
import { CacheEntrySchema } from "../src/pages/api/_birth/response-cache";
import { main } from "./record-cache";

// Example tests for `npm run record-cache` (Requirements 22.1, 22.2, 22.4, 22.5, 22.6).
// Fake provider and a temp output directory: no network, no .env, no src/demo/cache.

const TEST_KEY = `test-${Math.random().toString(36).slice(2)}-key`;
const ENV = {
  ANTHROPIC_API_KEY: TEST_KEY,
  ANTHROPIC_MODEL: "test-primary",
  ANTHROPIC_FALLBACK_MODEL: "test-fallback",
};
const NOW = new Date("2026-02-03T10:00:00.000Z");
const SENTINEL = '{"sentinel":true}\n';

const buildableOutput = {
  classification: "buildable",
  template: "log",
  species: "spending",
  purpose: "Log an expense and see the list",
  blocks: [
    {
      id: "log",
      type: "form",
      propsJson: JSON.stringify({ fields: [{ name: "note", kind: "free-text" }] }),
      writes: "expenses",
    },
    { id: "list", type: "list", propsJson: "{}", reads: "expenses" },
  ],
};
const notYetOutput = {
  classification: "not yet",
  explanation: "I'd need a messaging piece for that.",
  needs: "A messaging piece.",
  closest: "A contact list with quick-call buttons.",
};

function answer(output: unknown, model = "test-primary"): ProviderResult {
  return { kind: "answer", answer: { text: JSON.stringify(output), model } };
}

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "record-cache-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function run(ai: FakeAiProvider, env: Record<string, string | undefined> = ENV) {
  const lines: string[] = [];
  const promise = main(env, {
    ai,
    clock: fixedClock(NOW),
    outDir: dir,
    requests: ["track what I spend"],
    print: (line) => lines.push(line),
  });
  return { promise, lines };
}

describe("record-cache main", () => {
  it("exits 1 naming the variable, with no call and no file, when the key is empty", async () => {
    const ai = FakeAiProvider.throwing();
    const { promise, lines } = run(ai, {});
    expect(await promise).toBe(1);
    expect(lines.join("\n")).toContain("ANTHROPIC_API_KEY");
    expect(ai.calls).toHaveLength(0);
    expect(await readdir(dir)).toEqual([]);
  });

  it("writes a schema-valid entry with recordedWith and recordedAt for a model answer", async () => {
    const ai = new FakeAiProvider([answer(buildableOutput)]);
    const { promise, lines } = run(ai);
    expect(await promise).toBe(0);
    expect(await readdir(dir)).toEqual(["spending.json"]);
    const entry = CacheEntrySchema.parse(JSON.parse(await readFile(join(dir, "spending.json"), "utf8")));
    expect(entry.recordedWith).toBe("test-primary");
    expect(entry.recordedAt).toBe(NOW.toISOString());
    expect(entry.requests).toEqual(["track what I spend"]);
    expect(entry.answer.origin).toBe("model");
    expect(lines.join("\n")).not.toContain(TEST_KEY);
  });

  it("leaves an existing file unchanged for a not-yet answer and exits non-zero", async () => {
    await writeFile(join(dir, "spending.json"), SENTINEL, "utf8");
    const { promise, lines } = run(new FakeAiProvider([answer(notYetOutput)]));
    expect(await promise).toBe(1);
    expect(await readdir(dir)).toEqual(["spending.json"]);
    expect(await readFile(join(dir, "spending.json"), "utf8")).toBe(SENTINEL);
    expect(lines.join("\n")).toContain("not-yet");
  });

  it("leaves an existing file unchanged for a fallback-template answer and exits non-zero", async () => {
    await writeFile(join(dir, "spending.json"), SENTINEL, "utf8");
    const failure: ProviderResult = { kind: "failure", reason: "unknown", message: "down" };
    const { promise, lines } = run(new FakeAiProvider([failure, failure, failure, failure]));
    expect(await promise).toBe(1);
    expect(await readdir(dir)).toEqual(["spending.json"]);
    expect(await readFile(join(dir, "spending.json"), "utf8")).toBe(SENTINEL);
    expect(lines.join("\n")).toContain("fallback-template");
  });
});

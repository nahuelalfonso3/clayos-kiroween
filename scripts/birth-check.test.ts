import { describe, expect, it } from "vitest";
import { fixedClock } from "../src/core/time/clock";
import type { ProviderResult } from "../src/pages/api/_ai/ai-provider";
import { FakeAiProvider } from "../src/pages/api/_ai/testing/fake-ai-provider";
import type { Classification } from "../src/pages/api/_birth/birth-answer";
import type { RequestsFile } from "../src/pages/api/_birth/requests-file";
import { main, MAX_REPEAT_SHARE, PASS_RATIO, scoreVariety, type VarietyInput } from "./birth-check";

// Example tests for `npm run birth-check` (Requirements 21.1, 21.2, 21.4, 21.5, 21.6).
// Only `main` runs, with a fake provider and an in-test env: no network, no .env.

const TEST_KEY = `test-${Math.random().toString(36).slice(2)}-key`;
const ENV = { ANTHROPIC_API_KEY: TEST_KEY, ANTHROPIC_MODEL: "primary" };

const buildableOutput = (extra: object[] = []) => JSON.stringify({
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
    ...extra,
  ],
});
/** Five different block sequences, so the answers pass the variety check (largest share 20%). */
const EXTRAS: object[][] = [
  [],
  [{ id: "t", type: "text", propsJson: "{}" }],
  [{ id: "c", type: "chart", propsJson: "{}", reads: "expenses" }],
  [{ id: "tb", type: "table", propsJson: "{}", reads: "expenses" }],
  [{ id: "cd", type: "cards", propsJson: "{}", reads: "expenses" }],
];
const okResult = (i: number): ProviderResult => ({
  kind: "answer",
  answer: { text: buildableOutput(EXTRAS[i % EXTRAS.length]), model: "primary" },
});

/** Thirty distinct requests; the first `buildable` expect "buildable", the rest "not yet". */
function requestsFile(buildable: number): RequestsFile {
  return Array.from({ length: 30 }, (_, i) => ({
    text: `Request number ${i} about tracking thing ${i}`,
    expect: (i < buildable ? "buildable" : "not yet") as Classification,
  }));
}

function run(buildable: number, env: Record<string, string | undefined> = ENV) {
  const lines: string[] = [];
  const ai = new FakeAiProvider(Array.from({ length: 200 }, (_, i) => okResult(i)));
  const promise = main(env, {
    ai,
    requests: requestsFile(buildable),
    clock: fixedClock(new Date("2026-02-03T10:00:00.000Z")),
    print: (line) => lines.push(line),
  });
  return { promise, lines, ai };
}

describe("birth-check main", () => {
  it("exits 1 with the variable name and no call when the key is empty", async () => {
    const lines: string[] = [];
    const ai = FakeAiProvider.throwing();
    const code = await main({}, { ai, requests: requestsFile(30), print: (l) => lines.push(l) });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("ANTHROPIC_API_KEY");
    expect(ai.calls).toHaveLength(0);
  });

  it("prints the report and exits 0 when at least 90% validate and match", async () => {
    const { promise, lines, ai } = run(27);
    expect(await promise).toBe(0);
    expect(ai.calls.length).toBeGreaterThanOrEqual(30);
    const text = lines.join("\n");
    expect(text).toContain("Birth check: 30 requests");
    expect(text).toContain("validated and matched: 27 of 30 (90%");
    expect(text).toContain("Result: pass");
    expect(text).not.toContain(TEST_KEY);
    expect(PASS_RATIO).toBe(0.9);
  });

  it("exits non-zero below 90%", async () => {
    const { promise, lines } = run(26);
    expect(await promise).toBe(1);
    const text = lines.join("\n");
    expect(text).toContain("validated and matched: 26 of 30");
    expect(text).toContain("Result: fail");
  });
});

const genome = (types: string[], props: Record<string, unknown> = {}, accent?: string): VarietyInput => ({
  blocks: types.map((type) => ({ type, props })),
  accent,
});
describe("scoreVariety", () => {
  it("reports sequences, new props and the share of the most common sequence", () => {
    const report = scoreVariety([
      genome(["form", "list"]),
      genome(["form", "list"], { title: "Log" }, "life"),
      genome(["timer"], { kind: "x" }),
      genome(["cards", "text"]),
    ]);
    expect(report.entries.map((e) => e.sequence)).toEqual(["form > list", "form > list", "timer", "cards > text"]);
    expect(report.entries[1]?.props).toEqual(["form.title", "list.title", "accent"]);
    expect(report.topSequence).toBe("form > list");
    expect(report.share).toBe(0.5);
    expect(report.passed).toBe(false);
  });
  it("passes at exactly the limit and fails just above it", () => {
    const same = (n: number) => Array.from({ length: n }, () => genome(["form", "list"]));
    const others = (n: number) => Array.from({ length: n }, (_, i) => genome(["text", ...Array(i).fill("list")]));
    expect(scoreVariety([...same(3), ...others(7)]).share).toBeCloseTo(MAX_REPEAT_SHARE);
    expect(scoreVariety([...same(3), ...others(7)]).passed).toBe(true);
    expect(scoreVariety([...same(4), ...others(6)]).passed).toBe(false);
  });
  it("passes with no answers", () => {
    expect(scoreVariety([])).toMatchObject({ total: 0, share: 0, passed: true });
  });
  it("makes main exit 1 when every answer has the same sequence", async () => {
    const lines: string[] = [];
    const same: ProviderResult = { kind: "answer", answer: { text: buildableOutput(), model: "primary" } };
    const code = await main(ENV, {
      ai: new FakeAiProvider(Array.from({ length: 200 }, () => same)),
      requests: requestsFile(30),
      clock: fixedClock(new Date("2026-02-03T10:00:00.000Z")),
      print: (l) => lines.push(l),
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("Variety: fail");
  });
});

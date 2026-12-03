import type { BornAnswer } from "../src/pages/api/_birth/birth-answer";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { genomeContentKey } from "../src/core/evolution/content-key";
import { applyMutation } from "../src/core/evolution/mutation-apply";
import type { AppGenome } from "../src/core/genome";
import { fixedClock } from "../src/core/time/clock";
import { DEMO_GENOMES } from "../src/demo/genomes";
import { DEMO_STORE_SCHEMA } from "../src/demo/store-schema";
import type { AiProvider, ProviderInput, ProviderResult } from "../src/pages/api/_ai/ai-provider";
import { stamp } from "../src/pages/api/_birth/stamping";
import { MutationCacheEntrySchema } from "../src/pages/api/_mutate/mutation-cache";
import { FakeAiProvider } from "../src/pages/api/_ai/testing/fake-ai-provider";
import { CacheEntrySchema } from "../src/pages/api/_birth/response-cache";
import { PIECE_DEMO_REQUEST } from "../src/demo/piece-demo";
import { PieceCacheEntrySchema } from "../src/core/pieces";
import { PASSING_PIECE, REJECTED_PIECES } from "../src/core/pieces/testing";
import { VISUAL_DEMO_REQUEST, VisualCacheEntrySchema } from "../src/pages/api/_visual/visual-cache";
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

/** A change Arcilla viva accepts: only the motion duration moves. */
const VISUAL_OUTPUT = {
  changes: [{ path: "motion.durationMs", value: 320 }],
  name: "Lamplight",
  reason: "A slower motion feels like reading by a lamp.",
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

/** The file `recordMutations` writes for a genome: its id plus the first 8 hex chars of its content key. */
const fileFor = (g: AppGenome) => `${g.id}-${genomeContentKey(g).replace(/^gck-/, "").slice(0, 8)}.json`;

const REQUEST = "track what I spend";
const REQUEST_B = "log my outlay";

/** The wire form of a changeProp that `applyMutation` accepts on `genome`, found by a deterministic scan. */
function acceptedWire(genome: AppGenome): Record<string, unknown> {
  const ctx = { schema: DEMO_STORE_SCHEMA, version: 2, now: NOW };
  for (const block of genome.blocks) {
    for (const key of Object.keys(block.props)) {
      for (const value of ["Fixture", 1, 2, true, false]) {
        const proposal = {
          operator: { op: "changeProp" as const, blockId: block.id, key, value },
          hypothesis: "A small change to one prop should save a step.",
          nickname: "Test tweak",
        };
        if (applyMutation(genome, proposal, ctx).kind === "candidate") {
          return {
            operator: { op: "changeProp", blockId: block.id, key, valueJson: JSON.stringify(value) },
            hypothesis: proposal.hypothesis,
            nickname: proposal.nickname,
          };
        }
      }
    }
  }
  throw new Error(`no changeProp is accepted on ${genome.id}`);
}

/**
 * Answers the birth calls from `births`, then each mutation call in the script's order: the three
 * Demo_Genomes, then the first request's birth genome (read back from the temp birth file).
 */
class BirthThenMutationProvider implements AiProvider {
  readonly calls: ProviderInput[] = [];
  constructor(private readonly births: readonly ProviderResult[]) {}

  async complete(input: ProviderInput): Promise<ProviderResult> {
    const index = this.calls.length;
    this.calls.push(input);
    const birth = this.births[index];
    if (birth) return birth;
    if (input.requestContext.startsWith("Current genome:")) return answer(VISUAL_OUTPUT);
    const m = index - this.births.length;
    const demo = DEMO_GENOMES[m];
    if (demo) return answer(acceptedWire(demo));
    const entry = CacheEntrySchema.parse(JSON.parse(await readFile(join(dir, "spending.json"), "utf8")));
    return answer(acceptedWire(stamp((entry.answer as BornAnswer).genome, { request: REQUEST, now: NOW })));
  }
}

function run(
  ai: AiProvider,
  env: Record<string, string | undefined> = ENV,
  requests: readonly string[] = [REQUEST],
  argv: readonly string[] = [],
) {
  const lines: string[] = [];
  const promise = main(env, {
    ai,
    clock: fixedClock(NOW),
    outDir: dir,
    mutateOutDir: join(dir, "mutate"),
    visualOutDir: join(dir, "visual"),
    argv,
    requests,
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

  it("writes a schema-valid birth entry with recordedWith and recordedAt for a model answer", async () => {
    const { promise, lines } = run(new BirthThenMutationProvider([answer(buildableOutput)]));
    expect(await promise, lines.join("\n")).toBe(0);
    expect(lines.join("\n")).toContain("1 of 1 entries written.");
    expect((await readdir(dir)).filter((name) => name.endsWith(".json"))).toEqual(["spending.json"]);
    const entry = CacheEntrySchema.parse(JSON.parse(await readFile(join(dir, "spending.json"), "utf8")));
    expect(entry.recordedWith).toBe("test-primary");
    expect(entry.recordedAt).toBe(NOW.toISOString());
    expect(entry.requests).toEqual([REQUEST]);
    expect(entry.answer.origin).toBe("model");
    expect(lines.join("\n")).not.toContain(TEST_KEY);
  });

  it("records one schema-valid mutation entry per distinct content key, once for a shared key", async () => {
    // Two requests whose birth genomes differ only in species, so they share one Genome_Content_Key.
    const twin = { ...buildableOutput, species: "outlay" };
    const ai = new BirthThenMutationProvider([answer(buildableOutput), answer(twin)]);
    const { promise, lines } = run(ai, ENV, [REQUEST, REQUEST_B]);
    expect(await promise, lines.join("\n")).toBe(0);

    // 2 birth calls, then 3 Demo_Genomes and one birth key: 4 mutation calls, not 5, then 1 visual call.
    expect(ai.calls).toHaveLength(7);
    const files = (await readdir(join(dir, "mutate"))).sort();
    const demoFiles = DEMO_GENOMES.map(fileFor);
    const birthGenome = stamp(
      (CacheEntrySchema.parse(JSON.parse(await readFile(join(dir, "spending.json"), "utf8"))).answer as BornAnswer).genome,
      { request: REQUEST, now: NOW },
    );
    // The birth genome shares its id with the demo `spending-v1` and gets its own file.
    expect(birthGenome.id).toBe("spending-v1");
    expect(files).toEqual([...demoFiles, fileFor(birthGenome)].sort());
    expect(new Set(files).size).toBe(4);

    const birth = CacheEntrySchema.parse(JSON.parse(await readFile(join(dir, "spending.json"), "utf8")));
    const keys = new Set<string>();
    for (const file of files) {
      const entry = MutationCacheEntrySchema.parse(JSON.parse(await readFile(join(dir, "mutate", file), "utf8")));
      expect(entry.recordedWith).toBe("test-primary");
      expect(entry.recordedAt).toBe(NOW.toISOString());
      expect(file.startsWith(`${entry.genomeId}-`)).toBe(true);
      expect(file).toBe(`${entry.genomeId}-${entry.contentKey.replace(/^gck-/, "").slice(0, 8)}.json`);
      keys.add(entry.contentKey);
    }
    expect(keys.size).toBe(4);
    expect(keys.has(genomeContentKey((birth.answer as BornAnswer).genome))).toBe(true);

    const report = lines.join("\n");
    for (const g of DEMO_GENOMES) {
      expect(report).toContain(`${g.id} | demo genome | changeProp | test-primary | written`);
    }
    expect(report).toContain(`spending-v1 | "${REQUEST}" | changeProp | test-primary | written`);
    expect(report).not.toContain("outlay-v1 |");
    expect(report).not.toContain("gck-");
    expect(report).not.toContain(TEST_KEY);
  });

  it("names a missing birth entry, exits non-zero and leaves an existing mutation file unchanged", async () => {
    await mkdir(join(dir, "mutate"), { recursive: true });
    const sentinelFile = "spending-v1-00000000.json"; // the birth genome never reaches recording
    await writeFile(join(dir, "mutate", sentinelFile), SENTINEL, "utf8");
    // The birth is a not-yet answer, so no birth file exists for the request.
    const ai = new BirthThenMutationProvider([answer(notYetOutput)]);
    const { promise, lines } = run(ai);
    expect(await promise).toBe(1);
    expect(lines.join("\n")).toContain(`"${REQUEST}" | no birth Cache_Entry`);
    expect(await readFile(join(dir, "mutate", sentinelFile), "utf8")).toBe(SENTINEL);
    expect(await readdir(dir)).not.toContain("spending.json");
  });

  it("leaves existing mutation files unchanged for a No_Mutation_Answer and exits non-zero", async () => {
    const ids = DEMO_GENOMES.map((g) => g.id);
    await mkdir(join(dir, "mutate"), { recursive: true });
    for (const g of DEMO_GENOMES) await writeFile(join(dir, "mutate", fileFor(g)), SENTINEL, "utf8");
    // The script is exhausted after the birth answer, so every mutation call fails.
    const { promise, lines } = run(new FakeAiProvider([answer(buildableOutput)]));
    expect(await promise).toBe(1);
    // Only the pre-seeded files exist, each untouched, and every genome is named in the report.
    expect(await readdir(join(dir, "mutate"))).toHaveLength(ids.length);
    for (const g of DEMO_GENOMES) {
      expect(await readFile(join(dir, "mutate", fileFor(g)), "utf8")).toBe(SENTINEL);
      expect(lines.join("\n")).toContain(`${g.id} | `);
    }
    expect(lines.join("\n")).toContain("spending-v1 | \"");
    expect(lines.join("\n")).toContain("not written: no mutation from a model; existing file untouched");
    expect(lines.join("\n")).not.toMatch(/\| written$/m);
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

/** Every file directly in `d` with its content; `{}` when the directory does not exist. */
async function snap(d: string): Promise<Record<string, string>> {
  let names: string[];
  try {
    names = (await readdir(d, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name).sort();
  } catch {
    return {};
  }
  const out: Record<string, string> = {};
  for (const name of names) out[name] = await readFile(join(d, name), "utf8");
  return out;
}

describe("record-cache visual recording and group dispatch", () => {
  it("--only=visual records one visual entry and leaves the birth and mutate directories alone", async () => {
    await mkdir(join(dir, "mutate"), { recursive: true });
    await writeFile(join(dir, "spending.json"), SENTINEL, "utf8");
    await writeFile(join(dir, "mutate", "seed.json"), SENTINEL, "utf8");
    const birthBefore = await snap(dir);
    const mutateBefore = await snap(join(dir, "mutate"));

    const ai = new FakeAiProvider([answer(VISUAL_OUTPUT)]);
    const { promise, lines } = run(ai, ENV, [REQUEST], ["--only=visual"]);
    expect(await promise, lines.join("\n")).toBe(0);

    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]?.requestContext).toContain(VISUAL_DEMO_REQUEST);

    const entry = VisualCacheEntrySchema.parse(
      JSON.parse(await readFile(join(dir, "visual", "library-at-night.json"), "utf8")),
    );
    expect(entry.requests).toEqual([VISUAL_DEMO_REQUEST]);
    expect(entry.changes).toEqual(VISUAL_OUTPUT.changes);
    expect(entry.name).toBe(VISUAL_OUTPUT.name);
    expect(entry.reason).toBe(VISUAL_OUTPUT.reason);
    expect(entry.recordedOn).toBe("visual-arcilla-viva");
    expect(entry.recordedWith).toBe("test-primary");
    expect(entry.recordedAt).toBe(NOW.toISOString());

    const report = lines.join("\n");
    expect(lines[0]).toBe("visual:");
    expect(report).toContain(`"${VISUAL_DEMO_REQUEST}" | test-primary | motion.durationMs | written`);
    expect(report).toContain("Recorded visual: 0 problem(s).");
    expect(report).not.toContain("births:");
    expect(report).not.toContain("mutations:");
    expect(report).not.toContain(REQUEST);
    expect(report).not.toContain("demo genome");

    expect(await snap(dir)).toEqual(birthBefore);
    expect(await snap(join(dir, "mutate"))).toEqual(mutateBefore);
  });

  it("a rejected visual answer leaves the existing file unchanged, names the request and exits non-zero", async () => {
    await mkdir(join(dir, "visual"), { recursive: true });
    await writeFile(join(dir, "visual", "library-at-night.json"), SENTINEL, "utf8");
    // The script is exhausted, so both calls fail and nothing reaches acceptance.
    const { promise, lines } = run(new FakeAiProvider([]), ENV, [REQUEST], ["--only=visual"]);
    expect(await promise).toBe(1);
    expect(await snap(join(dir, "visual"))).toEqual({ "library-at-night.json": SENTINEL });
    expect(lines.join("\n")).toContain(`"${VISUAL_DEMO_REQUEST}"`);
    expect(lines.join("\n")).toContain("not written");
  });

  it("--only=mutations builds the mutations from the seeded birth entry and touches no other directory", async () => {
    const seed = run(new FakeAiProvider([answer(buildableOutput)]), ENV, [REQUEST], ["--only=births"]);
    expect(await seed.promise, seed.lines.join("\n")).toBe(0);
    await mkdir(join(dir, "visual"), { recursive: true });
    await writeFile(join(dir, "visual", "library-at-night.json"), SENTINEL, "utf8");
    const birthBefore = await snap(dir);
    const visualBefore = await snap(join(dir, "visual"));

    const ai = new BirthThenMutationProvider([]);
    const { promise, lines } = run(ai, ENV, [REQUEST], ["--only=mutations"]);
    expect(await promise, lines.join("\n")).toBe(0);

    // Three Demo_Genomes plus the seeded birth genome, and no visual call.
    expect(ai.calls).toHaveLength(4);
    expect(ai.calls.some((c) => c.requestContext.startsWith("Current genome:"))).toBe(false);
    expect(await readdir(join(dir, "mutate"))).toHaveLength(4);
    const report = lines.join("\n");
    expect(report).toContain("mutations:");
    expect(report).toContain(`spending-v1 | "${REQUEST}" | changeProp | test-primary | written`);
    expect(report).not.toContain("births:");
    expect(report).not.toContain("visual:");
    expect(await snap(dir)).toEqual(birthBefore);
    expect(await snap(join(dir, "visual"))).toEqual(visualBefore);
  });

  it("--only=mutations without the birth entry prints 'record the births first' and exits 1", async () => {
    const { promise, lines } = run(new BirthThenMutationProvider([]), ENV, [REQUEST], ["--only=mutations"]);
    expect(await promise).toBe(1);
    expect(lines.join("\n")).toContain(`"${REQUEST}" | no birth Cache_Entry | - | - | not written: record the births first`);
    expect(await snap(dir)).toEqual({});
  });

  it("--only=fonts exits 1 listing the accepted values, with no call and no directory changed", async () => {
    const ai = FakeAiProvider.throwing();
    const { promise, lines } = run(ai, ENV, [REQUEST], ["--only=fonts"]);
    expect(await promise).toBe(1);
    expect(lines.join("\n")).toContain("births, mutations, visual");
    expect(ai.calls).toHaveLength(0);
    expect(await readdir(dir)).toEqual([]);
  });

  it("with no argv the calls arrive as births, then mutations, then the visual request", async () => {
    const ai = new BirthThenMutationProvider([answer(buildableOutput)]);
    const { promise, lines } = run(ai, ENV, [REQUEST], []);
    expect(await promise, lines.join("\n")).toBe(0);

    // 1 birth, 3 Demo_Genomes + 1 birth genome, 1 visual.
    expect(ai.calls).toHaveLength(6);
    expect(ai.calls[0]?.requestContext).toContain(REQUEST);
    for (const call of ai.calls.slice(1, 5)) expect(call.requestContext.startsWith("Current genome:")).toBe(false);
    expect(ai.calls[5]?.requestContext.startsWith("Current genome:")).toBe(true);
    expect(ai.calls[5]?.requestContext).toContain(VISUAL_DEMO_REQUEST);
    const headers = lines.filter((l) => /^(births|mutations|visual):$/.test(l));
    expect(headers).toEqual(["births:", "mutations:", "visual:"]);
    expect(lines.at(-1)).toBe("Recorded births, mutations, visual: 0 problem(s).");
  });
});

describe("record-cache pieces recording", () => {
  const pieceDir = () => join(dir, "pieces");
  const run2 = (ai: AiProvider, argv: readonly string[] = ["--only=pieces"]) => {
    const lines: string[] = [];
    const promise = main(ENV, {
      ai,
      clock: fixedClock(NOW),
      outDir: dir,
      mutateOutDir: join(dir, "mutate"),
      visualOutDir: join(dir, "visual"),
      pieceOutDir: pieceDir(),
      argv,
      requests: [REQUEST],
      print: (line) => lines.push(line),
    });
    return { promise, lines };
  };
  const pieceOutput = (html: string) => answer({ name: "Sketch pad", html });

  it("writes exactly the birth and piece files with recordedWith and recordedAt for a not-yet answer", async () => {
    await writeFile(join(dir, "spending.json"), SENTINEL, "utf8");
    const before = await snap(dir);
    const ai = new FakeAiProvider([answer(notYetOutput), pieceOutput(PASSING_PIECE.html)]);
    const { promise, lines } = run2(ai);
    expect(await promise, lines.join("\n")).toBe(0);

    expect(ai.calls).toHaveLength(2);
    expect(ai.calls[0]?.requestContext).toContain(PIECE_DEMO_REQUEST);
    expect(Object.keys(await snap(dir)).sort()).toEqual(["sketch-pad.json", "spending.json"]);
    expect((await snap(dir))["spending.json"]).toBe(before["spending.json"]);
    expect(await readdir(pieceDir())).toEqual(["sketch-pad.json"]);

    const birth = CacheEntrySchema.parse(JSON.parse(await readFile(join(dir, "sketch-pad.json"), "utf8")));
    expect(birth.answer.classification).toBe("not yet");
    expect(birth.requests).toEqual([PIECE_DEMO_REQUEST]);
    expect(birth.recordedWith).toBe("test-primary");
    expect(birth.recordedAt).toBe(NOW.toISOString());
    const piece = PieceCacheEntrySchema.parse(JSON.parse(await readFile(join(pieceDir(), "sketch-pad.json"), "utf8")));
    expect(piece.requests).toEqual([PIECE_DEMO_REQUEST]);
    expect(piece.piece.recordedWith).toBe("test-primary");
    expect(piece.piece.recordedAt).toBe(NOW.toISOString());
    expect(lines.join("\n")).not.toContain(TEST_KEY);
  });

  it("writes nothing and exits 1 when the birth answer is buildable", async () => {
    const ai = new FakeAiProvider([answer(buildableOutput)]);
    const { promise, lines } = run2(ai);
    expect(await promise).toBe(1);
    expect(ai.calls).toHaveLength(1);
    expect(lines.join("\n")).toContain("not a not-yet answer");
    expect(await snap(dir)).toEqual({});
    expect(await snap(pieceDir())).toEqual({});
  });

  it("writes neither file when the piece is rejected after the repair", async () => {
    const bad = pieceOutput(REJECTED_PIECES["external-load"].html);
    const { promise, lines } = run2(new FakeAiProvider([answer(notYetOutput), bad, bad]));
    expect(await promise).toBe(1);
    expect(lines.join("\n")).toContain("piece_rejected");
    expect(await snap(dir)).toEqual({});
    expect(await snap(pieceDir())).toEqual({});
  });

  it("a default run makes no piece call and writes no piece file", async () => {
    const ai = new BirthThenMutationProvider([answer(buildableOutput)]);
    const { promise } = run2(ai, []);
    expect(await promise).toBe(0);
    expect(ai.calls.some((c) => c.requestContext.includes(PIECE_DEMO_REQUEST))).toBe(false);
    expect(await snap(pieceDir())).toEqual({});
  });
});

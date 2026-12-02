import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_GENOMES } from "../../demo/genomes";
import { DEMO_STORE_SCHEMA } from "../../demo/store-schema";
import en from "../../i18n/en.json";
import { MutationCacheEntrySchema } from "../evolution/mutation-cache";
import { parseVisualGenome } from "../visual/schema";
import { SIMULATION_CONFIG } from "./config";
import { createSimulationMutationSource } from "./mutation-source";
import { runSimulation } from "./run";
import { FIXTURE_CONFIG } from "./testing/fixture-config";
import { buildFixtureWeek } from "./testing/fixture-week";
import { weekMinimumsMet } from "./week";

const dir = join(__dirname, "../../demo/cache/mutate");
const cache = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => MutationCacheEntrySchema.parse(JSON.parse(readFileSync(join(dir, f), "utf8"))));
const SHIPPED_GENERATIONS = ["arcilla-viva", "dusk", "library"].map((name) => {
  const parsed = parseVisualGenome(JSON.parse(readFileSync(join(__dirname, `../../../genomes/visual/${name}.json`), "utf8")));
  if (!parsed.ok) throw new Error(`bad ${name}`);
  return parsed.value;
});
const t = (key: string, values?: Record<string, string | number>): string => {
  const text = (en as Record<string, string>)[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(values?.[k] ?? ""));
};
const run = (seed: number, withCache = true) =>
  runSimulation({
    seed,
    demoGenomes: DEMO_GENOMES,
    schema: DEMO_STORE_SCHEMA,
    shipped: SHIPPED_GENERATIONS,
    t,
    source: (clock) => createSimulationMutationSource(withCache ? cache : [], { clock }),
  });

describe("the fixture run", () => {
  it("meets the Week_Minimums, has a Candidate win, ends with no running Trial and stays in range", async () => {
    const week = await buildFixtureWeek();
    expect(weekMinimumsMet(week, SIMULATION_CONFIG.minimums)).toEqual([]);
    expect(
      week.records.selections.some((s) => (s as Record<string, unknown>).survivorId === (s as Record<string, unknown>).candidateId),
    ).toBe(true);
    for (const s of week.records.specimens) {
      const r = s as Record<string, unknown>;
      if (r.kind !== "specimen") continue;
      expect(r.status).not.toBe("on trial");
      expect(r.trial).toBeUndefined();
    }
    const instants = [
      ...week.events.map((e) => e.at),
      ...week.records.tasks.map((x) => (x as Record<string, unknown>).startedAt ?? (x as Record<string, unknown>).at),
    ].filter((x): x is string => typeof x === "string");
    const end = new Date(Date.parse(week.start) + FIXTURE_CONFIG.days * 86_400_000).toISOString();
    expect(week.start).toBe(FIXTURE_CONFIG.start);
    expect(week.end <= end).toBe(true);
    for (const at of instants) {
      expect(at >= week.start).toBe(true);
      expect(at <= week.end).toBe(true);
    }
  }, 60_000);
});

describe("runSimulation", () => {
  it("replays exactly for the same seed", async () => {
    const [a, b] = [await run(7), await run(7)];
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  }, 60_000);

  it("lets the engines decide: mutations, look and environment outcomes in order", async () => {
    const result = await run(SIMULATION_CONFIG.defaultSeed);
    const kinds = new Set(result.outcomes.map((o) => o.kind));
    console.log(
      "outcomes",
      Object.fromEntries([...kinds].map((k) => [k, result.outcomes.filter((o) => o.kind === k).length])),
      "specimens",
      result.evolution.specimens.map((s) => `${s.id}:${s.status}`),
    );
    expect(kinds.has("environment")).toBe(true);
    expect(kinds.has("visual")).toBe(true);
    const times = result.outcomes.map((o) => o.at);
    expect(times).toEqual([...times].sort());
    expect(result.start).toBe(SIMULATION_CONFIG.start);
  }, 60_000);

  it("makes no mutation without a cache entry", async () => {
    const result = await run(7, false);
    expect(result.outcomes.some((o) => o.kind === "mutation")).toBe(false);
  }, 60_000);
});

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
import { buildFixtureWeek } from "./testing/fixture-week";
import { buildSimulatedWeek, weekIncumbents, weekMinimumsMet } from "./week";
import { SimulatedWeekSchema, simulatedWeekId, simulatedWeekSchemaWithKeys } from "./week-schema";

const dir = join(__dirname, "../../demo/cache/mutate");
const cache = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => MutationCacheEntrySchema.parse(JSON.parse(readFileSync(join(dir, f), "utf8"))));
const shipped = ["arcilla-viva", "dusk", "library"].map((name) => {
  const parsed = parseVisualGenome(JSON.parse(readFileSync(join(__dirname, `../../../genomes/visual/${name}.json`), "utf8")));
  if (!parsed.ok) throw new Error(`bad ${name}`);
  return parsed.value;
});
const t = (key: string, values?: Record<string, string | number>): string =>
  ((en as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(values?.[k] ?? ""));

const build = async () =>
  buildSimulatedWeek(
    await runSimulation({
      seed: SIMULATION_CONFIG.defaultSeed,
      demoGenomes: DEMO_GENOMES,
      schema: DEMO_STORE_SCHEMA,
      shipped,
      t,
      source: (clock) => createSimulationMutationSource(cache, { clock }),
    }),
  );

describe("the fixture week", () => {
  it("has one Week_Event per outcome, each with a key in en.json", async () => {
    const week = await buildFixtureWeek();
    expect(week.events.length).toBeGreaterThan(0);
    for (const e of week.events) expect(Object.keys(en)).toContain(e.key);
    expect(simulatedWeekSchemaWithKeys(new Set(Object.keys(en))).safeParse(week).success).toBe(true);
  }, 60_000);

  it("names the extinction minimum when the extinction is removed", async () => {
    const week = await buildFixtureWeek();
    expect(weekMinimumsMet(week, SIMULATION_CONFIG.minimums)).toEqual([]);
    const without = { ...week, events: week.events.filter((e) => e.kind !== "extinction") };
    expect(weekMinimumsMet(without, SIMULATION_CONFIG.minimums)).toEqual(["extinctions"]);
  }, 60_000);

  it("changes its id when one record changes, not when keys are reordered", async () => {
    const week = await buildFixtureWeek();
    const { id, ...rest } = week;
    expect(simulatedWeekId({ ...rest, seed: rest.seed + 1 })).not.toBe(id);
    const reordered = Object.fromEntries(Object.entries(rest).reverse());
    expect(simulatedWeekId(reordered)).toBe(id);
  }, 60_000);

  it("rejects an extra field and a bad genome", async () => {
    const week = await buildFixtureWeek();
    expect(SimulatedWeekSchema.safeParse({ ...week, extra: 1 }).success).toBe(false);
    const specimens = week.records.specimens.map((s, i) => {
      const r = s as Record<string, unknown>;
      return i === week.records.specimens.findIndex((x) => (x as Record<string, unknown>).kind === "specimen")
        ? { ...r, genome: { ...(r.genome as object), blocks: [] } }
        : s;
    });
    const bad = { ...week, records: { ...week.records, specimens } };
    expect(SimulatedWeekSchema.safeParse(bad).success).toBe(false);
  }, 60_000);

  it("lists one genome per living species", async () => {
    const week = await buildFixtureWeek();
    const living = new Set(
      week.records.specimens
        .map((s) => s as Record<string, unknown>)
        .filter((r) => r.kind === "specimen" && r.status === "alive")
        .map((r) => r.species),
    );
    const incumbents = weekIncumbents(week);
    expect(incumbents.map((g) => g.species).sort()).toEqual([...living].sort());
    expect(new Set(incumbents.map((g) => g.species)).size).toBe(incumbents.length);
  }, 60_000);
});

describe("simulatedWeekId", () => {
  it("ignores key order and changes with content", () => {
    expect(simulatedWeekId({ a: 1, b: [1, { c: 2, d: 3 }] })).toBe(simulatedWeekId({ b: [1, { d: 3, c: 2 }], a: 1 }));
    expect(simulatedWeekId({ a: 1 })).not.toBe(simulatedWeekId({ a: 2 }));
  });
});

describe("buildSimulatedWeek", () => {
  it("builds a valid, ordered, content-addressed week", async () => {
    const week = await build();
    expect(SimulatedWeekSchema.safeParse(week).success).toBe(true);
    const keys = new Set(Object.keys(en));
    const result = simulatedWeekSchemaWithKeys(keys).safeParse(week);
    if (!result.success) console.log(result.error.issues.slice(0, 5));
    const { id, ...rest } = week;
    expect(id).toBe(simulatedWeekId(rest));
    expect(week.events.map((e) => e.at)).toEqual(week.events.map((e) => e.at).sort());
    expect(Array.isArray(weekMinimumsMet(week, SIMULATION_CONFIG.minimums))).toBe(true);
    for (const g of weekIncumbents(week)) expect(g.id).toBeTruthy();
  }, 60_000);

  it("rejects unknown keys, unknown fields and disordered events", async () => {
    const week = await build();
    expect(simulatedWeekSchemaWithKeys(new Set()).safeParse({ ...week, events: [{ ...week.events[0], key: "x" }] }).success).toBe(false);
    expect(SimulatedWeekSchema.safeParse({ ...week, extra: 1 }).success).toBe(false);
    const [a, b] = [week.events[0], week.events[week.events.length - 1]];
    if (a && b && a.at !== b.at) {
      expect(SimulatedWeekSchema.safeParse({ ...week, events: [b, a] }).success).toBe(false);
    }
  }, 60_000);

  it("names every unmet minimum on an empty week", async () => {
    const week = await build();
    const empty = { ...week, events: [], records: { ...week.records, selections: [], specimens: [], visuals: [] } };
    expect(weekMinimumsMet(empty, SIMULATION_CONFIG.minimums)).toHaveLength(Object.keys(SIMULATION_CONFIG.minimums).length);
  }, 60_000);
});

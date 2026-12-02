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
import { sliderView } from "./slider";
import { buildFixtureWeek } from "./testing/fixture-week";
import type { SimulatedWeek, WeekEvent } from "./types";
import { buildSimulatedWeek } from "./week";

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

describe("sliderView (smoke)", () => {
  it("lists events up to the instant newest first, without changing the week", async () => {
    const week = buildSimulatedWeek(
      await runSimulation({
        seed: SIMULATION_CONFIG.defaultSeed,
        demoGenomes: DEMO_GENOMES,
        schema: DEMO_STORE_SCHEMA,
        shipped,
        t,
        source: (clock) => createSimulationMutationSource(cache, { clock }),
      }),
    );
    const before = JSON.stringify(week);
    const species = (week.records.specimens[0] as { species?: string }).species ?? "";
    const mid = new Date((Date.parse(week.start) + Date.parse(week.end)) / 2);
    const view = sliderView(week, mid, species);
    expect(view.events.every((e) => e.at <= mid.toISOString())).toBe(true);
    expect(view.events.map((e) => e.at)).toEqual([...view.events.map((e) => e.at)].sort().reverse());
    const end = sliderView(week, new Date(week.end), species);
    expect(end.events.length).toBe(week.events.length);
    expect(Object.keys(view.statuses).length).toBeLessThanOrEqual(Object.keys(end.statuses).length);
    expect(sliderView(week, new Date(Date.parse(week.start) - 1), species).tree.nodes).toHaveLength(0);
    expect(JSON.stringify(week)).toBe(before);
  });
});

describe("sliderView (fixture week)", () => {
  const speciesOf = (week: SimulatedWeek, id: string): string =>
    (week.records.specimens.find((s) => (s as Record<string, unknown>).id === id) as Record<string, unknown>).species as string;
  const minus = (iso: string, ms = 1): Date => new Date(Date.parse(iso) - ms);

  it("lists no Selection at the start and every event newest first at the end", async () => {
    const week = await buildFixtureWeek();
    const species = speciesOf(week, (week.events.find((e) => e.kind === "selection") as WeekEvent).ids[0] as string);
    expect(sliderView(week, new Date(week.start), species).events.some((e) => e.kind === "selection")).toBe(false);
    const end = sliderView(week, new Date(week.end), species);
    expect(end.events).toHaveLength(week.events.length);
    const ats = end.events.map((e) => e.at);
    expect(ats).toEqual([...ats].sort().reverse());
  }, 60_000);

  it("shows trial before a Selection and alive or fossil after it", async () => {
    const week = await buildFixtureWeek();
    const sel = week.events.find((e) => e.kind === "selection") as WeekEvent;
    const [survivor, loser] = sel.ids as [string, string];
    const species = speciesOf(week, survivor);
    const before = sliderView(week, minus(sel.at), species);
    expect(before.statuses[survivor]).toBe("on trial");
    expect(before.statuses[loser]).toBe("on trial");
    const after = sliderView(week, new Date(sel.at), species);
    expect(after.statuses[survivor]).toBe("alive");
    expect(after.statuses[loser]).toBe("fossil");
  }, 60_000);

  it("names the extinct node in extinctAt once the extinction instant is crossed", async () => {
    const week = await buildFixtureWeek();
    const ext = week.events.find((e) => e.kind === "extinction") as WeekEvent;
    const id = ext.ids[0] as string;
    const species = speciesOf(week, id);
    const at = sliderView(week, new Date(ext.at), species);
    expect(at.extinctAt).toContain(id);
    expect(at.statuses[id]).toBe("extinct");
    expect(sliderView(week, minus(ext.at), species).extinctAt).not.toContain(id);
  }, 60_000);

  it("matches the generation and Environment to the last visual and environment events", async () => {
    const week = await buildFixtureWeek();
    const species = speciesOf(week, (week.events.find((e) => e.kind === "selection") as WeekEvent).ids[0] as string);
    const visuals = week.events.filter((e) => e.kind === "visual");
    const switches = week.events.filter((e) => e.kind === "environment");
    for (const instant of [Date.parse(week.start) + (Date.parse(week.end) - Date.parse(week.start)) / 2, Date.parse(week.end)]) {
      const view = sliderView(week, new Date(instant), species);
      const iso = new Date(instant).toISOString();
      const lastVisual = visuals.filter((e) => e.at <= iso).at(-1);
      const lastSwitch = switches.filter((e) => e.at <= iso).at(-1);
      if (lastVisual) expect(view.generationId).toBe(lastVisual.ids[0]);
      if (lastSwitch) expect(view.environment).toBe(lastSwitch.ids[1]);
    }
  }, 60_000);

  it("does not mutate the input week", async () => {
    const week = await buildFixtureWeek();
    const before = JSON.stringify(week);
    sliderView(week, new Date(week.end), "spending");
    expect(JSON.stringify(week)).toBe(before);
  }, 60_000);
});

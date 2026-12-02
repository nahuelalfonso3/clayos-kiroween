import { beforeAll, describe, expect, it } from "vitest";
import { buildFixtureWeek } from "../../core/simulation/testing/fixture-week";
import { SimulatedWeekSchema, type ParsedSimulatedWeek } from "../../core/simulation/week-schema";
import { DEMO_PROFILE_ID, createInMemoryStore } from "../../core/store";
import { defineShellCollections } from "../profile/shell-collections";
import { BUNDLED_WEEK } from "./bundled-week";
import { DEMO_WEEK_COLLECTION, isWeekSeeded, loadWeekIntoProfile } from "./week-seed";

const NOW = new Date("2027-01-10T12:00:00.000Z");

describe("loadWeekIntoProfile (smoke)", () => {
  it("shifts the week to end before now, seeds once, and refuses other profiles", async () => {
    const { store } = createInMemoryStore();
    const first = await loadWeekIntoProfile({ store, profileId: DEMO_PROFILE_ID, week: BUNDLED_WEEK, now: NOW });
    expect(first.loaded).toBe(true);
    const seed = await store.read(DEMO_PROFILE_ID, DEMO_WEEK_COLLECTION);
    expect(isWeekSeeded(seed, BUNDLED_WEEK.id)).toBe(true);

    const tasks = await store.read(DEMO_PROFILE_ID, "tasks");
    const latest = Math.max(...tasks.map((t) => Date.parse(t["startedAt"] as string)));
    expect(latest).toBeLessThanOrEqual(NOW.getTime());

    const second = await loadWeekIntoProfile({ store, profileId: DEMO_PROFILE_ID, week: BUNDLED_WEEK, now: NOW });
    expect(second.loaded).toBe(false);

    const own = await loadWeekIntoProfile({ store, profileId: "own-x", week: BUNDLED_WEEK, now: NOW });
    expect(own.loaded).toBe(false);
    expect(await store.read("own-x", "tasks")).toEqual([]);
  });
});

const DAY = 86_400_000;
const COLLECTIONS = ["specimens", "tasks", "selections", "visuals", "look-signals", "environment", "environment-use"] as const;

let week: ParsedSimulatedWeek;
beforeAll(async () => {
  week = SimulatedWeekSchema.parse(JSON.parse(JSON.stringify(await buildFixtureWeek())));
});

const expectedCount = (w: ParsedSimulatedWeek, name: string): number => {
  const r = w.records;
  const map: Record<string, number> = {
    specimens: r.specimens.length,
    tasks: r.tasks.length,
    selections: r.selections.length,
    visuals: r.visuals.length,
    "look-signals": r.lookSignals.length,
    environment: 1,
    "environment-use": r.environmentUse.length,
  };
  return map[name] as number;
};

describe("loadWeekIntoProfile", () => {
  it("first load replaces the seven Collections and writes one Week_Seed", async () => {
    const { store } = createInMemoryStore();
    defineShellCollections(store, DEMO_PROFILE_ID);
    await store.put(DEMO_PROFILE_ID, "tasks", { id: "stale" });
    const res = await loadWeekIntoProfile({ store, profileId: DEMO_PROFILE_ID, week, now: NOW });
    expect(res.loaded).toBe(true);
    for (const name of COLLECTIONS) {
      expect((await store.read(DEMO_PROFILE_ID, name)).length).toBe(expectedCount(week, name));
    }
    expect((await store.read(DEMO_PROFILE_ID, "tasks")).some((t) => t.id === "stale")).toBe(false);
    const seeds = await store.read(DEMO_PROFILE_ID, DEMO_WEEK_COLLECTION);
    expect(seeds).toHaveLength(1);
    expect(seeds[0]?.["weekId"]).toBe(week.id);
  });

  it("a second load is a no-op", async () => {
    const { store } = createInMemoryStore();
    await loadWeekIntoProfile({ store, profileId: DEMO_PROFILE_ID, week, now: NOW });
    const before = JSON.stringify(await Promise.all(COLLECTIONS.map((c) => store.read(DEMO_PROFILE_ID, c))));
    const res = await loadWeekIntoProfile({ store, profileId: DEMO_PROFILE_ID, week, now: new Date(NOW.getTime() + 5 * DAY) });
    expect(res.loaded).toBe(false);
    const after = JSON.stringify(await Promise.all(COLLECTIONS.map((c) => store.read(DEMO_PROFILE_ID, c))));
    expect(after).toBe(before);
    expect(await store.read(DEMO_PROFILE_ID, DEMO_WEEK_COLLECTION)).toHaveLength(1);
  });

  it("a different week id replaces the records again", async () => {
    const { store } = createInMemoryStore();
    await loadWeekIntoProfile({ store, profileId: DEMO_PROFILE_ID, week, now: NOW });
    const other: ParsedSimulatedWeek = {
      ...week,
      id: `${week.id}-other`,
      records: { ...week.records, tasks: week.records.tasks.slice(0, 1) },
    };
    const res = await loadWeekIntoProfile({ store, profileId: DEMO_PROFILE_ID, week: other, now: NOW });
    expect(res.loaded).toBe(true);
    expect(await store.read(DEMO_PROFILE_ID, "tasks")).toHaveLength(1);
    const seeds = await store.read(DEMO_PROFILE_ID, DEMO_WEEK_COLLECTION);
    expect(seeds.map((s) => s["weekId"])).toContain(other.id);
  });

  it("moves every instant by the same whole number of days and ends within 24 hours before now", async () => {
    const { store } = createInMemoryStore();
    const now = new Date("2027-03-01T08:30:00.000Z");
    const { shiftDays } = await loadWeekIntoProfile({ store, profileId: DEMO_PROFILE_ID, week, now });
    expect(Number.isInteger(shiftDays)).toBe(true);
    expect(shiftDays).toBeGreaterThan(0);
    const end = Date.parse(week.end) + shiftDays * DAY;
    expect(end).toBeLessThanOrEqual(now.getTime());
    expect(now.getTime() - end).toBeLessThan(DAY);

    const tasks = await store.read(DEMO_PROFILE_ID, "tasks");
    expect(tasks).toHaveLength(week.records.tasks.length);
    for (const original of week.records.tasks) {
      const moved = tasks.find((t) => t.id === original.id);
      expect(moved).toBeDefined();
      for (const key of ["startedAt", "endedAt"]) {
        const o = (original as Record<string, unknown>)[key];
        if (typeof o === "string") {
          expect(Date.parse(moved?.[key] as string) - Date.parse(o)).toBe(shiftDays * DAY);
        }
      }
    }
  });

  it("writes nothing for an Own_Profile id", async () => {
    const { store } = createInMemoryStore();
    const res = await loadWeekIntoProfile({ store, profileId: "own-0123456789abcdef", week, now: NOW });
    expect(res.loaded).toBe(false);
    for (const name of [...COLLECTIONS, DEMO_WEEK_COLLECTION]) {
      expect(await store.read("own-0123456789abcdef", name)).toEqual([]);
    }
  });
});

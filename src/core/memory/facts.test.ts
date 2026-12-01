import { describe, expect, it } from "vitest";
import { listFacts } from "./facts";
import { buildProfile, OPTIONS } from "./testing/profile-fixture";

const byId = (id: string) => {
  const fact = listFacts(buildProfile(), OPTIONS).find((f) => f.id === id);
  expect(fact, id).toBeDefined();
  return fact!;
};

describe("listFacts (Requirements 8.5, 8.6)", () => {
  it("yields every Fact_Kind from one Profile", () => {
    const kinds = new Set(listFacts(buildProfile(), OPTIONS).map((f) => f.kind));
    expect([...kinds].sort()).toEqual(["app-habit", "fitness-pattern", "look-habit", "look-proposal", "look-signal"]);
  });

  it("gives each fact its source and the instant of its newest Evidence", () => {
    expect(byId("app-habit:workout:morning")).toMatchObject({
      source: "learned",
      date: "2026-11-24T08:30:00.000Z",
    });
    expect(byId("app-rule:spending")).toMatchObject({ source: "set-by-you", date: "2026-11-24T07:00:00.000Z" });
    expect(byId("look-habit:home")).toMatchObject({ source: "learned", date: "2026-11-24T23:00:00.000Z" });
    expect(byId("look-habit:study")).toMatchObject({ source: "set-by-you", date: "2026-11-24T15:00:00.000Z" });
    expect(byId("look-signal:sig-1")).toMatchObject({
      source: "you-changed-look",
      date: "2026-11-24T22:00:00.000Z",
    });
    expect(byId("look-proposal:proposal:night-dimming@2026-11-24T23:00:00.000Z")).toMatchObject({
      source: "i-changed-look",
      date: "2026-11-24T23:00:00.000Z",
    });
    expect(byId("fitness-pattern:spending")).toMatchObject({
      source: "from-use-of-app",
      date: "2026-11-25T09:00:00.000Z",
    });
  });

  it("still lists an App_Habit whose species has an App_Rule", () => {
    const facts = listFacts(buildProfile(), OPTIONS);
    expect(facts.some((f) => f.id === "app-rule:spending")).toBe(true);
    expect(facts.some((f) => f.id === "app-habit:spending:night")).toBe(true);
  });

  it("gives deep-equal facts for the same records twice", () => {
    expect(listFacts(buildProfile(), OPTIONS)).toEqual(listFacts(buildProfile(), OPTIONS));
  });
});

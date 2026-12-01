import { describe, expect, it } from "vitest";
import { appHabits, featuredApps, type EnvironmentUse } from "./featured";
import type { AppRule, EnvironmentId } from "./types";

const NOW = new Date("2026-11-24T12:00:00Z");
const TZ = "UTC";

const use = (species: string, environment: EnvironmentId, day: string, count = 1): EnvironmentUse => ({
  species,
  environment,
  day,
  count,
  lastAt: `${day}T10:00:00Z`,
});

const app = (species: string, environments: string[] = []) => ({ species, environments });

const base = {
  environment: "morning" as EnvironmentId,
  uses: [] as EnvironmentUse[],
  rules: {} as Record<string, AppRule>,
  installed: [] as { species: string; environments: string[] }[],
  now: NOW,
  timeZone: TZ,
};

describe("appHabits", () => {
  it("needs 3 Tasks: 2 give no habit and 3 do", () => {
    expect(appHabits([use("a", "morning", "2026-11-24", 2)], NOW, TZ).has("a")).toBe(false);
    expect(appHabits([use("a", "morning", "2026-11-24", 3)], NOW, TZ).get("a")?.has("morning")).toBe(true);
  });

  it("counts Tasks across days", () => {
    const uses = [use("a", "study", "2026-11-22"), use("a", "study", "2026-11-23"), use("a", "study", "2026-11-24")];
    expect(appHabits(uses, NOW, TZ).get("a")?.has("study")).toBe(true);
  });

  it("drops a use 14 local days ago and keeps one 13 days ago", () => {
    expect(appHabits([use("a", "night", "2026-11-10", 3)], NOW, TZ).has("a")).toBe(false);
    expect(appHabits([use("a", "night", "2026-11-11", 3)], NOW, TZ).has("a")).toBe(true);
  });

  it("never makes an Everyday habit", () => {
    expect(appHabits([use("a", "everyday", "2026-11-24", 9)], NOW, TZ).has("a")).toBe(false);
  });
});

describe("featuredApps", () => {
  it("returns [] for Everyday", () => {
    const input = {
      ...base,
      environment: "everyday" as const,
      installed: [app("a", ["everyday"])],
      rules: { a: { environment: "morning", setAt: "2026-11-20T00:00:00Z" } as AppRule },
    };
    expect(featuredApps(input)).toEqual([]);
  });

  it("orders App_Rule, then App_Habit, then environments", () => {
    const result = featuredApps({
      ...base,
      installed: [app("declared", ["morning"]), app("habit"), app("ruled")],
      uses: [use("habit", "morning", "2026-11-24", 3)],
      rules: { ruled: { environment: "morning", setAt: "2026-11-20T00:00:00Z" } },
    });
    expect(result).toEqual(["ruled", "habit", "declared"]);
  });

  it("excludes an app whose App_Rule is none or another Environment", () => {
    const result = featuredApps({
      ...base,
      installed: [app("a", ["morning"]), app("b", ["morning"]), app("c", ["morning"])],
      uses: [use("a", "morning", "2026-11-24", 5), use("b", "morning", "2026-11-24", 5)],
      rules: {
        a: { environment: "none", setAt: "2026-11-20T00:00:00Z" },
        b: { environment: "night", setAt: "2026-11-20T00:00:00Z" },
      },
    });
    expect(result).toEqual(["c"]);
  });

  it('features "any" nowhere', () => {
    for (const environment of ["morning", "study", "night"] as const) {
      expect(featuredApps({ ...base, environment, installed: [app("a", ["any"])] })).toEqual([]);
    }
  });

  it("follows Installed_Apps order on ties", () => {
    const installed = [app("x", ["morning"]), app("y", ["morning"]), app("z", ["morning"])];
    expect(featuredApps({ ...base, installed })).toEqual(["x", "y", "z"]);
    expect(featuredApps({ ...base, installed: [...installed].reverse() })).toEqual(["z", "y", "x"]);
  });

  it("orders a group by the 14-day count before Installed_Apps order", () => {
    const result = featuredApps({
      ...base,
      installed: [app("a"), app("b")],
      uses: [use("a", "morning", "2026-11-24", 3), use("b", "morning", "2026-11-24", 6)],
    });
    expect(result).toEqual(["b", "a"]);
  });
});

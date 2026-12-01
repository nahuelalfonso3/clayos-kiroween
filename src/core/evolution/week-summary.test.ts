import { describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { ShareJsonSchema, shareJson, shareText, weekSummary, type WeekSummaryInput } from "./week-summary";

const TZ = "Europe/Madrid";
// Monday 2026-11-23 to Sunday 2026-11-29 in Madrid (UTC+1).
const NOW = new Date("2026-11-25T10:00:00Z");

const base = (over: Partial<WeekSummaryInput> = {}): WeekSummaryInput => ({
  specimens: [],
  tasks: [],
  selections: [],
  unborn: [],
  weeklyTimeRecoveredMs: 0,
  now: NOW,
  timeZone: TZ,
  ...over,
});

const task = (species: string, durationMs: number, startedAt = "2026-11-24T09:00:00Z") => ({
  species,
  startedAt,
  durationMs,
  outcome: "finished" as const,
});

describe("weekSummary", () => {
  it("spans Monday to Sunday by local date", () => {
    const s = weekSummary(base());
    expect(s.weekStart).toBe("2026-11-23");
    expect(s.weekEnd).toBe("2026-11-29");
  });

  it("includes Monday 00:00 and Sunday 23:59 local time and excludes the next Monday 00:00", () => {
    const s = weekSummary(
      base({
        selections: [
          { at: "2026-11-22T22:59:00Z" }, // Sunday 23:59 before: out
          { at: "2026-11-22T23:00:00Z" }, // Monday 00:00: in
          { at: "2026-11-29T22:59:00Z" }, // Sunday 23:59: in
          { at: "2026-11-29T23:00:00Z" }, // next Monday 00:00: out
        ],
      }),
    );
    expect(s.selections).toBe(2);
  });

  it("takes the median of per-app minutes: middle value for odd counts, mean of the middle two for even", () => {
    const odd = weekSummary(base({ tasks: [task("a", 60_000), task("b", 120_000), task("c", 360_000)] }));
    expect(odd.medianMinutesPerApp).toBe(2);
    const even = weekSummary(base({ tasks: [task("a", 60_000), task("b", 120_000)] }));
    expect(even.medianMinutesPerApp).toBe(1.5);
  });

  it("rounds the median to one decimal", () => {
    expect(weekSummary(base({ tasks: [task("a", 100_000)] })).medianMinutesPerApp).toBe(1.7);
  });

  it("gives 0 for the median when there are no apps", () => {
    expect(weekSummary(base()).medianMinutesPerApp).toBe(0);
  });

  it("gives 0 minutes for a negative Weekly_Time_Recovered", () => {
    const s = weekSummary(base({ weeklyTimeRecoveredMs: -5_000 }));
    expect(s.timeRecoveredMinutes).toBe(0);
    expect(s.timeRecoveredIsEstimate).toBe(true);
  });
});

describe("shareText and shareJson", () => {
  const t = createTranslator(en as Record<string, string>);
  const summary = weekSummary(base({ weeklyTimeRecoveredMs: 12 * 60_000 + 30_000 }));

  it("quotes the time given back as an estimate", () => {
    expect(shareText(summary, t, "en")).toContain("~12 min given back (estimate)");
  });

  it("writes JSON that the schema accepts, and the schema rejects an extra field", () => {
    const parsed = JSON.parse(shareJson(summary));
    expect(ShareJsonSchema.safeParse(parsed).success).toBe(true);
    expect(parsed.format).toBe(1);
    expect(ShareJsonSchema.safeParse({ ...parsed, extra: "x" }).success).toBe(false);
  });
});

describe("weekSummary births (polish)", () => {
  it("counts a species by when its genome was born, not when its specimen entered the store", () => {
    const summary = weekSummary({
      specimens: [
        { species: "spending", enteredAt: "2026-12-02T09:00:00Z", genome: { born: "2026-11-23T08:00:00Z" } },
        { species: "fresh", enteredAt: "2026-12-02T09:00:00Z", genome: { born: "2026-12-02T09:00:00Z" } },
      ],
      tasks: [],
      selections: [],
      unborn: [],
      weeklyTimeRecoveredMs: 0,
      now: new Date("2026-12-03T12:00:00Z"),
      timeZone: "UTC",
    });
    expect(summary.appsCreated).toBe(1);
  });
});

import { describe, expect, it } from "vitest";
import { shiftInstant, weekShift } from "./week-shift";

// Unit tests for the Week_Shift (clayos-judges Requirements 12.4, 1.5).

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const SIMULATION_TIME_ZONE = "America/Argentina/Buenos_Aires";

/** Local clock time ("HH:MM:SS") of an instant in the Simulation_Time_Zone. */
function localTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: SIMULATION_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

describe("weekShift", () => {
  const now = new Date("2026-11-30T12:00:00.000Z");

  it("shifts by 3 a week that ended 3 days and 5 hours before now", () => {
    const weekEnd = new Date(now.getTime() - (3 * DAY_MS + 5 * HOUR_MS));
    const days = weekShift(weekEnd, now);
    expect(days).toBe(3);
    const shiftedEnd = new Date(shiftInstant(weekEnd.toISOString(), days)).getTime();
    expect(shiftedEnd).toBeLessThanOrEqual(now.getTime());
    expect(shiftedEnd).toBeGreaterThan(now.getTime() - DAY_MS);
  });

  it("shifts by 0 a week that ends after now", () => {
    const weekEnd = new Date(now.getTime() + 2 * DAY_MS);
    expect(weekShift(weekEnd, now)).toBe(0);
  });

  it("shifts by 0 a week that ends exactly now", () => {
    expect(weekShift(now, now)).toBe(0);
  });
});

describe("shiftInstant", () => {
  // The implementation adds fixed milliseconds and does not handle DST zones.
  // America/Argentina/Buenos_Aires has no DST, so fixed-ms shifting keeps local time.
  it("keeps the local time of day in the Simulation_Time_Zone", () => {
    const iso = "2026-03-02T09:30:15.000Z";
    for (const days of [0, 1, 3, 7, 200]) {
      expect(localTime(shiftInstant(iso, days))).toBe(localTime(iso));
    }
  });

  it("returns an ISO 8601 UTC string", () => {
    expect(shiftInstant("2026-03-02T09:30:15.000Z", 1)).toBe("2026-03-03T09:30:15.000Z");
  });

  it("moves every instant by the same amount", () => {
    const instants = ["2026-03-02T00:00:00.000Z", "2026-03-04T17:45:10.000Z", "2026-03-08T23:59:59.000Z"];
    const days = 5;
    for (const iso of instants) {
      const delta = new Date(shiftInstant(iso, days)).getTime() - new Date(iso).getTime();
      expect(delta).toBe(days * DAY_MS);
    }
  });
});

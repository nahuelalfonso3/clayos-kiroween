import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  isValidTimeZone,
  localDateKey,
  localMinutes,
  localParts,
  localTimeLabel,
  mondayOf,
  zonedToInstant,
} from "./local-time";

describe("localParts and localTimeLabel", () => {
  const morning = new Date("2026-12-03T06:00:00Z"); // a Thursday

  it("reads the same instant in UTC, Europe/Madrid and Asia/Kolkata", () => {
    expect(localParts(morning, "UTC")).toMatchObject({ year: 2026, month: 12, day: 3, hour: 6, minute: 0, weekday: 4 });
    expect(localParts(morning, "Europe/Madrid")).toMatchObject({ day: 3, hour: 7, minute: 0 });
    expect(localParts(morning, "Asia/Kolkata")).toMatchObject({ day: 3, hour: 11, minute: 30 });
  });

  it("labels time in 24 hours with no leading zero on the hour", () => {
    expect(localTimeLabel(morning, "UTC")).toBe("6:00");
    expect(localTimeLabel(morning, "Europe/Madrid")).toBe("7:00");
    expect(localTimeLabel(new Date("2026-12-03T15:35:00Z"), "Asia/Kolkata")).toBe("21:05");
    expect(localTimeLabel(new Date("2026-12-03T00:05:00Z"), "UTC")).toBe("0:05");
  });

  it("gives the local date key and minutes since midnight", () => {
    const late = new Date("2026-12-03T23:30:00Z");
    expect(localDateKey(late, "UTC")).toBe("2026-12-03");
    expect(localDateKey(late, "Europe/Madrid")).toBe("2026-12-04");
    expect(localMinutes(morning, "Europe/Madrid")).toBe(420);
  });
});

describe("mondayOf", () => {
  it("moves a Sunday back to the Monday before it", () => {
    expect(mondayOf("2026-12-06")).toBe("2026-11-30");
  });

  it("keeps a Monday", () => {
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
  });
});

describe("addLocalDays", () => {
  it("crosses a month end and a year end", () => {
    expect(addLocalDays("2026-01-30", 3)).toBe("2026-02-02");
    expect(addLocalDays("2026-12-30", 3)).toBe("2027-01-02");
  });

  it("goes back with a negative number", () => {
    expect(addLocalDays("2027-01-02", -3)).toBe("2026-12-30");
  });
});

describe("zonedToInstant", () => {
  const nine = (month: number, day: number) => ({ year: 2026, month, day, hour: 9, minute: 0, second: 0 });

  it("gives 09:00 in Europe/Madrid before and after the October DST change", () => {
    expect(zonedToInstant(nine(10, 24), "Europe/Madrid").toISOString()).toBe("2026-10-24T07:00:00.000Z");
    expect(zonedToInstant(nine(10, 26), "Europe/Madrid").toISOString()).toBe("2026-10-26T08:00:00.000Z");
  });

  it("puts a wall time inside the March gap one hour later", () => {
    const instant = zonedToInstant({ year: 2026, month: 3, day: 29, hour: 2, minute: 30, second: 0 }, "Europe/Madrid");
    expect(localTimeLabel(instant, "Europe/Madrid")).toBe("3:30");
  });
});

describe("isValidTimeZone", () => {
  it("accepts IANA names and rejects anything else", () => {
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("Pacific Standard Time")).toBe(false);
  });
});

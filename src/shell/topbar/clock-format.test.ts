import { describe, expect, it } from "vitest";
import { formatDate, formatTime, minuteKey } from "./clock-format";

const TZ = "UTC";

describe("clock-format (Requirements 6.4, 6.5)", () => {
  it("formats 24-hour time without a leading zero on the hour", () => {
    expect(formatTime(new Date("2025-11-27T07:42:00Z"), TZ)).toBe("7:42");
    expect(formatTime(new Date("2025-11-27T21:05:00Z"), TZ)).toBe("21:05");
    expect(formatTime(new Date("2025-11-27T00:09:00Z"), TZ)).toBe("0:09");
  });

  it("formats the short date", () => {
    expect(formatDate(new Date("2025-11-27T07:42:00Z"), TZ)).toBe("Thu 27 Nov");
  });

  it("formats the date in es-419 and keeps the 24-hour time", () => {
    const d = new Date("2025-11-27T21:05:00Z");
    expect(formatDate(d, TZ, "es-419")).toMatch(/^jue\.? 27 nov\.?$/);
    expect(formatTime(d, TZ, "es-419")).toBe("21:05");
  });

  it("honours the time zone", () => {
    const d = new Date("2025-11-27T23:30:00Z");
    expect(formatTime(d, "Asia/Tokyo")).toBe("8:30");
    expect(formatDate(d, "Asia/Tokyo")).toBe("Fri 28 Nov");
  });

  it("changes the minute key only when the minute changes", () => {
    const a = new Date("2025-11-27T07:42:05Z");
    const b = new Date("2025-11-27T07:42:59Z");
    const c = new Date("2025-11-27T07:43:00Z");
    expect(minuteKey(a)).toBe(minuteKey(b));
    expect(minuteKey(c)).not.toBe(minuteKey(b));
  });
});

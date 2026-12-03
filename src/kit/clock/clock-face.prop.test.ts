import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isTimeZoneName } from "../../core/genome/time-zones";
import { clockFace, nextTickDelay } from "./clock-face";

const ZONES = [...Intl.supportedValuesOf("timeZone"), "UTC"];
const MIN_MS = Date.UTC(1970, 0, 1);
const MAX_MS = Date.UTC(2100, 0, 1);

/** The zone's offset from UTC in milliseconds, read from the "GMT+05:30" label. */
function offsetMs(zone: string, date: Date): number {
  const label =
    new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
      .formatToParts(date)
      .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /^GMT(?:([+\u2212-])(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?)?$/.exec(label);
  if (!m) throw new Error(`Unexpected offset label: ${label}`);
  if (!m[1]) return 0;
  const sign = m[1] === "+" ? 1 : -1;
  return sign * ((Number(m[2]) * 60 + Number(m[3] ?? 0)) * 60 + Number(m[4] ?? 0)) * 1000;
}

describe("clock face", () => {
  // Feature: clayos-os-layer, Property 4: The clock shows the zone's real time
  it("shows the zone's real time", () => {
    // **Validates: Requirements 6.7, 6.5**
    fc.assert(
      fc.property(
        fc.date({ min: new Date(MIN_MS), max: new Date(MAX_MS), noInvalidDate: true }),
        fc.constantFrom(...ZONES),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom("en-GB", "es-UY"),
        (date, zone, hour12, showSeconds, locale) => {
          expect(isTimeZoneName(zone)).toBe(true);

          const face = clockFace(date, zone, { locale, hour12, showSeconds });

          const local = new Date(date.getTime() + offsetMs(zone, date));
          expect(face.hour).toBeGreaterThanOrEqual(0);
          expect(face.hour).toBeLessThanOrEqual(23);
          expect(face.hour).toBe(local.getUTCHours());
          expect(face.minute).toBe(local.getUTCMinutes());

          const expected = new Intl.DateTimeFormat(locale, {
            timeZone: zone,
            hour: "numeric",
            minute: "2-digit",
            ...(showSeconds ? { second: "2-digit" as const } : {}),
            hour12,
          }).format(date);
          expect(face.text).toBe(expected);

          const step = showSeconds ? 1000 : 60_000;
          const delay = nextTickDelay(date, showSeconds);
          expect(delay).toBeGreaterThan(0);
          expect(delay).toBeLessThanOrEqual(step);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("reads midnight as hour 0 with 24-hour and 12-hour clocks", () => {
    const midnight = Date.UTC(2024, 5, 1, 0, 5, 0);
    for (const hour12 of [true, false]) {
      const face = clockFace(midnight, "UTC", { locale: "en-GB", hour12, showSeconds: false });
      expect(face.hour).toBe(0);
      expect(face.minute).toBe(5);
    }
    expect(nextTickDelay(midnight, false)).toBe(60_000);
  });
});

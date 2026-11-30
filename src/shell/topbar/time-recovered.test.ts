import { describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { formatTimeRecovered } from "./time-recovered";

const t = createTranslator(en);

describe("formatTimeRecovered", () => {
  it("hides at zero", () => {
    expect(formatTimeRecovered(0, false, t)).toBeNull();
    expect(formatTimeRecovered(500, false, t)).toBeNull();
  });
  it("uses whole minutes and says estimate (18.4)", () => {
    expect(formatTimeRecovered(23 * 60_000 + 40_000, false, t)).toBe(
      "ClayOS gave you back ~23 min this week (estimate)",
    );
  });
  it("uses whole seconds below one minute", () => {
    expect(formatTimeRecovered(45_900, false, t)).toBe(
      "ClayOS gave you back ~45 s this week (estimate)",
    );
  });
  it("switches from seconds to minutes at the 60 second boundary (18.4)", () => {
    expect(formatTimeRecovered(59_000, false, t)).toBe(
      "ClayOS gave you back ~59 s this week (estimate)",
    );
    expect(formatTimeRecovered(60_000, false, t)).toBe(
      "ClayOS gave you back ~1 min this week (estimate)",
    );
    expect(formatTimeRecovered(60_000, true, t)).toBe("~1 min back (estimate)");
  });
  it("uses the short form when narrow (18.7)", () => {
    expect(formatTimeRecovered(23 * 60_000, true, t)).toBe("~23 min back (estimate)");
  });
});

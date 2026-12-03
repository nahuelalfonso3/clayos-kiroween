import fc from "fast-check";
import { describe, expect, it } from "vitest";
import en from "./en.json";
import { CATALOGS, catalogDrift, localeFor, placeholders, resolveUiLanguage } from "./index";

describe("resolveUiLanguage", () => {
  it("follows the navigator for system, case-insensitively", () => {
    expect(resolveUiLanguage("system", "es-MX")).toBe("es");
    expect(resolveUiLanguage("system", "ES")).toBe("es");
    expect(resolveUiLanguage("system", "en-US")).toBe("en");
    expect(resolveUiLanguage("system", undefined)).toBe("en");
  });
  it("returns an explicit choice unchanged", () => {
    expect(resolveUiLanguage("en", "es-MX")).toBe("en");
    expect(resolveUiLanguage("es", "en-US")).toBe("es");
  });
});

describe("localeFor", () => {
  it("maps English purposes and every Spanish purpose", () => {
    expect(localeFor("en")).toBe("en");
    expect(localeFor("en", "clock")).toBe("en-GB");
    expect(localeFor("en", "us")).toBe("en-US");
    for (const p of ["default", "clock", "us"] as const) expect(localeFor("es", p)).toBe("es-419");
  });
});

describe("placeholders and catalogDrift", () => {
  it("counts a plural form as a Placeholder of its name", () => {
    expect(placeholders("{steps} {steps:step|steps}")).toEqual(["steps", "steps"]);
    expect(placeholders("no braces")).toEqual([]);
  });
  it("is order-insensitive across a shuffled text", () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.constantFrom("a", "b", "c", "d")), (names) => {
        const text = names.map((n) => `{${n}}`).join(" ");
        const reversed = [...names].reverse().map((n) => `{${n}}`).join(" ");
        expect(placeholders(text)).toEqual(placeholders(reversed));
      }),
    );
  });
  it("reports missing, extra and placeholder mismatches", () => {
    const a = { x: "{n}", y: "hi", z: "{a} {b}" };
    const b = { x: "{n:one|many}", z: "{a}", w: "new" };
    expect(catalogDrift(a, b)).toEqual({ missing: ["y"], extra: ["w"], placeholderMismatch: ["z"] });
    expect(catalogDrift(en, en)).toEqual({ missing: [], extra: [], placeholderMismatch: [] });
  });
  it("reports a key added to one doctored catalog, in both directions", () => {
    const doctored = { ...en, "doctored.key": "added" };
    expect(catalogDrift(en, doctored)).toEqual({ missing: [], extra: ["doctored.key"], placeholderMismatch: [] });
    expect(catalogDrift(doctored, en)).toEqual({ missing: ["doctored.key"], extra: [], placeholderMismatch: [] });
  });
  it("reports a placeholder mismatch on a doctored string", () => {
    const doctored = { ...en, "os.title": "ClayOS {oops}" };
    expect(catalogDrift(en, doctored).placeholderMismatch).toEqual(["os.title"]);
  });
  it("reports nothing for the real catalogs, with no extra key in es.json", () => {
    expect(catalogDrift(CATALOGS.en, CATALOGS.es)).toEqual({ missing: [], extra: [], placeholderMismatch: [] });
  });
});

describe("resolveUiLanguage, more cases", () => {
  it("handles es-AR and an unsupported language under system", () => {
    expect(resolveUiLanguage("system", "es-AR")).toBe("es");
    expect(resolveUiLanguage("system", "fr")).toBe("en");
  });
  it("ignores the navigator for explicit settings, even when undefined", () => {
    expect(resolveUiLanguage("en", undefined)).toBe("en");
    expect(resolveUiLanguage("es", undefined)).toBe("es");
    expect(resolveUiLanguage("es", "fr")).toBe("es");
  });
});

describe("localeFor, every purpose", () => {
  it("covers both languages and every purpose", () => {
    const expected = {
      en: { default: "en", clock: "en-GB", us: "en-US" },
      es: { default: "es-419", clock: "es-419", us: "es-419" },
    } as const;
    for (const lang of ["en", "es"] as const) {
      for (const purpose of ["default", "clock", "us"] as const) {
        expect(localeFor(lang, purpose)).toBe(expected[lang][purpose]);
      }
    }
  });
});

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import en from "./en.json";

// Unit tests for the English string catalog (Requirements 13.1, 13.2).
// The catalog is imported as JSON, the same way the boot page imports it, and
// its raw text is also read from disk for the checks a parsed object hides
// (duplicate keys, the trailing newline).

const EN_PATH = fileURLToPath(new URL("./en.json", import.meta.url));
const ES_PATH = fileURLToPath(new URL("./es.json", import.meta.url));

/** The catalog seen as an untyped map, so the shape checks do not trust the inferred JSON type. */
const catalog: Record<string, unknown> = en;
const entries = Object.entries(catalog);

/** Dotted, lower-case keys. Hyphens are allowed inside a segment (`request-bar.placeholder`). */
const KEY_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

/** Every key written in the raw file text, in order. A flat catalog has one key per line start. */
function rawKeys(text: string): string[] {
  return [...text.matchAll(/^\s*"((?:[^"\\]|\\.)*)"\s*:/gm)].map((match) => match[1] as string);
}

describe("en.json shape (Requirement 13.1)", () => {
  it("is a plain object, not an array and not null", () => {
    expect(typeof catalog).toBe("object");
    expect(catalog).not.toBeNull();
    expect(Array.isArray(catalog)).toBe(false);
  });

  it("is not empty", () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it("is flat: every value is a string, with no nested object or array", () => {
    for (const [key, value] of entries) {
      expect(typeof value, `value of "${key}"`).toBe("string");
    }
  });

  it("has a non-empty string for every key", () => {
    for (const [key, value] of entries) {
      expect((value as string).trim().length, `value of "${key}"`).toBeGreaterThan(0);
    }
  });

  it("has no leading or trailing whitespace in any value", () => {
    for (const [key, value] of entries) {
      expect(value, `value of "${key}"`).toBe((value as string).trim());
    }
  });

  it("uses non-empty keys without whitespace", () => {
    for (const [key] of entries) {
      expect(key.length).toBeGreaterThan(0);
      expect(key, `key "${key}"`).not.toMatch(/\s/);
    }
  });

  it("uses dotted lower-case keys such as `os.title` and `request-bar.placeholder`", () => {
    for (const [key] of entries) {
      expect(key, `key "${key}"`).toMatch(KEY_PATTERN);
    }
    expect("request-bar.placeholder").toMatch(KEY_PATTERN);
    expect("Os.title").not.toMatch(KEY_PATTERN);
    expect("title").not.toMatch(KEY_PATTERN);
  });
});

describe("en.json keys the boot page uses (Requirement 13.1)", () => {
  it("has `os.title` with the product name", () => {
    expect(en["os.title"]).toBe("ClayOS");
  });

  it("has `os.description` with the tagline", () => {
    expect(en["os.description"]).toBe("An operating system made of clay: it molds itself to you.");
  });
});

describe("en.json raw file", () => {
  const raw = readFileSync(EN_PATH, "utf8");

  it("parses to the same catalog the JSON import gives", () => {
    expect(JSON.parse(raw)).toEqual(en);
  });

  it("has no duplicate keys, which JSON.parse would silently collapse", () => {
    const keys = rawKeys(raw);
    const seen = new Set<string>();
    const duplicates = keys.filter((key) => {
      const repeated = seen.has(key);
      seen.add(key);
      return repeated;
    });
    expect(duplicates).toEqual([]);
    expect(keys.length).toBe(entries.length);
  });

  it("ends with a newline", () => {
    expect(raw.endsWith("\n")).toBe(true);
  });
});

describe("Spanish catalog (Requirement 13.2)", () => {
  it("does not exist: `src/i18n/es.json` is deferred to Spec 8", () => {
    expect(existsSync(ES_PATH)).toBe(false);
  });
});

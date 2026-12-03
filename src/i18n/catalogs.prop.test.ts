import fc from "fast-check";
import { describe, expect, it } from "vitest";
import en from "./en.json";
import es from "./es.json";
import { placeholders } from "./index";

// Feature: clayos-extras, Property 2: The Spanish catalog mirrors the English one, key by key and placeholder by placeholder

const english = en as Record<string, string>;
const spanish = es as Record<string, string>;
const keys = Object.keys(english);

function check(key: string): void {
  expect(Object.hasOwn(spanish, key), `es is missing "${key}"`).toBe(true);
  expect([...placeholders(spanish[key] as string)].sort(), `placeholders of "${key}"`).toEqual(
    [...placeholders(english[key] as string)].sort(),
  );
}

describe("Property 2: Spanish catalog mirrors English", () => {
  it("holds every English key with the same sorted placeholders", () => {
    // **Validates: Requirements 5.6, 5.1, 5.2, 5.4**
    expect(keys.length).toBeGreaterThan(0);
    fc.assert(fc.property(fc.constantFrom(...keys), (key) => check(key)), {
      numRuns: Math.max(100, keys.length),
    });
    for (const key of keys) check(key);
  });

  it("has no extra Spanish key", () => {
    expect(Object.keys(spanish).filter((key) => !Object.hasOwn(english, key))).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import en from "./en.json";
import { createTranslator } from "./translate";

describe("createTranslator", () => {
  const t = createTranslator({ a: "Exercise {current} of {total}", b: "Plain" });

  it("fills placeholders", () => {
    expect(t("a", { current: 2, total: 12 })).toBe("Exercise 2 of 12");
  });

  it("returns the key for a missing key", () => {
    expect(t("missing.key")).toBe("missing.key");
    expect(t("toString")).toBe("toString");
  });

  it("leaves unknown placeholders and plain text alone", () => {
    expect(t("a", { current: 1 })).toBe("Exercise 1 of {total}");
    expect(t("b", { x: 1 })).toBe("Plain");
  });

  it("works over the real catalog", () => {
    const real = createTranslator(en);
    expect(real("kit.timer.exercise", { current: 5, total: 12 })).toBe("Exercise 5 of 12");
  });
});

describe("plural placeholders", () => {
  const t = createTranslator({ k: "{n} {n:step|steps}" });
  it("uses the singular only for 1", () => {
    expect(t("k", { n: 1 })).toBe("1 step");
    expect(t("k", { n: 0 })).toBe("0 steps");
    expect(t("k", { n: 2 })).toBe("2 steps");
  });
});

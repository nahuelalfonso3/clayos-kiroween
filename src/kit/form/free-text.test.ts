import { describe, expect, it } from "vitest";
import { parseFreeText } from "./free-text";

// Example tests for the free-text parser (Requirements 19.1-19.6 form entry, 18.3/18.4 numbers).
describe("parseFreeText", () => {
  it("splits a trailing number into label and amount", () => {
    expect(parseFreeText("Coffee 180")).toEqual({ label: "Coffee", amount: 180 });
  });

  it("keeps earlier numbers in the label and reads decimals", () => {
    expect(parseFreeText("Taxi 2 airport 12.5")).toEqual({ label: "Taxi 2 airport", amount: 12.5 });
    expect(parseFreeText("Tea 3,5")).toEqual({ label: "Tea", amount: 3.5 });
  });

  it("returns only a label when there is no trailing number", () => {
    expect(parseFreeText("Coffee")).toEqual({ label: "Coffee" });
    expect(parseFreeText("Coffee 180 beans")).toEqual({ label: "Coffee 180 beans" });
  });

  it("treats text that is only a number as a label", () => {
    expect(parseFreeText("180")).toEqual({ label: "180" });
  });

  it("trims surrounding whitespace", () => {
    expect(parseFreeText("  Lunch   45  ")).toEqual({ label: "Lunch", amount: 45 });
  });
});

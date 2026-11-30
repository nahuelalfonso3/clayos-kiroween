import { describe, expect, it } from "vitest";
import { appMonogram, appTitle } from "./app-identity";

describe("appTitle (Requirement 5.2)", () => {
  it.each([
    ["7-minute-workout", "7-Minute Workout"],
    ["dev-news", "Dev News"],
    ["spending", "Spending"],
  ])("%s -> %s", (species, title) => {
    expect(appTitle(species)).toBe(title);
  });
});

describe("appMonogram (Requirement 7.2)", () => {
  it.each([
    ["7-Minute Workout", "Wo"],
    ["Dev News", "Dn"],
    ["Spending", "Sp"],
  ])("%s -> %s", (title, monogram) => {
    expect(appMonogram(title)).toBe(monogram);
  });

  it("falls back to the first two characters when no word is all letters", () => {
    expect(appMonogram("42")).toBe("42");
  });
});

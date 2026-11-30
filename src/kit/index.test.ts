import { describe, expect, it } from "vitest";
import { KIT_TYPES } from "../core/genome/kit-types";
import { KIT_PIECES } from "./index";

describe("KIT_PIECES", () => {
  it("has a component for every kit type", () => {
    for (const type of KIT_TYPES) {
      expect(typeof KIT_PIECES[type]).toBe("function");
    }
    expect(Object.keys(KIT_PIECES).sort()).toEqual([...KIT_TYPES].sort());
  });

  it("has no entry for custom", () => {
    expect("custom" in KIT_PIECES).toBe(false);
  });
});

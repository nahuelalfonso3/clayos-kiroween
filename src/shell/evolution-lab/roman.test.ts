import { describe, expect, it } from "vitest";
import { toRoman } from "./roman";

describe("toRoman", () => {
  it("converts typical numerals", () => {
    expect(toRoman(1)).toBe("I");
    expect(toRoman(4)).toBe("IV");
    expect(toRoman(9)).toBe("IX");
    expect(toRoman(14)).toBe("XIV");
    expect(toRoman(1994)).toBe("MCMXCIV");
  });
  it("falls back to digits outside 1..3999", () => {
    expect(toRoman(0)).toBe("0");
  });
});

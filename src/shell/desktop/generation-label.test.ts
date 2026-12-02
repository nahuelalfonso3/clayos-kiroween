import { describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { generationLabel } from "./generation-label";

const t = createTranslator(en as Record<string, string>);
const now = new Date("2025-11-28T12:00:00Z");

describe("generationLabel (Requirement 5.2)", () => {
  it("says born for generation 1", () => {
    const born = new Date("2025-11-26T12:00:00Z");
    expect(generationLabel({ gen: 1, born, now, t })).toBe("Gen 1 · born 2 days ago");
  });

  it("says evolved for later generations", () => {
    const born = "2025-11-26T12:00:00Z";
    expect(generationLabel({ gen: 4, born, now, t })).toBe("Gen 4 · evolved 2 days ago");
  });

  it("uses the largest fitting unit", () => {
    const born = new Date("2025-11-28T09:00:00Z");
    expect(generationLabel({ gen: 1, born, now, t })).toBe("Gen 1 · born 3 hours ago");
  });

  it("says just now under a minute, even when born is slightly ahead of the Clock", () => {
    const ahead = new Date(now.getTime() + 5);
    const recent = new Date(now.getTime() - 30_000);
    expect(generationLabel({ gen: 1, born: ahead, now, t })).toBe("Gen 1 · born just now");
    expect(generationLabel({ gen: 3, born: recent, now, t })).toBe("Gen 3 · evolved just now");
  });
  it("ends with the Simulated_Label for a Simulated_Specimen only", () => {
    const born = new Date("2025-11-26T12:00:00Z");
    expect(generationLabel({ gen: 4, born, now, t, simulated: true })).toBe(
      "Gen 4 · evolved 2 days ago · Simulated week",
    );
    expect(generationLabel({ gen: 4, born, now, t, simulated: false })).toBe("Gen 4 · evolved 2 days ago");
  });
});

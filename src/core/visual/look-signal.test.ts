import { describe, expect, it } from "vitest";
import { DEFAULT_VISUAL_GENOME } from "./default";
import { LookSignalSchema, lookSignalFor } from "./look-signal";
import { VisualGenomeSchema } from "./schema";
import libraryJson from "../../../genomes/visual/library.json";

describe("lookSignalFor (Requirement 11.2)", () => {
  const library = VisualGenomeSchema.parse(libraryJson);

  it("gives the hand-computed ground-luminance delta and a zero scale delta for Arcilla viva to Library", () => {
    // L(#F4EFE6) = 0.86679..., L(#1C2520) = 0.01674..., both at type.scale 1.
    const signal = lookSignalFor(DEFAULT_VISUAL_GENOME, library, "s1", new Date("2026-11-30T22:00:00Z"));
    expect(signal.groundLuminanceDelta).toBeCloseTo(0.01674297 - 0.86679272, 6);
    expect(signal.scaleDelta).toBe(0);
    expect(signal.at).toBe("2026-11-30T22:00:00.000Z");
    expect(LookSignalSchema.safeParse(signal).success).toBe(true);
  });

  it("reports a scale delta of after minus before", () => {
    const larger = structuredClone(DEFAULT_VISUAL_GENOME);
    larger.type.scale = 1.25;
    expect(lookSignalFor(DEFAULT_VISUAL_GENOME, larger, "s2", new Date(0)).scaleDelta).toBe(0.25);
  });

  it("rejects a record with an extra field", () => {
    const signal = lookSignalFor(DEFAULT_VISUAL_GENOME, library, "s1", new Date("2026-11-30T22:00:00Z"));
    expect(LookSignalSchema.safeParse({ ...signal, userName: "Ana" }).success).toBe(false);
  });
});

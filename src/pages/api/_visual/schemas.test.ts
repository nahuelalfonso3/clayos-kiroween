import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DEFAULT_VISUAL_GENOME } from "../../../core/visual/default";
import {
  VISUAL_OUTPUT_JSON_SCHEMA,
  VisualWireOutputSchema,
  toModelOutput,
} from "./model-output-schema";
import { VisualRequestSchema } from "./visual-request";

// Requirements 7.3, 8.1, 15.5.

const base = () => ({
  profileId: "demo",
  genome: structuredClone(DEFAULT_VISUAL_GENOME),
  request: "make it calmer",
});

describe("VisualRequestSchema", () => {
  it("accepts a valid request", () => {
    expect(VisualRequestSchema.safeParse(base()).success).toBe(true);
  });

  it("rejects an unknown nested field in the genome", () => {
    const body = base() as any;
    body.genome.colors.cursor = "#000000";
    expect(VisualRequestSchema.safeParse(body).success).toBe(false);
  });

  it("rejects an unknown top-level field", () => {
    expect(VisualRequestSchema.safeParse({ ...base(), extra: 1 }).success).toBe(false);
  });

  it("rejects a bad genome", () => {
    const body = base() as any;
    body.genome.colors.ground = "not-a-color";
    expect(VisualRequestSchema.safeParse(body).success).toBe(false);
  });

  it.each([["empty", ""], ["all spaces", "     "], ["501 characters", "a".repeat(501)]])(
    "rejects a %s request",
    (_label, request) => {
      expect(VisualRequestSchema.safeParse({ ...base(), request }).success).toBe(false);
    },
  );

  it("accepts a 500-character request", () => {
    expect(VisualRequestSchema.safeParse({ ...base(), request: "a".repeat(500) }).success).toBe(true);
  });
});

describe("toModelOutput", () => {
  const wire = (changes: { path: string; value: string | number }[]) => ({
    changes,
    name: "Calm",
    reason: "Softer colors.",
  });

  it("accepts a valid wire output", () => {
    const result = toModelOutput(wire([{ path: "colors.accent", value: "#112233" }]));
    expect(result.ok).toBe(true);
  });

  it("names a path outside the genes without throwing", () => {
    const result = toModelOutput(wire([{ path: "colors.cursor", value: "#000000" }]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContain("colors.cursor is not a gene");
  });

  it("reports a duplicate path as a problem without throwing", () => {
    const result = toModelOutput(
      wire([
        { path: "colors.accent", value: "#112233" },
        { path: "colors.accent", value: "#445566" },
      ]),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe("VISUAL_OUTPUT_JSON_SCHEMA", () => {
  it("equals z.toJSONSchema(VisualWireOutputSchema)", () => {
    expect(VISUAL_OUTPUT_JSON_SCHEMA).toEqual(z.toJSONSchema(VisualWireOutputSchema));
  });
});

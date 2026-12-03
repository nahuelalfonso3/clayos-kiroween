import { describe, expect, it } from "vitest";
import { DEMO_GENOMES } from "../../../demo/genomes";
import { BirthAnswerSchema, BornAnswerSchema, NotYetAnswerSchema } from "./birth-answer";
import { BirthRequestSchema } from "./birth-request";
import { cacheKey } from "./cache-key";
import { ModelOutputSchema } from "./model-output-schema";
import { RequestsFileSchema } from "./requests-file";

// Example tests for the clayos-birth schemas (Requirements 5.3, 5.5, 5.6, 5.7, 8.5, 20.3).

const GENOME = DEMO_GENOMES[0];

const born = { classification: "buildable", genome: GENOME, origin: "model" };
const notYet = {
  classification: "not yet",
  explanation: "I'd need a messaging piece for it.",
  needs: "A messaging piece.",
  closest: "A contact list",
  origin: "model",
};

describe("cacheKey", () => {
  it("lower-cases, trims, collapses white space and strips trailing punctuation", () => {
    expect(cacheKey("  A 7-Minute Workout!! ")).toBe("a 7-minute workout");
    expect(cacheKey("Track   what\tI spend?")).toBe("track what i spend");
  });
});

describe("BirthAnswerSchema", () => {
  it("accepts a Born_Answer and a partly buildable one with missing", () => {
    expect(BornAnswerSchema.safeParse(born).success).toBe(true);
    expect(BirthAnswerSchema.safeParse(born).success).toBe(true);
    expect(
      BornAnswerSchema.safeParse({ ...born, classification: "partly buildable", missing: "No chat piece." }).success,
    ).toBe(true);
  });

  it("rejects a partly buildable answer without missing, and missing on a buildable one", () => {
    expect(BornAnswerSchema.safeParse({ ...born, classification: "partly buildable" }).success).toBe(false);
    expect(BornAnswerSchema.safeParse({ ...born, missing: "Something." }).success).toBe(false);
  });

  it("accepts a Not_Yet_Answer and rejects one with a genome", () => {
    expect(NotYetAnswerSchema.safeParse(notYet).success).toBe(true);
    expect(NotYetAnswerSchema.safeParse({ ...notYet, genome: GENOME }).success).toBe(false);
    expect(BirthAnswerSchema.safeParse({ ...notYet, genome: GENOME }).success).toBe(false);
  });

  it("rejects a two-line sentence", () => {
    expect(NotYetAnswerSchema.safeParse({ ...notYet, explanation: "First line.\nSecond line." }).success).toBe(false);
  });

  it("rejects a Not_Yet_Answer from a fallback template", () => {
    expect(NotYetAnswerSchema.safeParse({ ...notYet, origin: "fallback-template" }).success).toBe(false);
  });
});

describe("ModelOutputSchema without a template", () => {
  const built = {
    classification: "buildable",
    species: "reading",
    purpose: "Log pages and see the goal ring",
    blocks: [{ id: "log", type: "form", propsJson: '{"submitLabel":"Log pages"}', writes: "pages" }],
  };

  it("accepts a built output with no template, and with an accent", () => {
    expect(ModelOutputSchema.safeParse(built).success).toBe(true);
    expect(ModelOutputSchema.safeParse({ ...built, template: "log", accent: "life" }).success).toBe(true);
  });

  it("rejects an unknown template and a raw-color accent", () => {
    expect(ModelOutputSchema.safeParse({ ...built, template: "none-of-these" }).success).toBe(false);
    expect(ModelOutputSchema.safeParse({ ...built, accent: "#ff0000" }).success).toBe(false);
  });
});

describe("BirthRequestSchema (Size_Cap)", () => {
  const collection = { name: "expenses", fields: ["amount"], systemSource: false };
  const request = { text: "Track what I spend", profileId: "demo", collections: [collection] };

  it("accepts a well-formed request", () => {
    expect(BirthRequestSchema.safeParse(request).success).toBe(true);
  });

  it("rejects an unknown field at the top level and nested in a collection", () => {
    expect(BirthRequestSchema.safeParse({ ...request, extra: 1 }).success).toBe(false);
    expect(BirthRequestSchema.safeParse({ ...request, collections: [{ ...collection, extra: 1 }] }).success).toBe(false);
  });

  it("rejects a 501-character text and accepts 500", () => {
    expect(BirthRequestSchema.safeParse({ ...request, text: "a".repeat(501) }).success).toBe(false);
    expect(BirthRequestSchema.safeParse({ ...request, text: "a".repeat(500) }).success).toBe(true);
  });

  it("rejects 33 collections and accepts 32", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...collection, name: `c${i}` }));
    expect(BirthRequestSchema.safeParse({ ...request, collections: many(33) }).success).toBe(false);
    expect(BirthRequestSchema.safeParse({ ...request, collections: many(32) }).success).toBe(true);
  });

  it("rejects a 41-character field name and accepts 40", () => {
    const withField = (name: string) => ({ ...request, collections: [{ ...collection, fields: [name] }] });
    expect(BirthRequestSchema.safeParse(withField("f".repeat(41))).success).toBe(false);
    expect(BirthRequestSchema.safeParse(withField("f".repeat(40))).success).toBe(true);
  });
});

describe("RequestsFileSchema", () => {
  const items = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ text: `Request number ${i} please`, expect: "buildable" }));

  it("accepts 30 items with distinct Cache_Keys", () => {
    expect(RequestsFileSchema.safeParse(items(30)).success).toBe(true);
  });

  it("rejects 29 items", () => {
    expect(RequestsFileSchema.safeParse(items(29)).success).toBe(false);
  });

  it("rejects two items with the same Cache_Key", () => {
    const list = items(30);
    list[1] = { text: "  REQUEST number 0 please!! ", expect: "buildable" };
    expect(RequestsFileSchema.safeParse(list).success).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { KIT_TYPES, parseAppGenome, type AppGenome } from "../../../core/genome";
import type { CollectionSchema } from "../../../core/store";
import { DEMO_GENOMES } from "../../../demo/genomes";
import { isBindableGenome } from "./bindable";
import { BIRTH_TEMPLATES } from "./birth-templates";
import { KIT_PIECES } from "./kit-pieces";
import { APP_TYPES } from "./model-output-schema";
import { buildFixedPrompt, buildRequestContext } from "./prompt";
import { closestKitPiece, toSpecies } from "./species";
import { stamp } from "./stamping";

// Example tests for the birth helpers (Requirements 3.3-3.5, 4.1, 4.2, 9.1, 9.2, 9.5, 9.8).

const SCHEMA: CollectionSchema[] = [
  { name: "expenses", fields: ["amount", "note"], systemSource: false },
  { name: "news", fields: ["title", "summary", "source", "url"], systemSource: true },
  { name: "apps", fields: ["genome"], systemSource: false },
  { name: "unborn", fields: ["text"], systemSource: false },
];

function withBlock(block: Record<string, unknown>): AppGenome {
  const base = BIRTH_TEMPLATES.log;
  return { ...structuredClone(base), blocks: [block] } as unknown as AppGenome;
}

describe("Birth_Templates", () => {
  it("has one valid template per App_Type using only kit pieces", () => {
    for (const type of APP_TYPES) {
      const template = BIRTH_TEMPLATES[type];
      expect(parseAppGenome(template).ok).toBe(true);
      for (const block of template.blocks) expect(KIT_TYPES).toContain(block.type);
    }
  });
});

describe("buildFixedPrompt", () => {
  it("is byte-identical across calls and names pieces, templates and demo genomes", () => {
    const a = buildFixedPrompt();
    expect(buildFixedPrompt()).toBe(a);
    for (const piece of KIT_TYPES) expect(a).toContain(piece);
    for (const type of APP_TYPES) expect(a).toContain(BIRTH_TEMPLATES[type].id);
    expect(DEMO_GENOMES).toHaveLength(3);
    for (const genome of DEMO_GENOMES) expect(a).toContain(genome.id);
  });

  it("treats templates as examples and documents the look props", () => {
    const a = buildFixedPrompt();
    expect(a).toContain("not a mold");
    expect(a).toContain("main action");
    expect(a).toContain("person's own words");
    expect(a).toContain("only when the request truly fits");
    expect(a).not.toContain("Do not invent a layout from scratch");
    for (const prop of ["style", "kind", "goal", "layout", "accentField", "submitLabel", "title", "accent"]) {
      expect(a).toContain(`"${prop}"`);
    }
  });

  it("teaches the clock: nine pieces, the clock line, the clock template and the composition guide", async () => {
    const { MUTATION_FIXED_PROMPT } = await import("../_mutate/prompt");
    expect(KIT_PIECES).toContain("The kit has nine pieces");
    expect(KIT_PIECES).toContain("- clock: needs no collection.");
    const birth = buildFixedPrompt();
    expect(birth).toContain(KIT_PIECES);
    expect(MUTATION_FIXED_PROMPT).toContain(KIT_PIECES);
    expect(birth).toContain("uses the clock piece");
    expect(birth).not.toContain("eight kit pieces");
    expect(MUTATION_FIXED_PROMPT).not.toContain("eight");
    expect(APP_TYPES).toContain("clock");
    const clock = BIRTH_TEMPLATES.clock;
    expect(parseAppGenome(clock).ok).toBe(true);
    expect(clock.blocks).toHaveLength(1);
    expect(clock.blocks[0]?.type).toBe("clock");
    expect(JSON.stringify(clock.blocks[0]?.props)).toContain("America/Montevideo");
  });

  it("shares the look props with the mutation prompt through KIT_PIECES", async () => {
    const { MUTATION_FIXED_PROMPT } = await import("../_mutate/prompt");
    expect(MUTATION_FIXED_PROMPT).toContain(KIT_PIECES);
  });
});

describe("buildRequestContext", () => {
  it("drops internal collections and holds no profile id", () => {
    const context = buildRequestContext({ text: "Track what I spend", schema: SCHEMA });
    expect(context).toContain("expenses");
    expect(context).toContain("news");
    expect(context).not.toContain('"apps"');
    expect(context).not.toContain('"unborn"');
    expect(context).not.toMatch(/profile/i);
    expect(context).toContain("Track what I spend");
  });
});

describe("stamp", () => {
  it("sets the seven fields the model never chooses", () => {
    const input = { ...structuredClone(BIRTH_TEMPLATES.timer), species: "Stretching Timer", gen: 5, parents: ["x-v1"], hypothesis: "h" };
    const out = stamp(input as AppGenome, { request: "a 5-minute stretching timer", now: "2026-02-03T04:05:06.000Z" });
    expect(out.id).toBe("stretching-timer-v1");
    expect(out.gen).toBe(1);
    expect(out.parents).toEqual([]);
    expect(out.born).toBe("2026-02-03T04:05:06.000Z");
    expect(out.request).toBe("a 5-minute stretching timer");
    expect(out.hypothesis).toBeNull();
    expect(out.format).toBe(1);
  });
});

describe("isBindableGenome", () => {
  it("accepts a template bound to existing collections", () => {
    const genome = { ...structuredClone(BIRTH_TEMPLATES.log), blocks: [
      { id: "log", type: "form", props: { fields: [{ name: "note", kind: "free-text" }] }, writes: "expenses" },
      { id: "list", type: "list", props: {}, reads: "expenses" },
    ] } as unknown as AppGenome;
    expect(isBindableGenome(genome, SCHEMA, undefined)).toBe(true);
  });

  it("rejects a custom block", () => {
    expect(isBindableGenome(withBlock({ id: "c", type: "custom", props: {} }), SCHEMA, undefined)).toBe(false);
  });

  it("rejects a write to a system source", () => {
    const g = withBlock({ id: "f", type: "form", props: { fields: [{ name: "a", kind: "free-text" }] }, writes: "news" });
    expect(isBindableGenome(g, SCHEMA, undefined)).toBe(false);
  });

  it("rejects a binding to an internal collection", () => {
    expect(isBindableGenome(withBlock({ id: "l", type: "list", props: {}, reads: "apps" }), SCHEMA, undefined)).toBe(false);
  });

  it("rejects an unknown collection", () => {
    expect(isBindableGenome(withBlock({ id: "l", type: "list", props: {}, reads: "nowhere" }), SCHEMA, undefined)).toBe(false);
  });

  it("rejects a New_Collection that already exists", () => {
    const g = withBlock({ id: "l", type: "list", props: {}, reads: "expenses" });
    const dup: CollectionSchema = { name: "expenses", fields: ["amount"], systemSource: false };
    expect(isBindableGenome(g, SCHEMA, dup)).toBe(false);
  });
});

describe("toSpecies", () => {
  it("caps at 40 characters, with hyphenated lower-case words", () => {
    const out = toSpecies("A very long request about tracking everything I do during the whole week");
    expect(out.length).toBeLessThanOrEqual(40);
    expect(out).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(toSpecies("!!!")).not.toBe("");
  });
});

describe("closestKitPiece", () => {
  it("gives a stretching timer the timer", () => {
    expect(closestKitPiece("a 5-minute stretching timer")).toBe("timer");
  });
});

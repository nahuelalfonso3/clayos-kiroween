import { describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import type { AppGenome, Block } from "../genome/schema";
import { hybridReasonValues, hybridSpecies } from "./hybrid-text";
import type { Translate } from "./types";

// Example tests for the hybrid species name, title and reason (Requirements 2.2, 2.3, 3.2, 3.3).

const t: Translate = (key, values = {}) => {
  const template = (en as Record<string, string>)[key];
  if (template === undefined) throw new Error(`missing key ${key}`);
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(values[name]));
};

const block = (id: string, type: Block["type"]): Block => ({ id, type, props: {} }) as Block;

const genome = (species: string): AppGenome => ({
  format: 1,
  id: `${species}-v1`,
  species,
  gen: 1,
  parents: [],
  born: "2026-01-01T00:00:00.000Z",
  request: species,
  purpose: species,
  environments: ["any"],
  blocks: [block("x", "text")],
  locked: [],
  hypothesis: null,
});

describe("hybridSpecies", () => {
  it("joins the two species with a hyphen when the name is free", () => {
    expect(hybridSpecies("spending", "dev-news", [{ species: "workout" }])).toBe("spending-dev-news");
  });

  it("adds -2 when a Fossil holds the name", () => {
    expect(hybridSpecies("spending", "dev-news", [{ species: "spending-dev-news" }])).toBe("spending-dev-news-2");
  });

  it("adds -3 when an extinct Specimen holds the -2 name as well", () => {
    const population = [{ species: "spending-dev-news" }, { species: "spending-dev-news-2" }];
    expect(hybridSpecies("spending", "dev-news", population)).toBe("spending-dev-news-3");
  });
});

describe("hybrid title and reason (English catalog)", () => {
  it("builds the title 'Spending × Dev News' from the parents' App_Titles", () => {
    const values = hybridReasonValues(genome("spending"), genome("dev-news"), ["a"], [block("x", "text")], t);
    expect(t("hybrid.title", { a: values.a, b: values.b })).toBe("Spending × Dev News");
  });

  it('lists the block types taken from each parent, joined with "and" before the last one', () => {
    const blocks = [block("a1", "form"), block("a2", "list"), block("b1", "cards"), block("b2", "text")];
    const values = hybridReasonValues(genome("spending"), genome("dev-news"), ["a", "a", "b", "b"], blocks, t);
    expect(values).toEqual({ a: "Spending", b: "Dev News", aTypes: "form and list", bTypes: "cards and text" });
    expect(t("hybrid.reason", { ...values })).toBe(
      "It took the form and list from Spending, and the cards and text from Dev News.",
    );
  });

  it("names each block type once and says 'written piece' for custom", () => {
    const blocks = [block("a1", "list"), block("a2", "list"), block("b1", "custom")];
    const values = hybridReasonValues(genome("spending"), genome("dev-news"), ["a", "a", "b"], blocks, t);
    expect(values.aTypes).toBe("list");
    expect(values.bTypes).toBe("written piece");
  });
});

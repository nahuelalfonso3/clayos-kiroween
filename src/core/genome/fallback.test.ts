import { describe, expect, it } from "vitest";
import { FALLBACK_TEMPLATES, fallbackTemplate } from "./fallback";
import { KIT_TYPES } from "./kit-types";
import { parseAppGenome } from "./validate";

// Unit tests for the fallback templates (Requirements 5.1, 5.2).

describe("FALLBACK_TEMPLATES", () => {
  it("has exactly the nine kit keys and nothing else", () => {
    expect(KIT_TYPES).toHaveLength(9);
    expect(Object.keys(FALLBACK_TEMPLATES).sort()).toEqual([...KIT_TYPES].sort());
  });

  it("does not include custom, which has no fallback of its own", () => {
    expect(Object.keys(FALLBACK_TEMPLATES)).not.toContain("custom");
  });

  it("gives every template a different id and species", () => {
    const templates = Object.values(FALLBACK_TEMPLATES);

    expect(new Set(templates.map((template) => template.id)).size).toBe(KIT_TYPES.length);
    expect(new Set(templates.map((template) => template.species)).size).toBe(KIT_TYPES.length);
  });

  describe.each(KIT_TYPES)("the %s template", (type) => {
    it("parses as a valid app genome and comes back unchanged", () => {
      const template = FALLBACK_TEMPLATES[type];

      const result = parseAppGenome(template);

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toEqual(template);
    });

    it("survives a JSON round trip", () => {
      const template = FALLBACK_TEMPLATES[type];

      const result = parseAppGenome(JSON.parse(JSON.stringify(template)));

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value).toEqual(template);
    });

    it("has a single block of its own type and the minimal first-generation shape", () => {
      const template = FALLBACK_TEMPLATES[type];

      expect(template.blocks).toHaveLength(1);
      expect(template.blocks[0]?.type).toBe(type);
      expect(template.id).toBe(`fallback-${type}-v1`);
      expect(template.species).toBe(`fallback-${type}`);
      expect(template.gen).toBe(1);
      expect(template.parents).toEqual([]);
      expect(template.environments).toEqual(["any"]);
      expect(template.locked).toEqual([]);
      expect(template.hypothesis).toBeNull();
      expect(template.end).toBeUndefined();
    });
  });
});

describe("fallbackTemplate", () => {
  it.each(KIT_TYPES)("returns a copy equal to the %s template", (type) => {
    expect(fallbackTemplate(type)).toEqual(FALLBACK_TEMPLATES[type]);
  });

  it.each(KIT_TYPES)("returns a copy of the %s template that is still valid", (type) => {
    expect(parseAppGenome(fallbackTemplate(type)).ok).toBe(true);
  });

  it("returns a different object on every call, and not the shared constant", () => {
    const first = fallbackTemplate("list");
    const second = fallbackTemplate("list");

    expect(first).not.toBe(FALLBACK_TEMPLATES.list);
    expect(first).not.toBe(second);
    expect(first.blocks).not.toBe(FALLBACK_TEMPLATES.list.blocks);
    expect(first.blocks[0]).not.toBe(FALLBACK_TEMPLATES.list.blocks[0]);
    expect(first.blocks[0]?.props).not.toBe(FALLBACK_TEMPLATES.list.blocks[0]?.props);
    expect(first.parents).not.toBe(FALLBACK_TEMPLATES.list.parents);
  });

  it("leaves the shared templates unchanged when the copy is edited", () => {
    const before = structuredClone(FALLBACK_TEMPLATES.table);
    const copy = fallbackTemplate("table");

    copy.id = "table-edited-v9";
    copy.gen = 9;
    copy.parents.push("someone-v1");
    copy.environments.push("night");
    copy.locked.push("blocks.main.props");
    copy.hypothesis = "Edited";
    copy.end = { when: "never", message: "Edited" };
    copy.blocks.push({ id: "extra", type: "text", props: {} });
    const block = copy.blocks[0];
    if (block === undefined) throw new Error("The table template has no block");
    block.id = "renamed";
    block.props.edited = true;

    expect(FALLBACK_TEMPLATES.table).toEqual(before);
    expect(fallbackTemplate("table")).toEqual(before);
  });
});

describe("the clock fallback template", () => {
  it("is valid with empty props", () => {
    const template = fallbackTemplate("clock");
    expect(template.blocks[0]?.type).toBe("clock");
    expect(template.blocks[0]?.props).toEqual({});
    expect(parseAppGenome(template).ok).toBe(true);
  });
});

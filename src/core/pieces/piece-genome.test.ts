import { describe, expect, it } from "vitest";
import { isBindableGenome } from "../genome/bindable";
import { parseAppGenome } from "../genome/validate";
import { pieceGenome } from "./piece-genome";
import { PASSING_PIECE } from "./testing";

const schema = [
  { name: "notes", fields: ["title"], systemSource: false },
  { name: "news", fields: ["title"], systemSource: true },
];
const make = (extra: object = {}) =>
  pieceGenome({
    piece: { ...PASSING_PIECE, ...extra },
    request: "a thing",
    species: "thing",
    version: 2,
    at: new Date("2026-01-01T00:00:00.000Z"),
  });

describe("pieceGenome (Requirement 11.2)", () => {
  it("builds a genome that parses and is bindable without bindings", () => {
    const g = make();
    expect(g.id).toBe("thing-v2");
    expect(parseAppGenome(g).ok).toBe(true);
    expect(isBindableGenome(g, schema, undefined, new Set(["piece"]))).toBe(true);
    expect(isBindableGenome(g, schema, undefined)).toBe(false);
  });

  it("builds a genome that parses and is bindable with reads and writes", () => {
    const g = make({ reads: "notes", writes: "notes" });
    expect(g.blocks[0]).toMatchObject({ type: "custom", piece: "passing-piece", reads: "notes", writes: "notes" });
    expect(parseAppGenome(g).ok).toBe(true);
    expect(isBindableGenome(g, schema, undefined, new Set(["piece"]))).toBe(true);
  });

  it("is not bindable when it writes a system source", () => {
    const g = make({ writes: "news" });
    expect(isBindableGenome(g, schema, undefined, new Set(["piece"]))).toBe(false);
  });
});

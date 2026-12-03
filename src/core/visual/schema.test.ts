import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseVisualGenome } from "./schema";

// Unit tests for the visual genome schema (Requirements 6.3, 6.4). Nothing is
// mocked: the three shipped genomes are read from disk and every case goes
// through the real `parseVisualGenome`.

const SHIPPED_GENOMES = ["arcilla-viva.json", "dusk.json", "library.json"] as const;

/** Reads one file of `genomes/visual/` as plain JSON. A fresh object on every call. */
function readShippedGenome(file: string): Record<string, unknown> {
  const path = fileURLToPath(new URL(`../../../genomes/visual/${file}`, import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

describe("shipped visual genomes (Requirement 6.4)", () => {
  it.each(SHIPPED_GENOMES)("%s parses unedited and the parsed value equals the file", (file) => {
    const raw = readShippedGenome(file);

    expect(parseVisualGenome(raw)).toEqual({ ok: true, value: raw });
  });

  it("accepts a genome without a name, because `name` is optional", () => {
    const raw = readShippedGenome("arcilla-viva.json");
    delete raw["name"];

    expect(parseVisualGenome(raw)).toEqual({ ok: true, value: raw });
  });
});

describe("optional wallpaper (Requirement 5.1)", () => {
  const wallpaper = { kind: "gradient", from: "ground", to: "#336699", angle: 90, pattern: "dots" };

  it("accepts a genome with a wallpaper", () => {
    const raw = readShippedGenome("arcilla-viva.json");
    raw["wallpaper"] = wallpaper;
    expect(parseVisualGenome(raw)).toEqual({ ok: true, value: raw });
  });

  it("rejects an unknown wallpaper key and a wrong type", () => {
    const extra = readShippedGenome("arcilla-viva.json");
    extra["wallpaper"] = { ...wallpaper, image: "x" };
    expect(parseVisualGenome(extra).ok).toBe(false);

    const wrong = readShippedGenome("arcilla-viva.json");
    wrong["wallpaper"] = { ...wallpaper, angle: "90" };
    expect(parseVisualGenome(wrong).ok).toBe(false);
  });
});

describe("no cursor gene (Requirement 6.3)", () => {
  /** The shipped Arcilla viva genome with a `cursor` key added to the top level or to one group. */
  function withCursorKey(group: string | null): Record<string, unknown> {
    const genome = readShippedGenome("arcilla-viva.json");
    const target = group === null ? genome : (genome[group] as Record<string, unknown>);
    target["cursor"] = "pointer";
    return genome;
  }

  it.each([
    ["the top level", null, "cursor"],
    ["colors", "colors", "colors.cursor"],
    ["type", "type", "type.cursor"],
    ["shape", "shape", "shape.cursor"],
    ["motion", "motion", "motion.cursor"],
  ] as const)("rejects a cursor key in %s and names it in the error path", (_level, group, expectedPath) => {
    const result = parseVisualGenome(withCursorKey(group));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.path).toBe(expectedPath);
    expect(result.errors[0]?.message).toContain("cursor");
  });
});

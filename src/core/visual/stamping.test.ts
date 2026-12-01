import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { VisualGenomeSchema, type VisualGenome } from "./schema";
import { kebabName, stampVisual, visualId } from "./stamping";

function readArcilla(): VisualGenome {
  const path = fileURLToPath(new URL("../../../genomes/visual/arcilla-viva.json", import.meta.url));
  return VisualGenomeSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

describe("stampVisual (Requirement 6.5)", () => {
  const current = { ...readArcilla(), gen: 3, locked: ["type", "shape.radius"] };
  const accepted: VisualGenome = {
    ...structuredClone(current),
    locked: [],
    reason: "old",
    colors: { ...current.colors, accent: "#884422" },
  };

  it("sets format, gen+1, parents, kept locked and reason without changing genes", () => {
    const stamped = stampVisual(current, accepted, { name: "Dusk clay", reason: "Warmer.", takenIds: new Set() });
    expect(stamped.format).toBe(1);
    expect(stamped.gen).toBe(4);
    expect(stamped.parents).toEqual([current.id]);
    expect(stamped.locked).toEqual(["type", "shape.radius"]);
    expect(stamped.reason).toBe("Warmer.");
    expect(stamped.name).toBe("Dusk clay");
    expect(stamped.id).toBe("visual-dusk-clay");
    expect(stamped.colors).toEqual(accepted.colors);
    expect(stamped.type).toEqual(accepted.type);
  });

  it("falls back to the current name when none is proposed", () => {
    const stamped = stampVisual(current, accepted, { reason: "r", takenIds: new Set() });
    expect(stamped.name).toBe("Arcilla viva");
    expect(stamped.id).toBe("visual-arcilla-viva");
  });

  it("has no name and the id `visual-look` when neither side has one", () => {
    const unnamed = { ...current };
    delete unnamed.name;
    const stamped = stampVisual(unnamed, { ...accepted, name: undefined } as never, { reason: "r", takenIds: new Set() });
    expect("name" in stamped).toBe(false);
    expect(stamped.id).toBe("visual-look");
  });
});

describe("visualId", () => {
  it("appends -2, then -3 when -2 is taken too", () => {
    expect(visualId("Arcilla viva", new Set(["visual-arcilla-viva"]))).toBe("visual-arcilla-viva-2");
    expect(visualId("Arcilla viva", new Set(["visual-arcilla-viva", "visual-arcilla-viva-2"]))).toBe(
      "visual-arcilla-viva-3",
    );
  });

  it("builds kebab ids from accents and symbols", () => {
    expect(visualId("Biblioteca nocturna ñ", new Set())).toBe("visual-biblioteca-nocturna-n");
    expect(kebabName("!!!")).toBe("look");
    expect(visualId("!!!", new Set())).toBe("visual-look");
  });
});

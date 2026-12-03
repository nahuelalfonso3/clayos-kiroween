import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { acceptVisual, type RejectionReason } from "./acceptance";
import { VisualGenomeSchema, type VisualGenome } from "./schema";

function readArcilla(): VisualGenome {
  const path = fileURLToPath(new URL("../../../genomes/visual/arcilla-viva.json", import.meta.url));
  return VisualGenomeSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

function edited(base: VisualGenome, mutate: (g: VisualGenome) => void): VisualGenome {
  const genome = structuredClone(base);
  mutate(genome);
  return genome;
}

function rejection(current: VisualGenome, candidate: unknown): RejectionReason {
  const result = acceptVisual(current, candidate);
  if (result.kind !== "rejected") throw new Error("expected a rejection");
  return result.reason;
}

describe("acceptVisual order and completeness (Requirements 6.3, 6.4)", () => {
  const arcilla = readArcilla();
  // Same genes, no locks, so only the check under test can fire.
  const open = edited(arcilla, (g) => void (g.locked = []));

  it("reports only `invalid` when a candidate also fails every later check", () => {
    const candidate = {
      ...edited(arcilla, (g) => {
        g.type.scale = 1.6;
        g.colors.ink = g.colors.ground;
      }),
      cursor: "pointer",
      extra: 1,
    };
    const reason = rejection(arcilla, candidate);
    expect(reason.kind).toBe("invalid");
    if (reason.kind === "invalid") expect(reason.fields.length).toBeGreaterThanOrEqual(1);
  });

  it("reports `locked` with every touched locked gene, ahead of bounds and contrast", () => {
    const candidate = edited(arcilla, (g) => {
      g.type.scale = 1.6; // locked via "type", also out of bounds
      g.shape.radius = 999; // locked, also out of bounds
      g.colors.ink = g.colors.ground; // contrast
    });
    expect(rejection(arcilla, candidate)).toEqual({ kind: "locked", paths: ["type.scale", "shape.radius"] });
  });

  it("reports `bounds` with every out-of-bounds gene, ahead of contrast", () => {
    const candidate = edited(open, (g) => {
      g.motion.durationMs = 601;
      g.type.scale = 1.6;
      g.colors.ink = g.colors.ground;
    });
    const reason = rejection(open, candidate);
    expect(reason.kind).toBe("bounds");
    if (reason.kind === "bounds") expect([...reason.paths].sort()).toEqual(["motion.durationMs", "type.scale"]);
  });

  it("reports `contrast` with every failing pair, ahead of no-change", () => {
    const candidate = edited(open, (g) => void (g.colors.ink = g.colors.ground));
    const reason = rejection(open, candidate);
    expect(reason.kind).toBe("contrast");
    if (reason.kind === "contrast") {
      expect(reason.failing.length).toBeGreaterThanOrEqual(2);
      expect(reason.failing.map((f) => f.pair)).toEqual(
        expect.arrayContaining([expect.arrayContaining(["ink"]), expect.arrayContaining(["ink"])]),
      );
    }
  });

  it("reports `no-change` when every gene equals the current, whatever the bookkeeping", () => {
    const candidate = edited(arcilla, (g) => {
      g.id = "visual-other";
      g.gen = 9;
      g.reason = "Something else.";
    });
    expect(rejection(arcilla, candidate)).toEqual({ kind: "no-change" });
  });

  it("reports `locked` when a hand-built candidate changes the locked list", () => {
    const candidate = edited(arcilla, (g) => void (g.locked = []));
    expect(rejection(arcilla, candidate)).toEqual({ kind: "locked", paths: ["locked"] });
  });

  it("rejects an ink/wallpaper pair that fails even on the plate (Requirement 5.4)", () => {
    const candidate = edited(open, (g) => {
      g.colors.surface = "#858585";
      g.colors.muted = g.colors.ink; // keeps muted/surface at AA so only the wallpaper check can fire
      g.wallpaper = { kind: "pattern", from: "ink", to: "ink", angle: 180, pattern: "none" };
    });
    const reason = rejection(open, candidate);
    expect(reason.kind).toBe("contrast");
    if (reason.kind === "contrast") {
      expect(reason.failing).toHaveLength(1);
      expect(reason.failing[0]?.pair).toEqual(["ink", "wallpaper"]);
      expect(reason.failing[0]?.ratio).toBeLessThan(4.5);
    }
  });

  it("rejects a change to a locked `wallpaper` gene (Requirement 5.1)", () => {
    const locked = edited(arcilla, (g) => void (g.locked = [...g.locked, "wallpaper"]));
    const candidate = edited(locked, (g) => {
      g.wallpaper = { kind: "gradient", from: "ground", to: "accentSoft", angle: 90, pattern: "none" };
    });
    const reason = rejection(locked, candidate);
    expect(reason.kind).toBe("locked");
    if (reason.kind === "locked") expect(reason.paths).toEqual(["wallpaper.angle", "wallpaper.pattern"]);
  });

  it("accepts a valid, unlocked change", () => {
    const candidate = edited(arcilla, (g) => void (g.motion.durationMs = 300));
    expect(acceptVisual(arcilla, candidate).kind).toBe("accepted");
  });
});

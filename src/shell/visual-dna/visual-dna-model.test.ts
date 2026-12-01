import { describe, expect, it } from "vitest";
import {
  DEFAULT_VISUAL_GENOME,
  loadLineage,
  lookReducer,
  type VisualGenome,
  type VisualLineage,
} from "../../core/visual";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { formatRatio } from "./rejection-text";
import { buildVisualDnaModel } from "./visual-dna-model";

// Requirements 1.7, 3.1 to 3.4, 3.6, 5.2, 5.13, 15.6.

const t = createTranslator(en as Record<string, string>);
const BORN_AT = "2026-11-24T09:12:00.000Z";

function variant(id: string, name: string, gen: number, parents: string[]): VisualGenome {
  return { ...structuredClone(DEFAULT_VISUAL_GENOME), id, name, gen, parents, reason: `Reason of ${name}.` };
}

function fresh(): VisualLineage {
  const base = DEFAULT_VISUAL_GENOME;
  return loadLineage(
    [
      structuredClone(base),
      variant("visual-dusk", "Dusk", 2, [base.id]),
      variant("visual-library", "Library", 3, [base.id]),
    ],
    [],
  );
}

function withEvolved(lineage: VisualLineage): VisualLineage {
  return lookReducer(lineage, {
    type: "born",
    changeId: "c1",
    genome: variant("visual-night", "Night clay", 4, ["visual-dusk"]),
    origin: "evolved",
    at: BORN_AT,
  }).lineage;
}

const input = { t, locale: "en", hoverId: null, draft: null };

describe("buildVisualDnaModel", () => {
  it("lists cards in lineage order with gen, origin, name, reason and parent line", () => {
    const { cards } = buildVisualDnaModel(fresh(), input);
    expect(cards.map((c) => c.name)).toEqual([DEFAULT_VISUAL_GENOME.name ?? DEFAULT_VISUAL_GENOME.id, "Dusk", "Library"]);
    expect(cards.map((c) => c.genLabel)).toEqual(["GEN 1", "GEN 2", "GEN 3"]);
    expect(cards.map((c) => c.originLabel)).toEqual(["Installed", "Example", "Example"]);
    expect(cards[1]!.reason).toBe("Reason of Dusk.");
    expect(cards[0]!.parentLine).toBeUndefined();
    expect(cards[1]!.parentLine).toMatch(/^from .+ · Gen 1$/);
    expect(cards[0]!.variant).toBe("current");
    expect(cards[1]!.variant).toBe("plain");
  });

  it("marks a replaced generation as a fossil with its cause and dates device-born ones", () => {
    const lineage = withEvolved(fresh());
    const { cards } = buildVisualDnaModel(lineage, input);
    const night = cards.find((c) => c.id === "visual-night")!;
    expect(night.originLabel).toBe("Evolved");
    expect(night.variant).toBe("current");
    expect(night.dateLabel).toBe(
      `Born ${new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(BORN_AT))}`,
    );
    const fossil = cards.find((c) => c.variant === "fossil")!;
    expect(fossil.cause).toBe("Replaced by Night clay · Gen 4. It rests in the fossil record, still wearable.");
    expect(fossil.dateLabel).toBeUndefined();
  });

  it("previews the draft, else the hovered card, else the current genome", () => {
    const lineage = fresh();
    const current = buildVisualDnaModel(lineage, input);
    expect(current.previewed.id).toBe(lineage.currentId);
    expect(current.why).toBe(current.previewed.reason);

    const hovered = buildVisualDnaModel(lineage, { ...input, hoverId: "visual-dusk" });
    expect(hovered.previewed.id).toBe("visual-dusk");
    expect(hovered.why).toBe("Reason of Dusk.");

    const draft = { ...structuredClone(DEFAULT_VISUAL_GENOME), reason: "My draft." };
    const drafted = buildVisualDnaModel(lineage, { ...input, hoverId: "visual-dusk", draft });
    expect(drafted.previewed.reason).toBe("My draft.");
    expect(drafted.why).toBe("My draft.");

    const broken = buildVisualDnaModel(lineage, { ...input, hoverId: "visual-dusk", draft: { colors: {} } });
    expect(broken.previewed.id).toBe("visual-dusk");
  });

  it("reports tile lock states with accessible names listing the locked genes", () => {
    const { tiles } = buildVisualDnaModel(fresh(), input);
    const byId = Object.fromEntries(tiles.map((x) => [x.id, x]));
    expect(byId.accent!.lock).toBe("open");
    expect(byId.accent!.lockName).toBe("Unlocked");
    expect(byId.type!.lock).toBe("closed");
    expect(byId.type!.lockName).toMatch(/locked$/);
    expect(byId.corners!.lock).toBe("partial");
    expect(byId.corners!.lockName).toMatch(/^Some genes locked: /);
    expect(byId.ground!.swatch).toBe(DEFAULT_VISUAL_GENOME.colors.ground);
    expect(byId.type!.swatch).toBeNull();
  });

  it("formats the ratio 3.27 as 3.2", () => {
    expect(formatRatio(3.27, "en")).toBe("3.2");
  });
});

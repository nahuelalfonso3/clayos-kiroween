import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { KIT_TYPES, type KitType } from "../core/genome/kit-types";
import { parseVisualGenome, toCssVariables, type VisualGenome } from "../core/visual";
import en from "../i18n/en.json";
import { createTranslator } from "../i18n/translate";
import { GalleryCell, PIECE_STATES } from "./gallery";
import type { PieceState } from "./types";

// Feature: clayos-desktop, Property 4: The gallery renders every piece, state and genome without throwing

const files = import.meta.glob("../../genomes/visual/*.json", { eager: true, import: "default" });

const genomes: VisualGenome[] = Object.entries(files).map(([path, raw]) => {
  const result = parseVisualGenome(raw);
  if (!result.ok) throw new Error(`${path} is not a valid visual genome`);
  return result.value;
});

const t = createTranslator(en);

interface Cell {
  readonly genome: VisualGenome;
  readonly type: KitType;
  readonly state: PieceState;
}

const cells: Cell[] = genomes.flatMap((genome) =>
  KIT_TYPES.flatMap((type) => PIECE_STATES.map((state) => ({ genome, type, state }))),
);

function renderCell({ genome, type, state }: Cell): string {
  // The genome's variables are computed too: the gallery applies them to the section.
  toCssVariables(genome);
  return renderToStaticMarkup(createElement(GalleryCell, { type, state, t }));
}

describe("kit gallery", () => {
  it("covers every piece, state and shipped genome", () => {
    expect(genomes.length).toBeGreaterThanOrEqual(3);
    expect(cells).toHaveLength(genomes.length * KIT_TYPES.length * PIECE_STATES.length);
  });

  /**
   * **Validates: Requirements 22.6**
   */
  it("renders every piece in every state under every genome without throwing", () => {
    // 500 runs over the finite product (at most 120 cells): every cell is drawn with near certainty.
    fc.assert(
      fc.property(fc.constantFrom(...cells), (cell) => {
        expect(() => renderCell(cell)).not.toThrow();
      }),
      { numRuns: 500 },
    );
    // The product is finite: walk it once so no cell depends on the random draw.
    for (const cell of cells) expect(() => renderCell(cell)).not.toThrow();
  });
});

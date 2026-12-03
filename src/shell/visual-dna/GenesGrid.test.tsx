// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GENE_TILES, loadLineage, toWallpaperVariables, type VisualLineage } from "../../core/visual";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { GenesGrid } from "./GenesGrid";
import { SHIPPED_GENERATIONS } from "./shipped-generations";
import { buildVisualDnaModel } from "./visual-dna-model";

const t = createTranslator(en);

function setup(lockedWallpaper: readonly string[] = []) {
  // Arcilla viva is current on a fresh device and locks `type` and `shape.radius`.
  const base = loadLineage(SHIPPED_GENERATIONS, []);
  const lineage: VisualLineage = {
    ...base,
    generations: base.generations.map((g) =>
      g.genome.id === base.currentId
        ? { ...g, genome: { ...g.genome, locked: [...g.genome.locked, ...lockedWallpaper] as typeof g.genome.locked } }
        : g,
    ),
  };
  const { tiles } = buildVisualDnaModel(lineage, { t, locale: "en", hoverId: null, draft: null });
  const onOpen = vi.fn();
  render(<GenesGrid t={t} tiles={tiles} openTile={null} onOpen={onOpen} />);
  return { onOpen };
}

afterEach(cleanup);

describe("GenesGrid", () => {
  it("shows a closed lock naming the locked genes when every gene of a tile is locked", () => {
    setup();
    const icon = screen.getByTestId("gene-tile-type").querySelector("svg")!;
    expect(icon.getAttribute("data-lock")).toBe("closed");
    expect(icon.getAttribute("aria-label")).toBe("Type locked");
  });

  it("shows a partial lock when only some genes of a tile are locked", () => {
    setup();
    const icon = screen.getByTestId("gene-tile-corners").querySelector("svg")!;
    expect(icon.getAttribute("data-lock")).toBe("partial");
    expect(icon.getAttribute("aria-label")).toBe("Some genes locked: Corners");
  });

  it("shows an open lock when nothing is locked", () => {
    setup();
    const icon = screen.getByTestId("gene-tile-ink").querySelector("svg")!;
    expect(icon.getAttribute("data-lock")).toBe("open");
    expect(icon.getAttribute("aria-label")).toBe("Unlocked");
  });

  it("opens a tile's editor when the tile is pressed", () => {
    const { onOpen } = setup();
    fireEvent.click(screen.getByTestId("gene-tile-accent"));
    expect(onOpen).toHaveBeenCalledWith("accent");
  });
});

describe("GenesGrid wallpaper tile", () => {
  it("shows a 40px swatch scoped to the current genome's --clay-wallpaper", () => {
    setup();
    const swatch = screen.getByTestId("wallpaper-swatch");
    const current = SHIPPED_GENERATIONS[0]!;
    expect(swatch.className).toContain("size-10");
    expect(swatch.style.getPropertyValue("--clay-wallpaper")).toBe(
      toWallpaperVariables(current)["--clay-wallpaper"],
    );
    expect(screen.getByTestId("gene-tile-wallpaper").contains(swatch)).toBe(true);
    expect(screen.getByTestId("gene-tile-wallpaper").textContent).toContain("Wallpaper");
  });

  it("shows an open lock on the tile when no wallpaper gene is locked", () => {
    setup();
    const icon = screen.getByTestId("gene-tile-wallpaper").querySelector("svg")!;
    expect(icon.getAttribute("data-lock")).toBe("open");
  });

  it("shows a closed lock when every wallpaper gene is locked", () => {
    const wallpaperGenes = GENE_TILES.find((tile) => tile.id === "wallpaper")!.genes;
    setup(wallpaperGenes);
    const icon = screen.getByTestId("gene-tile-wallpaper").querySelector("svg")!;
    expect(icon.getAttribute("data-lock")).toBe("closed");
  });
});

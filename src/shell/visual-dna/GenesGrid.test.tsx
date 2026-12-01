// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadLineage } from "../../core/visual";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { GenesGrid } from "./GenesGrid";
import { SHIPPED_GENERATIONS } from "./shipped-generations";
import { buildVisualDnaModel } from "./visual-dna-model";

const t = createTranslator(en);

function setup() {
  // Arcilla viva is current on a fresh device and locks `type` and `shape.radius`.
  const lineage = loadLineage(SHIPPED_GENERATIONS, []);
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

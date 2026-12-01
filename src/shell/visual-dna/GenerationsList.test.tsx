// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadLineage } from "../../core/visual";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { GenerationsList } from "./GenerationsList";
import { SHIPPED_GENERATIONS } from "./shipped-generations";
import { buildVisualDnaModel } from "./visual-dna-model";

const t = createTranslator(en);

function setup() {
  const lineage = loadLineage(SHIPPED_GENERATIONS, []);
  const { cards } = buildVisualDnaModel(lineage, { t, locale: "en", hoverId: null, draft: null });
  const onRestore = vi.fn();
  const onHover = vi.fn();
  render(<GenerationsList t={t} cards={cards} onRestore={onRestore} onHover={onHover} />);
  const current = cards.find((c) => c.variant === "current")!;
  const other = cards.find((c) => c.variant !== "current")!;
  return { onRestore, onHover, current, other };
}

afterEach(cleanup);

describe("GenerationsList", () => {
  it("restores a card that is not the current one", () => {
    const { onRestore, other } = setup();
    fireEvent.click(screen.getByTestId(`generation-${other.id}`));
    expect(onRestore).toHaveBeenCalledWith(other.id);
  });

  it("does not restore the current card", () => {
    const { onRestore, current } = setup();
    fireEvent.click(screen.getByTestId(`generation-${current.id}`));
    expect(onRestore).not.toHaveBeenCalled();
  });

  it("sets the preview on hover and focus and clears it on leave and blur", () => {
    const { onHover, other } = setup();
    const button = screen.getByTestId(`generation-${other.id}`);
    fireEvent.pointerEnter(button);
    expect(onHover).toHaveBeenLastCalledWith(other.id);
    fireEvent.pointerLeave(button);
    expect(onHover).toHaveBeenLastCalledWith(null);
    fireEvent.focus(button);
    expect(onHover).toHaveBeenLastCalledWith(other.id);
    fireEvent.blur(button);
    expect(onHover).toHaveBeenLastCalledWith(null);
  });
});

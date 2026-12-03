// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { DesktopIcon, type DesktopIconProps } from "./DesktopIcon";
import { iconGrid, ICON_CELL, ICON_PAD } from "./icon-layout";

const t = createTranslator(en);
afterEach(cleanup);

function setup(props: Partial<DesktopIconProps> = {}) {
  const fns = { onSelect: vi.fn(), onOpen: vi.fn(), onDrop: vi.fn(), onDragTarget: vi.fn() };
  render(
    <DesktopIcon
      species="spending"
      title="Spending"
      cell={{ col: 0, row: 0 }}
      grid={iconGrid({ width: 1440, height: 900 }, 3)}
      selected={false}
      tabbable
      t={t}
      {...fns}
      {...props}
    />,
  );
  return { ...fns, button: screen.getByRole("button") };
}

// jsdom's PointerEvent may drop pointer fields, so they are assigned onto the event.
function pointer(
  el: Element,
  type: "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel",
  init: { x?: number; y?: number; pointerType?: string } = {},
): void {
  const event = createEvent[type](el, { pointerId: 1, button: 0, bubbles: true });
  const fields = { clientX: init.x ?? 0, clientY: init.y ?? 0, pointerType: init.pointerType ?? "mouse", pointerId: 1 };
  for (const [k, v] of Object.entries(fields)) Object.defineProperty(event, k, { value: v, configurable: true });
  fireEvent(el, event);
}

describe("DesktopIcon", () => {
  it("has the accessible name and the featured name with a mark", () => {
    const plain = setup();
    expect(plain.button.getAttribute("aria-label")).toBe(t("desktop.icon", { title: "Spending" }));
    expect(screen.queryByTestId("featured-dot")).toBeNull();
    cleanup();
    const featured = setup({ featured: true });
    expect(featured.button.getAttribute("aria-label")).toBe(t("desktop.icon.featured", { title: "Spending" }));
    expect(screen.getByTestId("featured-dot")).not.toBeNull();
  });

  it("a mouse click selects and does not open", () => {
    const { button, onSelect, onOpen } = setup();
    pointer(button, "pointerDown", { x: 10, y: 10 });
    pointer(button, "pointerUp", { x: 10, y: 10 });
    expect(onSelect).toHaveBeenCalledWith("spending");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("a double press opens", () => {
    const { button, onOpen } = setup();
    for (let i = 0; i < 2; i += 1) {
      pointer(button, "pointerDown", { x: 10, y: 10 });
      pointer(button, "pointerUp", { x: 10, y: 10 });
    }
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith("spending");
  });

  it("one touch tap opens", () => {
    const { button, onOpen } = setup();
    pointer(button, "pointerDown", { x: 10, y: 10, pointerType: "touch" });
    pointer(button, "pointerUp", { x: 10, y: 10, pointerType: "touch" });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("Enter opens", () => {
    const { button, onOpen } = setup();
    fireEvent.keyDown(button, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledWith("spending");
  });

  it("a drag past 6px moves and drops at the pointer, without opening", () => {
    const { button, onDrop, onOpen, onDragTarget } = setup();
    pointer(button, "pointerDown", { x: 50, y: 50 });
    pointer(button, "pointerMove", { x: 54, y: 50 });
    expect(onDragTarget).not.toHaveBeenCalled();
    pointer(button, "pointerMove", { x: 50 + ICON_CELL.width, y: 50 });
    expect(button.style.transform).toBe(`translate(${ICON_CELL.width}px, 0px)`);
    expect(onDragTarget).toHaveBeenLastCalledWith({ col: 1, row: 0 });
    pointer(button, "pointerUp", { x: 50 + ICON_CELL.width, y: 50 });
    expect(onDrop).toHaveBeenCalledWith("spending", {
      x: ICON_PAD + ICON_CELL.width / 2 + ICON_CELL.width,
      y: ICON_PAD + ICON_CELL.height / 2,
    });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("pointercancel reverts the drag with no drop", () => {
    const { button, onDrop, onDragTarget } = setup();
    pointer(button, "pointerDown", { x: 50, y: 50 });
    pointer(button, "pointerMove", { x: 200, y: 50 });
    expect(button.style.transform).not.toBe("");
    pointer(button, "pointerCancel", { x: 200, y: 50 });
    expect(button.style.transform).toBe("");
    expect(onDragTarget).toHaveBeenLastCalledWith(null);
    expect(onDrop).not.toHaveBeenCalled();
  });
});

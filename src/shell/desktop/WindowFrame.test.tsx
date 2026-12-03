// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { WindowFrame } from "./WindowFrame";
import type { ManagedWindow, WindowState } from "./window-manager";

afterEach(cleanup);

const base: ManagedWindow = {
  id: "a",
  kind: "app",
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  z: 1,
  openOrder: 1,
  state: "normal",
  restoreRect: null,
};

function frame(windowState: WindowState) {
  return render(
    <WindowFrame
      window={base}
      title="Spending"
      windowState={windowState}
      focused
      t={createTranslator(en)}
      onFocus={vi.fn()}
      onClose={vi.fn()}
      onMinimize={vi.fn()}
      onToggleMaximize={vi.fn()}
      onMoveStart={vi.fn()}
      onResizeStart={vi.fn()}
    >
      <p>content</p>
    </WindowFrame>,
  );
}

describe("WindowFrame window state (3.3, 3.5)", () => {
  it("is hidden and inert while minimized, with its content still mounted", () => {
    const { container } = frame("minimized");
    const section = container.querySelector("section")!;
    expect(section.hasAttribute("hidden")).toBe(true);
    expect(section.hasAttribute("inert")).toBe(true);
    expect(section.getAttribute("data-window-state")).toBe("minimized");
    expect(section.textContent).toContain("content");
  });

  it("is visible and not inert when normal, with a resize handle", () => {
    const { container } = frame("normal");
    const section = container.querySelector("section")!;
    expect(section.hasAttribute("hidden")).toBe(false);
    expect(section.hasAttribute("inert")).toBe(false);
    expect(section.className).toContain("rounded-window");
    expect(container.querySelector("[title='Resize Spending']")).toBeTruthy();
  });

  it("draws no resize handle and no radius while maximized", () => {
    const { container } = frame("maximized");
    const section = container.querySelector("section")!;
    expect(container.querySelector("[title='Resize Spending']")).toBeNull();
    expect(section.className).toContain("rounded-none");
    expect(section.className).not.toContain("rounded-window");
  });
});

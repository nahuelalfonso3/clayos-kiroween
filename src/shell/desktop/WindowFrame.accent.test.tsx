// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { WindowFrame } from "./WindowFrame";
afterEach(cleanup);
const win = { id: "a", kind: "app", x: 0, y: 0, width: 300, height: 300, z: 1 } as never;
function frame(accent?: "accent" | "life" | "muted") {
  return render(
    <WindowFrame
      window={win}
      title="A"
      accent={accent}
      focused
      t={createTranslator(en)}
      onFocus={vi.fn()}
      onClose={vi.fn()}
      onMoveStart={vi.fn()}
      onResizeStart={vi.fn()}
    />,
  );
}
describe("WindowFrame accent (22.1)", () => {
  it("draws a header strip from the token", () => {
    const { container } = frame("life");
    const strip = container.querySelector("[data-window-accent='life']");
    expect(strip?.getAttribute("style")).toContain("--clay-color-life");
  });
  it("draws no strip without an accent", () => {
    expect(frame().container.querySelector("[data-window-accent]")).toBeNull();
  });
});

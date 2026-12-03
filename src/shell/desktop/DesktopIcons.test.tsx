// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { DesktopIcons } from "./DesktopIcons";
import { iconGrid } from "./icon-layout";

const t = createTranslator(en);
// jsdom has no CSS.escape; the species ids used here need no escaping.
beforeEach(() => {
  vi.stubGlobal("CSS", { escape: (s: string) => s });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const icons = [
  { species: "a", title: "Alpha" },
  { species: "b", title: "Beta" },
  { species: "c", title: "Gamma" },
];
// Columns fill top to bottom: a (0,0), b (0,1), c (1,0).
const displayed = new Map([
  ["a", { col: 0, row: 0 }],
  ["b", { col: 0, row: 1 }],
  ["c", { col: 1, row: 0 }],
]);

function Harness() {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <>
      <DesktopIcons
        icons={icons}
        displayed={displayed}
        grid={iconGrid({ width: 1440, height: 900 }, 3)}
        selected={selected}
        t={t}
        onSelect={setSelected}
        onOpen={() => {}}
        onDrop={() => {}}
      />
    </>
  );
}

const icon = (title: string) => screen.getByRole("button", { name: t("desktop.icon", { title }) });

describe("DesktopIcons", () => {
  it("is a named group and Tab enters it on the first icon (the only tab stop)", () => {
    render(<Harness />);
    const group = screen.getByRole("group", { name: t("desktop.icons") });
    const stops = [...group.querySelectorAll<HTMLElement>("button")].filter((b) => b.tabIndex === 0);
    expect(stops).toEqual([icon("Alpha")]);
  });

  it("moves the tab stop to the selected icon", () => {
    render(<Harness />);
    fireEvent.keyDown(icon("Alpha"), { key: "ArrowRight" });
    expect(icon("Gamma").tabIndex).toBe(0);
    expect(icon("Alpha").tabIndex).toBe(-1);
  });

  it("arrow keys move the selection and focus", async () => {
    render(<Harness />);
    icon("Alpha").focus();
    fireEvent.keyDown(icon("Alpha"), { key: "ArrowDown" });
    await screen.findByRole("button", { name: t("desktop.icon", { title: "Beta" }), pressed: true });
    expect(document.activeElement).toBe(icon("Beta"));
    fireEvent.keyDown(icon("Beta"), { key: "ArrowUp" });
    fireEvent.keyDown(icon("Alpha"), { key: "ArrowRight" });
    await screen.findByRole("button", { name: t("desktop.icon", { title: "Gamma" }), pressed: true });
    expect(document.activeElement).toBe(icon("Gamma"));
  });

  it("Escape clears the selection", async () => {
    render(<Harness />);
    fireEvent.keyDown(icon("Alpha"), { key: "ArrowDown" });
    await screen.findByRole("button", { name: t("desktop.icon", { title: "Beta" }), pressed: true });
    fireEvent.keyDown(icon("Beta"), { key: "Escape" });
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });
});

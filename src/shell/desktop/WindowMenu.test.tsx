// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FitnessMode } from "../../core/evolution/types";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { WindowMenu } from "./WindowMenu";

const t = createTranslator(en);

function setup(override: FitnessMode | null = null) {
  const onPick = vi.fn();
  render(<WindowMenu title="Spending" species="spending" override={override} t={t} onPick={onPick} />);
  const button = screen.getByRole("button", { name: "Options for Spending" });
  fireEvent.click(button);
  return { onPick, button };
}

afterEach(cleanup);

describe("WindowMenu", () => {
  it("has a 44px button and three radio items (13.1, 13.2)", () => {
    const { button } = setup();
    expect(button.className).toContain("size-11");
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getAllByRole("menuitemradio").map((i) => i.textContent)).toEqual([
      "Follow system",
      "Focused",
      "Free",
    ]);
  });

  it("checks the current choice", () => {
    setup("free");
    const checked = screen.getAllByRole("menuitemradio").filter((i) => i.getAttribute("aria-checked") === "true");
    expect(checked.map((i) => i.textContent)).toEqual(["Free"]);
  });

  it("checks Follow system when there is no override", () => {
    setup(null);
    expect(screen.getByRole("menuitemradio", { name: "Follow system" }).getAttribute("aria-checked")).toBe("true");
  });

  it('"Free" calls setAppMode(species, "free") (13.3)', () => {
    const { onPick } = setup();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Free" }));
    expect(onPick).toHaveBeenCalledWith("spending", "free");
  });

  it('"Follow system" calls it with null (13.4)', () => {
    const { onPick } = setup("free");
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Follow system" }));
    expect(onPick).toHaveBeenCalledWith("spending", null);
  });

  it("Escape closes the menu and returns focus to the button", () => {
    const { button } = setup();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});

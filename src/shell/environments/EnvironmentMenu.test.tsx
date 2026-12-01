// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixedClock } from "../../core/time/clock";
import type { EnvironmentId } from "../../core/environments";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { TopBar } from "../topbar/TopBar";
import type { EnvironmentView } from "./environment-host";

const t = createTranslator(en);
const REASON = "It's 7:00, so your morning apps come first and everything else can wait.";

function view(pin: EnvironmentId | null): EnvironmentView {
  return {
    state: {
      current: pin ?? "morning",
      since: "2025-11-26T07:00:00Z",
      pin,
      hold: null,
      homeLook: null,
      lookHabits: {},
      appRules: {},
    },
    blocks: [],
    lastImport: null,
    reason: REASON,
    featured: [],
  };
}

function open(pin: EnvironmentId | null = null) {
  const onPin = vi.fn();
  const onUnpin = vi.fn();
  render(
    <TopBar
      clock={fixedClock(new Date("2025-11-26T07:42:10Z"))}
      t={t}
      timeZone="UTC"
      environment={view(pin)}
      onPin={onPin}
      onUnpin={onUnpin}
    />,
  );
  const chip = screen.getByRole("button", { name: /environment, since/ });
  fireEvent.click(chip);
  return { chip, onPin, onUnpin };
}

afterEach(cleanup);

describe("EnvironmentMenu", () => {
  it("shows the Switch_Reason as text and one radio item per Environment (5.3, 5.6)", () => {
    const { chip } = open();
    expect(chip.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("menu", { name: "Environment" })).toBeTruthy();
    expect(screen.getByText(REASON)).toBeTruthy();
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(4);
    expect(screen.getByRole("menuitemradio", { name: "Keep Study" })).toBeTruthy();
  });

  it("moves between items with the arrow keys", () => {
    open();
    const items = screen.getAllByRole("menuitemradio");
    const menu = screen.getByRole("menu");
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(items[3]);
  });

  it("closes on Escape and returns focus to the chip (5.6)", () => {
    const { chip } = open();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(chip);
  });

  it("picking Study calls pin('study') and closes (5.4)", () => {
    const { onPin } = open();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Keep Study" }));
    expect(onPin).toHaveBeenCalledWith("study");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("shows the unpin item only while pinned and calls unpin (5.3, 5.5)", () => {
    cleanup();
    open(null);
    expect(screen.queryByRole("menuitem", { name: /Unpin/ })).toBeNull();
    cleanup();
    const { onUnpin } = open("study");
    expect(screen.getByRole("menuitemradio", { name: "Keep Study" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("menuitem", { name: "Unpin and let the clock decide" }));
    expect(onUnpin).toHaveBeenCalled();
  });
});

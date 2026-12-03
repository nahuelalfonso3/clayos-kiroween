// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { Dock } from "./Dock";

const t = createTranslator(en);
const apps = [
  { id: "7-minute-workout", species: "7-minute-workout" },
  { id: "spending", species: "spending" },
  { id: "dev-news", species: "dev-news" },
];

function setup(open: string[] = []) {
  const cb = { onOpenApp: vi.fn(), onNewApp: vi.fn(), onOpenPlaceholder: vi.fn() };
  const utils = render(<Dock apps={apps} openAppIds={new Set(open)} t={t} {...cb} />);
  return { ...utils, ...cb };
}

afterEach(cleanup);

describe("Dock", () => {
  it("lists app tiles in order with monograms, then new, lab and fossil tiles (7.2, 7.3, 7.4)", () => {
    setup();
    const labels = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual([
      "Open 7-Minute Workout",
      "Open Spending",
      "Open Dev News",
      "Ask for a new app",
      "Open the Evolution lab",
      "Open the Fossil record",
      "Open Visual DNA",
      "Open Settings",
    ]);
    const monograms = screen.getAllByRole("button").slice(0, 3).map((b) => b.textContent);
    expect(monograms).toEqual(["Wo", "Sp", "Dn"]);
  });

  it("marks only apps with an open window (7.2)", () => {
    setup(["spending"]);
    const dots = screen.getAllByTestId("open-dot").map((d) => d.getAttribute("data-open"));
    expect(dots).toEqual(["false", "true", "false"]);
  });

  it("calls onOpenApp with the app id", () => {
    const { onOpenApp } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Open Dev News" }));
    expect(onOpenApp).toHaveBeenCalledWith("dev-news");
  });

  it("calls the New_App_Tile callback (7.5)", () => {
    const { onNewApp } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ask for a new app" }));
    expect(onNewApp).toHaveBeenCalledTimes(1);
  });

  it("calls the placeholder callbacks (7.6, 7.7)", () => {
    const { onOpenPlaceholder } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Open the Evolution lab" }));
    fireEvent.click(screen.getByRole("button", { name: "Open the Fossil record" }));
    expect(onOpenPlaceholder).toHaveBeenNthCalledWith(1, "evolution-lab");
    expect(onOpenPlaceholder).toHaveBeenNthCalledWith(2, "fossil-record");
  });

  it("puts the Visual_DNA_Tile right after the Fossil_Record_Tile, 44px target (1.1)", () => {
    setup();
    const buttons = screen.getAllByRole("button");
    const fossil = screen.getByRole("button", { name: "Open the Fossil record" });
    const tile = screen.getByRole("button", { name: "Open Visual DNA" });
    expect(buttons.indexOf(tile)).toBe(buttons.indexOf(fossil) + 1);
    expect(tile.className).toContain("h-11");
    expect(tile.className).toContain("w-11");
  });

  it("puts the Settings_Tile right after the Visual_DNA_Tile, found by dock.settings, 44px target (6.2, 14.1)", () => {
    const { onOpenPlaceholder } = setup();
    const buttons = screen.getAllByRole("button");
    const dna = screen.getByRole("button", { name: t("dock.visual-dna") });
    const settings = screen.getByRole("button", { name: t("dock.settings") });
    expect(buttons.indexOf(settings)).toBe(buttons.indexOf(dna) + 1);
    expect(settings.className).toContain("h-11");
    expect(settings.className).toContain("w-11");
    fireEvent.click(settings);
    expect(onOpenPlaceholder).toHaveBeenCalledWith("settings");
  });

  it("calls the placeholder callback with visual-dna", () => {
    const { onOpenPlaceholder } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Open Visual DNA" }));
    expect(onOpenPlaceholder).toHaveBeenCalledWith("visual-dna");
  });

  it("names the navigation landmark (7.9)", () => {
    setup();
    expect(screen.getByRole("navigation", { name: "Apps" })).toBeTruthy();
  });
});
describe("Dock accent (22.1)", () => {
  it("colors a tile from its accent token and leaves others alone", () => {
    render(
      <Dock
        apps={[
          { id: "a", species: "alpha", accent: "life" },
          { id: "b", species: "beta" },
        ]}
        openAppIds={new Set()}
        t={t}
        onOpenApp={vi.fn()}
        onNewApp={vi.fn()}
        onOpenPlaceholder={vi.fn()}
      />,
    );
    const [a, b] = screen.getAllByRole("button");
    expect(a?.getAttribute("data-accent")).toBe("life");
    expect(a?.getAttribute("style")).toContain("--clay-color-life-soft");
    expect(b?.getAttribute("data-accent")).toBeNull();
  });
});

describe("Dock minimized apps (3.4)", () => {
  it("shows a ring and the minimized name only for a minimized app", () => {
    render(
      <Dock
        apps={apps}
        openAppIds={new Set(["spending", "dev-news"])}
        minimizedAppIds={new Set(["spending"])}
        t={t}
        onOpenApp={vi.fn()}
        onNewApp={vi.fn()}
        onOpenPlaceholder={vi.fn()}
      />,
    );
    const tile = screen.getByRole("button", { name: "Open Spending, minimized" });
    expect(tile.getAttribute("data-minimized")).toBe("true");
    expect(tile.getAttribute("data-app-tile-id")).toBe("spending");
    expect(screen.getByRole("button", { name: "Open Dev News" }).getAttribute("data-minimized")).toBeNull();
    const dots = screen.getAllByTestId("open-dot").map((d) => d.getAttribute("data-ring"));
    expect(dots).toEqual([null, "true", null]);
    expect(screen.getAllByTestId("open-dot")[1]?.className).toContain("bg-transparent");
  });
});

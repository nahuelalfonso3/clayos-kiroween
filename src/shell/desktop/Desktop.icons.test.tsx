// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixedClock } from "../../core/time/clock";
import { DEMO_GENOMES } from "../../demo/genomes";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { Desktop } from "./Desktop";
import { openLauncher } from "./testing/launcher";
import { ICON_CELL, ICON_PAD } from "./icon-layout";

// Example tests for the Desktop_Icons on the demo Profile (clayos-os-layer Requirements 2.1, 2.3, 2.4, 2.6).
// The week is the bundled one (the `week` prop is left out); IndexedDB is fake-indexeddb.

const t = createTranslator(en);
const clock = fixedClock(new Date("2027-01-10T12:00:00.000Z"));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const genome = {
  ...DEMO_GENOMES[2]!,
  id: "reading-log-v1",
  species: "reading-log",
  purpose: "Keep track of what you read",
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/birth" ? json({ classification: "buildable", genome, origin: "model" }) : json({}, 503),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ready = () => waitFor(() => expect(document.querySelector('[data-store-ready="true"]')).not.toBeNull());
const dock = () => screen.getByRole("navigation", { name: t("dock.label") });
const systemLabels = [
  t("dock.new-app"),
  t("dock.evolution-lab"),
  t("dock.fossil-record"),
  t("dock.visual-dna"),
  t("dock.settings"),
];
const dockUserLabels = () =>
  within(dock())
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? "")
    .filter((l) => !systemLabels.includes(l));
const iconSpecies = () =>
  [...document.querySelectorAll<HTMLElement>("[data-icon-species]")].map((el) => el.dataset.iconSpecies!);
const iconEl = (species: string) => document.querySelector<HTMLElement>(`[data-icon-species="${species}"]`);

function pointer(el: Element, type: "pointerDown" | "pointerMove" | "pointerUp", x: number, y: number): void {
  const event = createEvent[type](el, { pointerId: 1, button: 0, bubbles: true });
  for (const [k, v] of Object.entries({ clientX: x, clientY: y, pointerType: "mouse", pointerId: 1 })) {
    Object.defineProperty(event, k, { value: v, configurable: true });
  }
  fireEvent(el, event);
}

describe("Desktop_Icons on the demo Profile", () => {
  it("shows one icon per Dock user app and none for the system tiles", async () => {
    render(<Desktop clock={clock} />);
    await ready();
    await waitFor(() => expect(iconSpecies().length).toBeGreaterThan(1));
    const apps = dockUserLabels();
    expect(iconSpecies()).toHaveLength(apps.length);
    for (const species of iconSpecies()) {
      expect(apps.some((l) => l === t("dock.open-app", { title: iconEl(species)!.getAttribute("aria-label") ?? "" }))).toBe(true);
    }
    const group = screen.getByRole("group", { name: t("desktop.icons") });
    for (const label of [
      t("lab.title"),
      t("placeholder.fossil-record.title"),
      t("visual.title"),
      t("settings.title"),
    ]) {
      expect(within(group).queryByText(label)).toBeNull();
    }
  });

  it("keeps positions across a remount", async () => {
    const first = render(<Desktop clock={clock} />);
    await ready();
    await waitFor(() => expect(iconSpecies().length).toBeGreaterThan(1));
    const species = iconSpecies();
    const moved = species[0]!;
    const targetRow = 1; // two icons: the one-column grid has two rows
    // A drop is ignored until the saved layout has loaded (it loads right after the store is ready).
    await new Promise((r) => setTimeout(r, 200));
    const before = iconEl(moved)!.style.top;
    // In jsdom the Work_Area is 0×0, so the grid is one column: drag straight down.
    const from = iconEl(moved)!;
    pointer(from, "pointerDown", 50, 50);
    pointer(from, "pointerMove", 50, 50 + targetRow * ICON_CELL.height);
    pointer(from, "pointerUp", 50, 50 + targetRow * ICON_CELL.height);
    const top = `${ICON_PAD + targetRow * ICON_CELL.height}px`;
    await waitFor(() => expect(iconEl(moved)!.style.top).toBe(top));
    expect(before).not.toBe(top);

    await new Promise((r) => setTimeout(r, 200)); // let the queued write reach IndexedDB

    first.unmount();
    render(<Desktop clock={clock} />);
    await ready();
    // The icon first shows at its default cell, then moves once the saved layout has loaded.
    await waitFor(() => expect(iconEl(moved)?.style.top).toBe(top));
  });

  it("removes the icon of an app whose birth is undone", async () => {
    render(<Desktop week={null} clock={clock} />);
    await ready();
    fireEvent.change(await openLauncher(), { target: { value: "a reading log" } });
    fireEvent.click(screen.getByRole("button", { name: t("request-bar.submit") }));
    await waitFor(() => expect(iconEl("reading-log")).not.toBeNull(), { timeout: 3000 });
    fireEvent.click(screen.getAllByRole("button", { name: t("notification.undo") })[0]!);
    await waitFor(() => expect(iconEl("reading-log")).toBeNull());
  });
});

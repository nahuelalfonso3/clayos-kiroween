// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixedClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { FIXTURE_MUTATION_CACHE } from "../../pages/api/_mutate/testing/fixture-mutation-cache";
import { createTourRecordStore, type TourRecordStore } from "../judge-tour/tour-record";
import { appTitle } from "./app-identity";
import { openLauncher } from "./testing/launcher";
import { Desktop } from "./Desktop";

// Example tests for the Judge_Tour on the Desktop (clayos-judges Requirements 6.1, 6.3 to 6.7, 7.1, 7.2, 7.4, 7.5).
// IndexedDB is fake-indexeddb, the Bundled_Cache mutations are the fixture ones, and no week loads (`week={null}`).

const holder = vi.hoisted(() => ({ mutations: [] as unknown[] }));
vi.mock("../../ai/bundled-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../ai/bundled-cache")>();
  return {
    ...actual,
    get BUNDLED_MUTATIONS() {
      return holder.mutations;
    },
  };
});

const t = createTranslator(en);
const clock = fixedClock(new Date("2027-01-10T12:00:00.000Z"));

let tourStore: TourRecordStore;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  holder.mutations = [...FIXTURE_MUTATION_CACHE];
  tourStore = createTourRecordStore();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = () => render(<Desktop week={null} clock={clock} random={createRandom(5)} tourRecordStore={tourStore} />);
const ready = () => waitFor(() => expect(document.querySelector('[data-store-ready="true"]')).not.toBeNull());
const dock = () => screen.getByRole("navigation", { name: t("dock.label") });
const card = () => screen.queryByRole("region", { name: t("tour.title") });
const showsCard = () => waitFor(() => expect(card()).not.toBeNull());
const step = (key: string) => within(card()!).getByRole("button", { name: t(key) });
const winEl = (id: string) => document.querySelector<HTMLElement>(`[data-window-id="${id}"]`);
const openSettings = () => fireEvent.click(within(dock()).getByRole("button", { name: t("dock.settings") }));
const dockTile = (species: string) =>
  within(dock()).getByRole("button", { name: t("dock.open-app", { title: appTitle(species) }) });
const ownProfileStarted = async () => {
  openSettings();
  fireEvent.click(await screen.findByRole("button", { name: t("profile.start") }));
  await waitFor(() =>
    expect(document.querySelector("[data-profile]")!.getAttribute("data-profile")).not.toBe("demo"),
  );
};

describe("the Judge_Tour on the Desktop", () => {
  it("shows the card on a first open", async () => {
    mount();
    await showsCard();
    expect(within(card()!).getAllByRole("button")).toHaveLength(4);
  });

  it("Ask for an app opens the Launcher with the field focused", async () => {
    mount();
    await ready();
    await showsCard();
    fireEvent.click(step("tour.ask"));
    const dialog = await screen.findByRole("dialog", { name: t("launcher.label") });
    const field = within(dialog).getByLabelText(t("request-bar.label"));
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(card()).not.toBeNull();
  });

  it("opens the Mutate_Ready_App window with focus on Mutate now", async () => {
    mount();
    await ready();
    await showsCard();
    // The recorder and its Specimens arrive after the store, at a pace that depends on load.
    // Press the step until the app is ready instead of sleeping a fixed time.
    await waitFor(
      () => {
        if (!document.querySelector("[data-window-id] [data-testid='mutate-now']")) fireEvent.click(step("tour.mutate"));
        const open = document.querySelector<HTMLElement>("[data-window-id] [data-testid='mutate-now']");
        expect(open).not.toBeNull();
        expect(document.activeElement).toBe(open);
      },
      { timeout: 4000 },
    );
    expect(screen.queryByText(t("tour.needs-app"))).toBeNull();
  });

  it("focuses the Request_Bar and shows the needs-app line when no app is ready", async () => {
    holder.mutations = [];
    mount();
    await ready();
    await showsCard();
    fireEvent.click(step("tour.mutate"));
    const field = await openLauncher();
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(await screen.findByText(t("tour.needs-app"))).not.toBeNull();
    expect(document.querySelector("[data-window-id]")).toBeNull();
  });

  it("opens the Visual_DNA_Window and focuses it on a second press", async () => {
    mount();
    await ready();
    await showsCard();
    fireEvent.click(step("tour.visual"));
    await waitFor(() => expect(winEl("visual-dna")).not.toBeNull());
    // Open another window so the Visual DNA window loses focus, then press the step again.
    fireEvent.click(dockTile("spending"));
    await waitFor(() => expect(winEl("spending-v1")).not.toBeNull());
    fireEvent.click(step("tour.visual"));
    await waitFor(() => expect(document.querySelectorAll('[data-window-id="visual-dna"]')).toHaveLength(1));
    await waitFor(() => expect(winEl("visual-dna")!.contains(document.activeElement) || winEl("visual-dna")!.getAttribute("data-focused") === "true").toBe(true));
  });

  it("keeps a Dock tile clickable while the card shows", async () => {
    mount();
    await ready();
    await showsCard();
    fireEvent.click(dockTile("spending"));
    await waitFor(() => expect(winEl("spending-v1")).not.toBeNull());
    expect(card()).not.toBeNull();
  });

  it("hides the card when dismissed, and a remount keeps it hidden", async () => {
    const first = mount();
    await showsCard();
    fireEvent.click(within(card()!).getByRole("button", { name: t("tour.dismiss") }));
    await waitFor(() => expect(card()).toBeNull());
    await waitFor(async () => expect(await tourStore.read()).toEqual({ dismissed: true }));
    first.unmount();
    mount();
    await ready();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(card()).toBeNull();
  });

  it("keeps the card hidden after switching to an Own_Profile", async () => {
    await tourStore.write({ dismissed: true });
    mount();
    await ready();
    expect(card()).toBeNull();
    await ownProfileStarted();
    await ready();
    expect(card()).toBeNull();
  });

  it("shows the card again from Settings, leaves the record dismissed, and a remount hides it", async () => {
    await tourStore.write({ dismissed: true });
    const first = mount();
    await ready();
    expect(card()).toBeNull();
    openSettings();
    fireEvent.click(await screen.findByRole("button", { name: t("settings.show-tour") }));
    await showsCard();
    expect(await tourStore.read()).toEqual({ dismissed: true });
    first.unmount();
    mount();
    await ready();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(card()).toBeNull();
  });
});

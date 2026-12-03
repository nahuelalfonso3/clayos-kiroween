// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROFILE_ID, isOwnProfileId } from "../../core/store";
import type { Clock } from "../../core/time/clock";
import { DEMO_GENOMES } from "../../demo/genomes";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { openLauncher } from "./testing/launcher";
import { appTitle } from "./app-identity";
import { Desktop } from "./Desktop";

const t = createTranslator(en);
const at = (hour: number): Clock => ({ now: () => new Date(2026, 10, 30, hour, 0, 0) });
const genome = {
  ...DEMO_GENOMES[2]!,
  id: "reading-log-v1",
  species: "reading-log",
  purpose: "Keep track of what you read",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let birthBodies: Array<{ text: string; profileId: string }>;

beforeEach(() => {
  // A fresh IndexedDB per test: the Device_Record and the Profile store start empty.
  globalThis.indexedDB = new IDBFactory();
  birthBodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/birth") {
        birthBodies.push(JSON.parse(String(init?.body)));
        return json({ classification: "buildable", genome, origin: "model" });
      }
      return json({}, 503);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ready = () => waitFor(() => expect(document.querySelector('[data-store-ready="true"]')).not.toBeNull());
const profile = () => document.querySelector("[data-profile]")!.getAttribute("data-profile");
const dock = () => screen.getByRole("navigation", { name: t("dock.label") });
const dockLabels = () =>
  within(dock())
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label"));
const demoTile = (i: number) => t("dock.open-app", { title: appTitle(DEMO_GENOMES[i]!.species) });
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
const settingsTile = () => within(dock()).getByRole("button", { name: t("dock.settings") });
const openSettings = () => fireEvent.click(settingsTile());
const windowEl = (id: string) => document.querySelector(`[data-window-id="${id}"]`);

async function startOwn(): Promise<void> {
  await ready();
  openSettings();
  await press(t("profile.start"));
  await waitFor(() => expect(isOwnProfileId(profile() ?? "")).toBe(true));
  await ready();
}

describe("Desktop profile flow", () => {
  it("starts in the demo when there is no Device_Record", async () => {
    render(<Desktop week={null} clock={at(9)} />);
    await ready();
    expect(profile()).toBe(DEMO_PROFILE_ID);
    expect(dockLabels()).toContain(demoTile(0));
  });

  it("Start your own ClayOS closes windows, empties the Dock, posts the welcome and focuses the Request_Bar", async () => {
    render(<Desktop week={null} clock={at(9)} />);
    await ready();
    fireEvent.click(within(dock()).getByRole("button", { name: demoTile(0) }));
    expect(windowEl(DEMO_GENOMES[0]!.id)).not.toBeNull();

    await startOwn();

    expect(document.querySelector("[data-window-id]")).toBeNull();
    for (let i = 0; i < DEMO_GENOMES.length; i++) expect(dockLabels()).not.toContain(demoTile(i));
    expect(dockLabels()).toContain(t("dock.settings"));
    await screen.findByText(t("profile.born.title"));
    expect(document.activeElement).toBe(await openLauncher());
  });

  it("sends the Own_Profile id in a birth request", async () => {
    render(<Desktop week={null} clock={at(9)} />);
    await startOwn();
    const own = profile();
    fireEvent.change(await openLauncher(), { target: { value: "a reading log" } });
    await press(t("request-bar.submit"));
    await waitFor(() => expect(birthBodies).toHaveLength(1));
    expect(birthBodies[0]!.profileId).toBe(own);
  });

  it("Back to the demo restores the Demo_Genomes and Open my ClayOS returns to the Own_Profile", async () => {
    render(<Desktop week={null} clock={at(9)} />);
    await startOwn();
    const own = profile();

    openSettings();
    await press(t("profile.back-to-demo"));
    await waitFor(() => expect(profile()).toBe(DEMO_PROFILE_ID));
    await ready();
    expect(dockLabels()).toContain(demoTile(0));

    openSettings();
    await press(t("profile.open-own"));
    await waitFor(() => expect(profile()).toBe(own));
    expect(dockLabels()).not.toContain(demoTile(0));
  });

  it("opening the demo at 22:00 lands in Night without a switch Notification", async () => {
    render(<Desktop week={null} clock={at(22)} />);
    await ready();
    const title = t("environment.switched.title", { name: t("environment.name.night") });
    expect((await screen.findAllByText(t("environment.name.night"))).length).toBeGreaterThan(0);
    expect(screen.queryByText(title)).toBeNull();
  });

  it("the Settings_Tile opens the Settings_Window and a second press focuses it", async () => {
    render(<Desktop week={null} clock={at(9)} />);
    await ready();
    openSettings();
    const settings = await screen.findByRole("region", { name: t("settings.title") });
    expect(settings.getAttribute("data-focused")).toBe("true");

    fireEvent.click(within(dock()).getByRole("button", { name: demoTile(0) }));
    await waitFor(() => expect(screen.getByRole("region", { name: t("settings.title") }).getAttribute("data-focused")).toBe("false"));

    openSettings();
    await waitFor(() => expect(screen.getByRole("region", { name: t("settings.title") }).getAttribute("data-focused")).toBe("true"));
    expect(document.querySelectorAll('[data-window-id="settings"]')).toHaveLength(1);
  });

  it("Share my week opens the Share_Window; What I know about you opens the Memory_Window", async () => {
    render(<Desktop week={null} clock={at(9)} />);
    await ready();
    openSettings();
    await press(t("settings.open-share"));
    expect(await screen.findByRole("region", { name: t("share.title") })).not.toBeNull();
    await press(t("settings.open-memory"));
    expect(await screen.findByRole("region", { name: t("memory.title") })).not.toBeNull();
  });
});

describe("Desktop wallpaper", () => {
  it("paints the desktop root with clay-wallpaper instead of bg-ground", async () => {
    render(<Desktop week={null} clock={at(9)} />);
    await ready();
    const root = document.querySelector("[data-profile]")!;
    expect(root.classList.contains("clay-wallpaper")).toBe(true);
    expect(root.classList.contains("bg-ground")).toBe(false);
  });
});

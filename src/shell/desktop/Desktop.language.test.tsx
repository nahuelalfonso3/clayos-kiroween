// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROFILE_ID, createInMemoryStore } from "../../core/store";
import { buildFixtureWeek } from "../../core/simulation/testing/fixture-week";
import { SimulatedWeekSchema, type ParsedSimulatedWeek } from "../../core/simulation/week-schema";
import { fixedClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import { DEMO_GENOMES } from "../../demo/genomes";
import en from "../../i18n/en.json";
import es from "../../i18n/es.json";
import { createTranslator } from "../../i18n/translate";
import { I18nProvider, useI18n } from "../i18n/I18nProvider";
import { createDeviceRecordStore } from "../profile/device-record";
import { openLauncher } from "./testing/launcher";
import { appTitle } from "./app-identity";
import { ProfileDesktop, type InstalledApp, type RequestHandler } from "./ProfileDesktop";

// The Settings_Window language control arrives in task 5.5, so the switch here goes through the
// provider's `setSetting`, from a small control placed next to the desktop under the same provider.

const te = createTranslator(en);
const tes = createTranslator(es);
const clock = fixedClock(new Date("2026-11-30T09:00:00.000Z"));
const HYPOTHESIS = "Show the week's total before the list";
const genome = {
  ...DEMO_GENOMES[1]!,
  id: "reading-log-v1",
  species: "reading-log",
  purpose: "Keep track of what you read",
  hypothesis: HYPOTHESIS,
};
const apps: InstalledApp[] = [
  { id: genome.id, species: genome.species, gen: genome.gen, born: new Date(genome.born), genome },
];

function Switcher() {
  const { setSetting } = useI18n();
  return (
    <button type="button" data-testid="to-es" onClick={() => void setSetting("es")}>
      to-es
    </button>
  );
}

function tree(opts: {
  device: ReturnType<typeof createDeviceRecordStore>;
  boot: ReturnType<typeof createInMemoryStore>;
  week: ParsedSimulatedWeek | null;
  unsaved?: boolean;
  onRequest?: RequestHandler;
}) {
  return (
    <I18nProvider device={opts.device} navigatorLanguage="en-US">
      <Switcher />
      <ProfileDesktop
        profileId={DEMO_PROFILE_ID}
        boot={opts.boot}
        hasOwnProfile={false}
        unsaved={opts.unsaved ?? false}
        onStartOwn={() => {}}
        onBackToDemo={() => {}}
        onOpenOwn={() => {}}
        clock={clock}
        random={createRandom(7)}
        week={opts.week}
        {...(opts.week === null ? { installedApps: apps } : {})}
        {...(opts.onRequest ? { onRequest: opts.onRequest } : {})}
      />
    </I18nProvider>
  );
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ready = () => waitFor(() => expect(document.querySelector('[data-store-ready="true"]')).not.toBeNull());
const switchToSpanish = async () => {
  fireEvent.click(screen.getByTestId("to-es"));
  await waitFor(() => expect(document.documentElement.lang).toBe("es"));
};

describe("Desktop live language switch (Requirements 6.2 to 6.5)", () => {
  it("keeps the window, its position and the store records; translates the shell; leaves user text as written", async () => {
    const device = createDeviceRecordStore();
    const boot = createInMemoryStore();
    const { rerender } = render(tree({ device, boot, week: null }));
    await ready();

    fireEvent.click(
      within(screen.getByRole("navigation", { name: te("dock.label") })).getByRole("button", {
        name: te("dock.open-app", { title: appTitle(genome.species) }),
      }),
    );
    const win = () => document.querySelector<HTMLElement>(`[data-window-id="${genome.id}"]`);
    await waitFor(() => expect(win()).not.toBeNull());
    const before = { left: win()!.style.left, top: win()!.style.top, width: win()!.style.width };
    const read = async () => JSON.stringify(await boot.store.read(DEMO_PROFILE_ID, "specimens"));
    await waitFor(async () => expect(await read()).not.toBe("[]"));
    const recordsBefore = await read();
    const element = win();

    await switchToSpanish();

    // Same window, same place, same records.
    expect(win()).toBe(element);
    expect({ left: win()!.style.left, top: win()!.style.top, width: win()!.style.width }).toEqual(before);
    expect(await read()).toBe(recordsBefore);
    // The window title comes from the species, not from the catalog.
    expect(win()!.getAttribute("aria-label")).toBe(appTitle(genome.species));

    // Request_Bar in Spanish.
    expect(await openLauncher({ label: tes("request-bar.label"), newAppLabel: tes("dock.new-app") })).not.toBeNull();
    expect(screen.getByRole("option", { name: tes("request-bar.suggestion-1") })).not.toBeNull();

    // A Notification posted after the switch is in Spanish.
    rerender(tree({ device, boot, week: null, unsaved: true }));
    await screen.findByText(tes("profile.unsaved.title"));
    expect(screen.queryByText(te("profile.unsaved.title"))).toBeNull();

    // The hypothesis keeps its words in the Evolution lab.
    fireEvent.click(screen.getByRole("button", { name: tes("dock.evolution-lab") }));
    await waitFor(() => expect(document.querySelector('[data-window-id="evolution-lab"]')).not.toBeNull());
    const lab = document.querySelector<HTMLElement>('[data-window-id="evolution-lab"]')!;
    await waitFor(() => expect(within(lab).getAllByText(HYPOTHESIS).length).toBeGreaterThan(0));
  });

  it("a Spanish Suggestion_Chip sends the English request", async () => {
    const onRequest = vi.fn();
    const device = createDeviceRecordStore();
    const boot = createInMemoryStore();
    render(tree({ device, boot, week: null, onRequest }));
    await ready();
    await switchToSpanish();

    await openLauncher({ label: es["request-bar.label"], newAppLabel: es["dock.new-app"] });
    fireEvent.click(screen.getByRole("option", { name: es["request-bar.suggestion-1"] }));

    expect(onRequest).toHaveBeenCalledOnce();
    expect(onRequest.mock.calls[0]![0]).toMatchObject({ text: en["request-bar.suggestion-1"], source: "suggestion" });
  });

  it("shows the Simulated_Label in Spanish", async () => {
    const week = SimulatedWeekSchema.parse(JSON.parse(JSON.stringify(await buildFixtureWeek())));
    const device = createDeviceRecordStore();
    const boot = createInMemoryStore();
    render(tree({ device, boot, week }));
    await ready();
    await waitFor(() => expect(document.querySelector('[data-demo-week="true"]')).not.toBeNull());

    await switchToSpanish();

    fireEvent.click(screen.getByRole("button", { name: tes("dock.evolution-lab") }));
    const labels = await screen.findAllByTestId("simulated-label");
    for (const label of labels) expect(label.textContent).toBe(es["simulated.label"]);
  });
});

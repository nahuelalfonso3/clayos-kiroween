// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildFixtureWeek } from "../../core/simulation/testing/fixture-week";
import { SimulatedWeekSchema, type ParsedSimulatedWeek } from "../../core/simulation/week-schema";
import { DEMO_PROFILE_ID, isOwnProfileId } from "../../core/store";
import { fixedClock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { openLauncher } from "./testing/launcher";
import { appTitle } from "./app-identity";
import { Desktop } from "./Desktop";

// Example tests for the demo Profile with the Simulated_Week (clayos-judges Requirements 12.3, 12.5 to 12.9).
// The week comes from the fixture run through the `week` prop; IndexedDB is fake-indexeddb; fetch is a spy.

const t = createTranslator(en);
const clock = fixedClock(new Date("2027-01-10T12:00:00.000Z"));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type Specimen = { id: string; species: string; status: string; genome: Record<string, unknown> & { id: string; species: string } };
let week: ParsedSimulatedWeek;
let specimens: Specimen[];
let fossils: Specimen[];
let aliveSpecies: string[];
let fetchCalls: string[];
let birthGenome: Specimen["genome"] | null;

beforeAll(async () => {
  week = SimulatedWeekSchema.parse(JSON.parse(JSON.stringify(await buildFixtureWeek())));
  specimens = week.records.specimens as unknown as Specimen[];
  fossils = specimens.filter((s) => s.status === "fossil" || s.status === "extinct");
  aliveSpecies = [...new Set(specimens.filter((s) => s.status === "alive" || s.status === "on trial").map((s) => s.species))];
});

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  fetchCalls = [];
  birthGenome = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      fetchCalls.push(String(url));
      if (url === "/api/birth" && birthGenome) {
        return json({ classification: "buildable", genome: birthGenome, origin: "model" });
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
const dock = () => screen.getByRole("navigation", { name: t("dock.label") });
const dockLabels = () =>
  within(dock())
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label"));
const tile = (species: string) => t("dock.open-app", { title: appTitle(species) });
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

describe("the demo Profile with the Simulated_Week", () => {
  it("shows the Week_Incumbents in the Dock and posts no Notification for week events", async () => {
    render(<Desktop week={week} clock={clock} />);
    await ready();
    expect(aliveSpecies.length).toBeGreaterThan(0);
    await waitFor(() => expect(dockLabels()).toContain(tile(aliveSpecies[0]!)));
    for (const species of aliveSpecies) expect(dockLabels()).toContain(tile(species));
    expect(document.querySelector("[data-demo-week]")?.getAttribute("data-demo-week")).toBe("true");

    // Let the hosts and the first tick settle, then read every Notification that was posted.
    await waitFor(() => expect(document.querySelector('[data-seeded="true"]')).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 100));
    const text = screen.getByRole("region", { name: t("notification.region") }).textContent ?? "";
    for (const f of fossils) {
      expect(text).not.toContain(t("evolution.extinct.title", { app: appTitle(f.species), version: (f as { version?: number }).version ?? 0 }));
    }
    for (const s of week.records.selections) expect(text).not.toContain((s as { sentence: string }).sentence);
    expect(text).not.toContain(t("evolution.dividing.title", { from: 1, to: 2 }));
  });

  it("lists the week's Fossils in the Evolution_Lab's Fossil_Record", async () => {
    expect(fossils.length).toBeGreaterThan(0);
    render(<Desktop week={week} clock={clock} />);
    await ready();
    await waitFor(() => expect(dockLabels()).toContain(tile(aliveSpecies[0]!)));
    fireEvent.click(within(dock()).getByRole("button", { name: t("dock.fossil-record") }));
    for (const f of fossils) expect(await screen.findByTestId(`fossil-${f.id}`)).not.toBeNull();
  });

  it("gives a birth whose answer takes a Fossil's id the next free id", async () => {
    const fossil = fossils[0]!;
    birthGenome = { ...fossil.genome };
    render(<Desktop week={week} clock={clock} />);
    await ready();
    await waitFor(() => expect(dockLabels()).toContain(tile(aliveSpecies[0]!)));
    fireEvent.change(await openLauncher(), { target: { value: "bring it back as new" } });
    await press(t("request-bar.submit"));
    const freeId = `${fossil.species}-2-v1`;
    await waitFor(() => expect(document.querySelector(`[data-window-id="${freeId}"]`)).not.toBeNull());
    expect(document.querySelector(`[data-window-id="${fossil.id}"]`)).toBeNull();
  });

  it("lists Learned_Facts with their Fact_Source in the Memory_Window", async () => {
    render(<Desktop week={week} clock={clock} />);
    await ready();
    await waitFor(() => expect(dockLabels()).toContain(tile(aliveSpecies[0]!)));
    fireEvent.click(within(dock()).getByRole("button", { name: t("dock.settings") }));
    await press(t("settings.open-memory"));
    const memory = await screen.findByRole("region", { name: t("memory.title") });
    const sources = [
      t("memory.source.learned"),
      t("memory.source.you-changed-look"),
      t("memory.source.i-changed-look"),
      t("memory.source.from-use-of-app", { app: "" }).trim(),
    ];
    await waitFor(() => {
      expect(within(memory).queryByText(t("memory.empty"))).toBeNull();
      expect(sources.some((s) => (memory.textContent ?? "").includes(s))).toBe(true);
    });
  });

  it("opens an Own_Profile with no week records", async () => {
    render(<Desktop week={week} clock={clock} />);
    await ready();
    fireEvent.click(within(dock()).getByRole("button", { name: t("dock.settings") }));
    await press(t("profile.start"));
    await waitFor(() => expect(isOwnProfileId(document.querySelector("[data-profile]")!.getAttribute("data-profile") ?? "")).toBe(true));
    await ready();
    expect(document.querySelector("[data-demo-week]")?.getAttribute("data-demo-week")).toBe("false");
    for (const species of aliveSpecies) expect(dockLabels()).not.toContain(tile(species));
    fireEvent.click(within(dock()).getByRole("button", { name: t("dock.fossil-record") }));
    await screen.findByText(t("lab.fossils.empty"));
    expect(document.querySelector('[data-profile="' + DEMO_PROFILE_ID + '"]')).toBeNull();
  });

  it("makes no AI request while loading the week", async () => {
    render(<Desktop week={week} clock={clock} />);
    await ready();
    await waitFor(() => expect(dockLabels()).toContain(tile(aliveSpecies[0]!)));
    expect(fetchCalls.filter((u) => /\/api\/(birth|mutate|visual)/.test(u))).toEqual([]);
  });
});

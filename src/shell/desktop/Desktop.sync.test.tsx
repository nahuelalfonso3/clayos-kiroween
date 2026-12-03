// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodePairFragment } from "../../core/sync";
import type { Clock } from "../../core/time/clock";
import { DEMO_GENOMES } from "../../demo/genomes";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { InMemoryUsageStore } from "../../pages/api/_guard/usage-store";
import { handleSync } from "../../pages/api/_sync/handle-sync";
import { createMemoryRoomStore } from "../../pages/api/_sync/room-store";
import { createDeviceRecordStore } from "../profile/device-record";
import { openEnvelope } from "../sync/sync-crypto";
import { openLauncher } from "./testing/launcher";
import { appTitle } from "./app-identity";
import { Desktop } from "./Desktop";

/**
 * Two Desktops over one in-memory relay (Requirements 13.1 to 13.6, 14.2, 14.6, 16.1 to 16.3).
 * Each has its own fake IndexedDB; the relay is the real `handleSync` over `createMemoryRoomStore`.
 */

const t = createTranslator(en);
const genome = {
  ...DEMO_GENOMES[2]!,
  id: "reading-log-v1",
  species: "reading-log",
  purpose: "Keep track of the books on my shelf",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const tourStore = { read: async () => ({ dismissed: true }), write: async () => {} };

let ticks = 0;
const clock: Clock = { now: () => new Date(Date.UTC(2026, 10, 30, 12, 0, 0) + ticks++) };

let rooms: ReturnType<typeof createMemoryRoomStore>;
let syncCalls: string[];

beforeEach(() => {
  ticks = 0;
  rooms = createMemoryRoomStore();
  syncCalls = [];
  const usage = new InMemoryUsageStore();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/birth") return json({ classification: "buildable", genome, origin: "model" });
      if (url.startsWith("/api/sync")) {
        const body = typeof init?.body === "string" ? init.body : "";
        syncCalls.push(`${init?.method ?? "GET"} ${url} ${body}`);
        const request = new Request(`https://clayos.test${url}`, { method: init?.method ?? "GET", body: init?.body ?? null });
        return handleSync(request, { token: "tok-test", rooms, usage, clock, log: () => {}, ip: "1.2.3.4" });
      }
      return json({}, 503);
    }),
  );
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { __clayPair?: string }).__clayPair;
  vi.unstubAllGlobals();
});

/** A device: a fresh IndexedDB whose connections are opened now, so they stay bound to it. */
async function newDevice() {
  globalThis.indexedDB = new IDBFactory();
  const device = createDeviceRecordStore();
  await device.read();
  return device;
}

describe("two synced Desktops", () => {
  it("an app born on one reaches the other's Dock with a Notification; private data stays off the wire", async () => {
    // Device A: start its own ClayOS and pair.
    const deviceA = await newDevice();
    const a = render(<Desktop week={null} clock={clock} tourRecordStore={tourStore} />);
    const inA = within(a.container);
    await waitFor(() => expect(a.container.querySelector('[data-store-ready="true"]')).not.toBeNull());
    fireEvent.click(inA.getByRole("button", { name: t("dock.settings") }));
    fireEvent.click(await inA.findByRole("button", { name: t("profile.start") }));
    await waitFor(() => expect(a.container.querySelector("[data-profile]")?.getAttribute("data-profile")).toMatch(/^own-/));
    await waitFor(() => expect(a.container.querySelector('[data-store-ready="true"]')).not.toBeNull());
    const profileId = a.container.querySelector("[data-profile]")!.getAttribute("data-profile")!;

    fireEvent.click(inA.getByRole("button", { name: t("dock.settings") }));
    fireEvent.click(await inA.findByRole("button", { name: t("sync.pair") }));
    await inA.findByText(t("sync.qr.warning"));
    const pairing = (await deviceA.read())!.pairing!;
    await waitFor(() => expect(rooms.snapshot().size).toBe(1));
    // The Language_Setting lives in the Device_Record of this device only.
    await deviceA.write({ ...(await deviceA.read())!, language: "es" });

    // Device B: scans the code, confirms, and adopts A's Profile.
    const deviceB = await newDevice();
    (window as unknown as { __clayPair?: string }).__clayPair = encodePairFragment(pairing.roomId, pairing.key);
    const b = render(<Desktop week={null} clock={clock} tourRecordStore={tourStore} />);
    const inB = within(b.container);
    fireEvent.click(await inB.findByRole("button", { name: t("sync.join.confirm") }));
    await waitFor(
      () => expect(b.container.querySelector("[data-profile]")?.getAttribute("data-profile")).toBe(profileId),
      { timeout: 10000 },
    );
    await waitFor(() => expect(b.container.querySelector('[data-store-ready="true"]')).not.toBeNull());
    expect((window as unknown as { __clayPair?: string }).__clayPair).toBeUndefined();

    // An app is born on A.
    fireEvent.change(await openLauncher({ scope: inA }), { target: { value: "a reading log" } });
    fireEvent.click(await inA.findByRole("button", { name: t("request-bar.submit") }));
    const tile = t("dock.open-app", { title: appTitle(genome.species) });
    await waitFor(() => expect(inA.getByRole("button", { name: tile })).not.toBeNull());

    // After the push delay, B pulls (a window focus asks for a pull) and shows the tile and the Notification.
    const arrival = t("sync.app-arrived.title", { title: appTitle(genome.species) });
    await waitFor(
      () => {
        fireEvent.focus(window);
        expect(within(b.container).getByRole("button", { name: tile })).not.toBeNull();
        expect(within(b.container).getByText(arrival)).not.toBeNull();
      },
      { timeout: 25000, interval: 500 },
    );

    // The Device_Record and the Language_Setting never travel.
    const recordB = await deviceB.read();
    expect(recordB?.language).toBeUndefined();
    expect(recordB?.pairing?.roomId).toBe(pairing.roomId);
    const stored = rooms.snapshot().get(pairing.roomId)!;
    const opened = await openEnvelope(stored.envelope, pairing);
    expect(opened.ok).toBe(true);
    const plain = JSON.stringify(opened.ok ? opened.snapshot : {});
    expect(plain).not.toContain(pairing.key);
    expect(plain).not.toMatch(/"language"|"pairing"|"activeProfileId"/);
    expect(plain).toContain(genome.purpose.slice(0, 10)); // sanity: the records are in the snapshot

    // The network never saw the key, the room key fragment or plaintext records.
    expect(syncCalls.length).toBeGreaterThan(1);
    for (const call of syncCalls) {
      expect(call).not.toContain(pairing.key);
      expect(call).not.toContain("pair=");
      expect(call).not.toContain(genome.species);
      expect(call).not.toContain(genome.purpose);
    }
    const allCalls = JSON.stringify(vi.mocked(fetch).mock.calls);
    expect(allCalls).not.toContain(pairing.key);
  }, 60000);

  it("an invalid pair fragment stores nothing and shows no dialog", async () => {
    const device = await newDevice();
    (window as unknown as { __clayPair?: string }).__clayPair = "pair=not-a-valid-code";
    const view = render(<Desktop week={null} clock={clock} tourRecordStore={tourStore} />);
    await waitFor(() => expect(view.container.querySelector('[data-store-ready="true"]')).not.toBeNull());
    expect(within(view.container).queryByRole("dialog")).toBeNull();
    expect(within(view.container).queryByText(t("sync.join.title"))).toBeNull();
    expect((window as unknown as { __clayPair?: string }).__clayPair).toBeUndefined();
    expect((await device.read())?.pairing).toBeUndefined();
  });
});

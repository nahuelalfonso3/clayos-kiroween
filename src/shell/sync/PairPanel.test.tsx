// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROFILE_ID } from "../../core/store";
import en from "../../i18n/en.json";
import es from "../../i18n/es.json";
import { createTranslator } from "../../i18n/translate";
import { PairPanel, syncStatusLine } from "./PairPanel";
import type { PairingHost, PairingViewState } from "./pairing-host";

const OWN = "own-0123456789abcdef";
const KEY = "K".repeat(43);
const ROOM = "R".repeat(22);
const tEn = createTranslator(en);
const tEs = createTranslator(es);

afterEach(cleanup);

function fakeHost(over: Partial<PairingHost> = {}, initial: PairingViewState = { paired: false, status: { kind: "not-paired" } }) {
  let state = initial;
  const listeners = new Set<() => void>();
  const set = (next: PairingViewState) => {
    state = next;
    listeners.forEach((l) => l());
  };
  const host: PairingHost = {
    configured: async () => true,
    pair: async () => {
      set({ paired: true, status: { kind: "syncing" } });
      return { qrText: `https://clayos.test/os#pair=${ROOM}.${KEY}` };
    },
    join: async () => {},
    unpair: vi.fn(async () => set({ paired: false, status: { kind: "not-paired" } })),
    resume: async () => {},
    stop: () => {},
    getState: () => state,
    subscribe: (l) => (listeners.add(l), () => listeners.delete(l)),
    ...over,
  };
  return { host, set };
}

const panel = (host: PairingHost, profileId = OWN, t = tEn, locale = "en") =>
  render(<PairPanel t={t} locale={locale} host={host} profileId={profileId} onStartOwn={() => {}} />);

describe("PairPanel", () => {
  it("says sync is not configured when the server is not", async () => {
    panel(fakeHost({ configured: async () => false }).host);
    expect(await screen.findByText(tEn("sync.not-configured"))).not.toBeNull();
    expect(screen.queryByRole("button", { name: tEn("sync.pair") })).toBeNull();
  });

  it("asks the demo Profile to start its own ClayOS", async () => {
    const onStartOwn = vi.fn();
    render(<PairPanel t={tEn} locale="en" host={fakeHost().host} profileId={DEMO_PROFILE_ID} onStartOwn={onStartOwn} />);
    expect(await screen.findByText(tEn("sync.needs-own"))).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tEn("profile.start") }));
    expect(onStartOwn).toHaveBeenCalledOnce();
  });

  it("shows the QR with its warning and never the key as text; Unpair removes the code and shows its note", async () => {
    const { host } = fakeHost();
    const { container } = panel(host);
    fireEvent.click(await screen.findByRole("button", { name: tEn("sync.pair") }));
    expect(await screen.findByText(tEn("sync.qr.warning"))).not.toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.textContent).not.toContain(KEY);
    expect(container.innerHTML).not.toContain(KEY);
    expect(screen.getByText(tEn("sync.unpair.note"))).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: tEn("sync.unpair") }));
    await waitFor(() => expect(container.querySelector("svg")).toBeNull());
    expect(host.unpair).toHaveBeenCalledOnce();
    expect(screen.queryByText(tEn("sync.qr.warning"))).toBeNull();
  });

  it("asks before replacing an existing Pairing", async () => {
    const pair = vi.fn(async (_id: string, opts?: { replace?: boolean }) =>
      opts?.replace ? { qrText: `https://clayos.test/os#pair=${ROOM}.${KEY}` } : { error: "replace-needed" as const },
    );
    panel(fakeHost({ pair }, { paired: true, status: { kind: "not-paired" } }).host);
    fireEvent.click(await screen.findByRole("button", { name: tEn("sync.pair") }));
    expect(await screen.findByText(tEn("sync.replace.confirm"))).not.toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: tEn("sync.pair") })[0]!);
    await waitFor(() => expect(pair).toHaveBeenLastCalledWith(OWN, { replace: true }));
  });

  it("writes the status line in both languages", () => {
    const at = new Date(2026, 10, 30, 9, 5);
    const statuses = [
      { kind: "not-set-up" },
      { kind: "not-paired" },
      { kind: "syncing" },
      { kind: "synced", at },
      { kind: "failing", reason: "offline" },
      { kind: "failing", reason: "decrypt" },
      { kind: "failing", reason: "too-large" },
      { kind: "failing", reason: "rejected-records" },
      { kind: "failing", reason: "server" },
      { kind: "failing", reason: "rate-limited" },
    ] as const;
    for (const status of statuses) {
      const english = syncStatusLine(tEn, "en", status);
      const spanish = syncStatusLine(tEs, "es", status);
      expect(english).not.toMatch(/^sync\./);
      expect(spanish).not.toMatch(/^sync\./);
      expect(spanish).not.toBe(english);
    }
    expect(syncStatusLine(tEs, "es", { kind: "syncing" })).toBe(es["sync.status.syncing"]);
  });

  it("renders the live status line in the UI language", async () => {
    panel(fakeHost({}, { paired: true, status: { kind: "failing", reason: "offline" } }).host, OWN, tEs, "es");
    expect(await screen.findByRole("status")).toHaveProperty("textContent", es["sync.status.failing.offline"]);
  });
});

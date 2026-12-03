// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppGenome } from "../../core/genome";
import { DEMO_PROFILE_ID, MemoryBackend } from "../../core/store";
import { collectionPrefix, recordKey, schemaKey } from "../../core/store/keys";
import type { StorageBackend } from "../../core/store/types";
import { fixedClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import { DEMO_GENOMES } from "../../demo/genomes";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { animateExtinction, animateMitosis } from "../motion/motion";
import { appTitle } from "./app-identity";
import { Desktop } from "./Desktop";

// Example tests for evolution on the Desktop (clayos-evolution Requirements 3.1, 3.3 to 3.5, 3.8,
// 4.1, 12.1, 12.2, 12.4 to 12.9, 13.1 to 13.6, 14.3 to 14.5, 19.3, 19.6). The store is an in-memory
// backend, /api/mutate is a scripted fetch, and the two evolution motions are stubbed.

const holder = vi.hoisted(() => ({ backend: null as unknown as StorageBackend }));
vi.mock("../store/idb-keyval-backend", () => ({ createIdbKeyvalBackend: () => holder.backend }));
vi.mock("../motion/motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../motion/motion")>()),
  animateMitosis: vi.fn(() => Promise.resolve()),
  animateExtinction: vi.fn(() => Promise.resolve()),
}));

const t = createTranslator(en);
const NOW = new Date("2026-11-30T09:00:00Z");
const clock = fixedClock(NOW);
const SPENDING = DEMO_GENOMES.find((g) => g.species === "spending") as AppGenome;
const WORKOUT = DEMO_GENOMES.find((g) => g.species === "7-minute-workout") as AppGenome;
/** A harmless mutation that leaves the form alone, so both versions stay usable. */
const PROPOSAL = {
  operator: { op: "changeProp", blockId: "week", key: "days", value: 5 },
  hypothesis: "A five-day chart should be quicker to read.",
  nickname: "Short week",
} as const;
/** A genome no bundled or fixture cache knows: spending without its chart. */
const NOTES: AppGenome = {
  ...SPENDING,
  id: "notes-v1",
  species: "notes",
  blocks: SPENDING.blocks.filter((b) => b.id !== "week"),
};

interface MutateReply {
  status: number;
  body: unknown;
}
let mutateReplies: MutateReply[];
let mutateCalls: number;
const mutated = (proposal: unknown = PROPOSAL): MutateReply => ({
  status: 200,
  body: { kind: "mutated", proposal, candidate: SPENDING, origin: "model" },
});

beforeEach(() => {
  holder.backend = new MemoryBackend();
  mutateReplies = [];
  mutateCalls = 0;
  vi.mocked(animateMitosis).mockClear();
  vi.mocked(animateExtinction).mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/mutate") {
        mutateCalls += 1;
        const reply = mutateReplies.shift() ?? { status: 503, body: { code: "cache_only", message: "Resting." } };
        return new Response(JSON.stringify(reply.body), { status: reply.status });
      }
      return new Response("{}", { status: 503 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function specimenRecord(genome: AppGenome, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: genome.id,
    kind: "specimen",
    species: genome.species,
    genome,
    status: "alive",
    number: 1,
    version: 1,
    nickname: "Seeded",
    enteredAt: NOW.toISOString(),
    incumbentSince: null,
    askFrom: null,
    askAfter: 20,
    ...over,
  };
}
async function seed(records: readonly Record<string, unknown>[]): Promise<void> {
  for (const record of records) {
    await holder.backend.set(recordKey(DEMO_PROFILE_ID, "specimens", record.id as string), record);
  }
}
const storedIds = (collection: string) =>
  holder.backend.keys(collectionPrefix(DEMO_PROFILE_ID, collection));
const ready = () => waitFor(() => expect(document.querySelector('[data-store-ready="true"]')).not.toBeNull());
const dockLabels = () =>
  within(screen.getByRole("navigation", { name: t("dock.label") }))
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label"));
const tileLabel = (species: string) => t("dock.open-app", { title: appTitle(species) });
const winEl = (id: string) => document.querySelector<HTMLElement>(`[data-window-id="${id}"]`);
const openTile = (species: string) => fireEvent.click(screen.getByRole("button", { name: tileLabel(species) }));

/** Opens Spending, presses Mutate now and waits for both windows side by side. */
async function startLiveTrial(): Promise<void> {
  mutateReplies.push(mutated());
  render(<Desktop week={null} clock={clock} random={createRandom(5)} />);
  await ready();
  openTile("spending");
  await waitFor(() => expect(winEl("spending-v1")).not.toBeNull());
  const button = await waitFor(() => {
    const el = winEl("spending-v1")?.querySelector<HTMLElement>('[data-testid="mutate-now"]');
    expect(el).toBeTruthy();
    return el as HTMLElement;
  });
  fireEvent.click(button);
  await waitFor(() => expect(winEl("spending-v2")).not.toBeNull());
}
/** The window of the two whose content takes input now. */
const turnWindow = (): HTMLElement | null =>
  ["spending-v1", "spending-v2"].map(winEl).find((w) => w && !w.querySelector("[inert]")) ?? null;

describe("Desktop evolution: boot", () => {
  it("defines the three Collections, adds First draft Specimens and keeps saved ones", async () => {
    await seed([specimenRecord(SPENDING, { nickname: "Saved one" })]);
    render(<Desktop week={null} clock={clock} random={createRandom(1)} />);
    await ready();
    for (const name of ["specimens", "tasks", "selections"]) {
      await waitFor(async () => expect(await holder.backend.get(schemaKey(DEMO_PROFILE_ID, name))).toBeDefined());
    }
    await waitFor(async () => expect((await storedIds("specimens")).length).toBe(DEMO_GENOMES.length + 1));
    const stored = (await holder.backend.get(recordKey(DEMO_PROFILE_ID, "specimens", WORKOUT.id))) as {
      nickname: string;
    };
    expect(stored.nickname).toBe(t("evolution.first-nickname"));
    const saved = (await holder.backend.get(recordKey(DEMO_PROFILE_ID, "specimens", SPENDING.id))) as {
      nickname: string;
    };
    expect(saved.nickname).toBe("Saved one");
  });

  it("shows one Dock tile per species with an Incumbent", async () => {
    const v2: AppGenome = { ...SPENDING, id: "spending-v2", gen: 2, parents: ["spending-v1"] };
    await seed([
      specimenRecord(SPENDING, { status: "fossil", number: 1, diedAt: NOW.toISOString() }),
      specimenRecord(v2, { number: 2, version: 2 }),
    ]);
    render(<Desktop week={null} clock={clock} random={createRandom(1)} />);
    await ready();
    await waitFor(() => expect(dockLabels().filter((l) => l === tileLabel("spending"))).toHaveLength(1));
    for (const g of DEMO_GENOMES) {
      expect(dockLabels().filter((l) => l === tileLabel(g.species))).toHaveLength(1);
    }
    // The tile opens the Incumbent, not the Fossil.
    openTile("spending");
    await waitFor(() => expect(winEl("spending-v2")).not.toBeNull());
    expect(winEl("spending-v1")).toBeNull();
  });
});

describe("Desktop evolution: Mutate now", () => {
  it("runs Mitosis, shows side-by-side windows and the banner, then ends in an Early_Result_Card with Undo", async () => {
    await startLiveTrial();
    expect(animateMitosis).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("live-trial-banner").textContent).toContain(PROPOSAL.hypothesis);
    const a = winEl("spending-v1") as HTMLElement;
    const b = winEl("spending-v2") as HTMLElement;
    // Both versions are on screen at once (jsdom has no layout, so geometry is not checked).
    expect(a.parentElement).toBe(b.parentElement);
    // Exactly one of the two takes input; the other is inert and says whose turn is next.
    expect([a, b].filter((w) => w.querySelector("[inert]"))).toHaveLength(1);
    expect(screen.getAllByText(t("evolution.live.next-turn"))).toHaveLength(1);
    expect(screen.getAllByTestId("trial-meter")).toHaveLength(2);

    // Three Tasks each: a Task per turn, six in all.
    for (let n = 0; n < 6; n += 1) {
      const turn = turnWindow();
      expect(turn, `turn window before task ${n + 1}`).not.toBeNull();
      const input = await within(turn as HTMLElement).findByRole("textbox");
      fireEvent.change(input, { target: { value: "Coffee 180" } });
      await act(async () => {
        fireEvent.click(within(turn as HTMLElement).getByRole("button", { name: "Save" }));
      });
      if (n < 5) await waitFor(() => expect(turnWindow()).not.toBe(turn));
    }

    const card = await screen.findByTestId("early-result-card", {}, { timeout: 3000 });
    expect(within(card).getByText(t("evolution.early-result.label"), { selector: "p" })).toBeTruthy();
    expect(screen.queryByTestId("live-trial-banner")).toBeNull();
    expect(animateExtinction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect([winEl("spending-v1"), winEl("spending-v2")].filter(Boolean)).toHaveLength(1));
    const fossilId = winEl("spending-v1") ? "spending-v2" : "spending-v1";

    fireEvent.click(within(card).getByRole("button", { name: t("notification.undo") }));
    await waitFor(() => expect(screen.queryByTestId("early-result-card")).toBeNull());
    await waitFor(() => expect(winEl(fossilId)).not.toBeNull());
  }, 20_000);

  it("is unavailable during a Trial and does not ask again", async () => {
    await startLiveTrial();
    expect(mutateCalls).toBe(1);
    const buttons = screen.getAllByTestId("mutate-now");
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.getAttribute("title")).toBe(t("evolution.mutate-now.busy"));
      fireEvent.click(button);
    }
    expect(mutateCalls).toBe(1);
  });

  it("posts the reason when a proposal is discarded", async () => {
    mutateReplies.push(mutated({ ...PROPOSAL, operator: { op: "removeBlock", blockId: "no-such-block" } }));
    render(<Desktop week={null} clock={clock} random={createRandom(5)} />);
    await ready();
    openTile("spending");
    const button = await waitFor(() => {
      const el = winEl("spending-v1")?.querySelector<HTMLElement>('[data-testid="mutate-now"]');
      expect(el).toBeTruthy();
      return el as HTMLElement;
    });
    fireEvent.click(button);
    await screen.findByText(t("evolution.no-mutation.title"));
    expect(screen.getByText(t("evolution.no-mutation.reason"))).toBeTruthy();
    expect(winEl("spending-v2")).toBeNull();
  });

  it("posts the cache_only reason when the model is out of reach and nothing is cached", async () => {
    mutateReplies.push({ status: 503, body: { code: "cache_only", message: "Resting." } });
    render(<Desktop week={null} clock={clock} random={createRandom(5)} installedApps={[{ id: NOTES.id, species: NOTES.species, gen: 1, born: new Date(NOTES.born), genome: NOTES }]} />);
    await ready();
    openTile("notes");
    const button = await waitFor(() => {
      const el = winEl("notes-v1")?.querySelector<HTMLElement>('[data-testid="mutate-now"]');
      expect(el).toBeTruthy();
      return el as HTMLElement;
    });
    fireEvent.click(button);
    await screen.findByText(t("evolution.error.cache-only.title"));
    expect(screen.getByText(t("evolution.error.cache-only.reason"))).toBeTruthy();
    expect(mutateCalls).toBe(1);
  });
});

describe("Desktop evolution: extinction", () => {
  it("removes the tile, posts the Notification, and Undo revives the app", async () => {
    await seed([specimenRecord(WORKOUT, { enteredAt: "2026-10-01T09:00:00.000Z" })]);
    render(<Desktop week={null} clock={clock} random={createRandom(1)} />);
    await ready();
    const title = t("evolution.extinct.title", { app: appTitle(WORKOUT.species), version: 1 });
    await screen.findByText(title);
    expect(dockLabels()).not.toContain(tileLabel(WORKOUT.species));
    expect(dockLabels()).toContain(tileLabel("spending"));

    const card = screen.getByText(title).closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: t("notification.undo") }));
    await screen.findByText(t("evolution.revived.title", { version: 1 }));
    await waitFor(() => expect(dockLabels()).toContain(tileLabel(WORKOUT.species)));
  });
});
describe("Desktop evolution: Cross_Control", () => {
  const picker = () => screen.getByLabelText(t("lab.family-picker")) as HTMLSelectElement;
  const windowIds = () => [...document.querySelectorAll<HTMLElement>("[data-window-id]")].map((w) => w.dataset.windowId as string);

  it("crosses two apps, shows the tile, window and Notification, and Undo takes the Hybrid away", async () => {
    render(<Desktop week={null} clock={clock} random={createRandom(5)} />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: t("dock.evolution-lab") }));
    await screen.findByTestId("evolution-lab");
    fireEvent.change(picker(), { target: { value: "spending" } });
    const before = dockLabels();
    const windowsBefore = windowIds();
    const specimenRecords = async () =>
      Promise.all(
        DEMO_GENOMES.map((g) => holder.backend.get(recordKey(DEMO_PROFILE_ID, "specimens", g.id))),
      );
    const parentsBefore = await specimenRecords();
    fireEvent.click(await screen.findByRole("button", { name: t("lab.cross.open") }));
    // Try each partner until one has a proposal; the demo apps share no Collection names.
    const partners = within(screen.getByTestId("cross-control")).getAllByRole("button", { pressed: false });
    fireEvent.click(partners[0] as HTMLElement);
    await screen.findByTestId("cross-proposal");
    fireEvent.click(screen.getByRole("button", { name: t("lab.cross.accept") }));
    await screen.findByText(t("hybrid.born.title"));
    await waitFor(() => expect(dockLabels().filter((l) => !before.includes(l))).toHaveLength(1));
    const hybridId = windowIds().find((id) => !windowsBefore.includes(id)) as string;
    expect(hybridId).toBeTruthy();
    expect(winEl(hybridId)).not.toBeNull();
    const card = screen.getByText(t("hybrid.born.title")).closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: t("notification.undo") }));
    await waitFor(() => expect(winEl(hybridId)).toBeNull());
    await waitFor(() => expect(dockLabels()).toEqual(before));
    await waitFor(async () => expect(await storedIds("hybrids")).toHaveLength(0));
    await waitFor(async () => expect(await specimenRecords()).toEqual(parentsBefore));
  });

  it("opens a parent's Family from the Hybrid's Family", async () => {
    render(<Desktop week={null} clock={clock} random={createRandom(5)} />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: t("dock.evolution-lab") }));
    await screen.findByTestId("evolution-lab");
    fireEvent.change(picker(), { target: { value: "spending" } });
    fireEvent.click(await screen.findByRole("button", { name: t("lab.cross.open") }));
    fireEvent.click(within(screen.getByTestId("cross-control")).getAllByRole("button", { pressed: false })[0] as HTMLElement);
    await screen.findByTestId("cross-proposal");
    fireEvent.click(screen.getByRole("button", { name: t("lab.cross.accept") }));
    await screen.findByText(t("hybrid.born.title"));
    const hybridSpecies = await waitFor(() => {
      const option = [...picker().options].find((o) => DEMO_GENOMES.every((g) => g.species !== o.value));
      expect(option).toBeTruthy();
      return (option as HTMLOptionElement).value;
    });
    fireEvent.change(picker(), { target: { value: hybridSpecies } });
    const parent = await waitFor(() => {
      const node = screen
        .getAllByTestId(/^tree-node-/)
        .find((n) => DEMO_GENOMES.some((g) => n.getAttribute("data-testid") === `tree-node-${g.id}`));
      expect(node).toBeTruthy();
      return node as HTMLElement;
    });
    const parentId = (parent.getAttribute("data-testid") as string).replace("tree-node-", "");
    fireEvent.click(parent);
    await waitFor(() => expect(picker().value).toBe(DEMO_GENOMES.find((g) => g.id === parentId)?.species));
    expect(picker().value).not.toBe(hybridSpecies);
  });
});

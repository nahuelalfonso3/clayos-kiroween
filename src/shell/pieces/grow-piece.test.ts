import { describe, expect, it, vi } from "vitest";
import type { PieceClient } from "../../ai/piece-client";
import type { EvolutionInput } from "../../core/evolution/types";
import { BUNDLED_PIECES } from "../../ai/bundled-cache";
import { PIECE_DEMO_REQUEST } from "../../demo/piece-demo";
import { lookupPieceCache, pieceSpeciesOf } from "../../core/pieces";
import { PASSING_PIECE, REJECTED_PIECES } from "../../core/pieces/testing";
import { DEMO_PROFILE_ID, createInMemoryStore, type StoreRecord } from "../../core/store";
import { fixedClock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { APPS_COLLECTION, UNBORN_COLLECTION } from "../birth/birth-handler";
import { SHELL_COLLECTIONS } from "../profile/shell-collections";
import type { ShellNotification } from "../notifications/notifications";
import { growUnborn } from "./grow-piece";
import { PIECES_COLLECTION } from "./use-piece-store";

// Example tests for growing an Unborn_Species (Requirements 11.2, 11.3, 11.4). In-memory store, fake client.

const P = DEMO_PROFILE_ID;
const NOW = new Date("2026-11-30T09:00:00Z");
const UNBORN: StoreRecord = {
  id: "unborn-1",
  request: "A sketch pad I can draw on",
  needs: "A canvas piece",
  closest: "A notes list",
  savedAt: NOW.toISOString(),
};
type Answer = Awaited<ReturnType<PieceClient["requestPiece"]>>;

async function harness(answer: Answer | (() => Promise<Answer>)) {
  const { store } = createInMemoryStore();
  for (const name of [APPS_COLLECTION, UNBORN_COLLECTION]) {
    const schema = SHELL_COLLECTIONS.find((c) => c.name === name)!;
    store.defineCollection(P, { ...schema, fields: [...schema.fields] });
  }
  store.defineCollection(P, {
    name: PIECES_COLLECTION,
    fields: ["format", "name", "html", "reads", "writes", "recordedWith", "recordedAt"],
    systemSource: false,
  });
  await store.put(P, UNBORN_COLLECTION, UNBORN);
  const requestPiece = vi.fn(async () => (typeof answer === "function" ? answer() : answer));
  const evolved: EvolutionInput[] = [];
  const apps: string[] = [];
  const windows: string[] = [];
  const notes: ShellNotification[] = [];
  const deps = {
    store,
    profileId: P,
    clock: fixedClock(NOW),
    client: { requestPiece } as PieceClient,
    specimens: () => [],
    evolve: (i: EvolutionInput) => evolved.push(i),
    addApp: (a: { id: string }) => apps.push(a.id),
    removeApp: (id: string) => void apps.splice(apps.indexOf(id), 1),
    openWindow: (id: string) => windows.push(id),
    closeWindow: (id: string) => void windows.splice(windows.indexOf(id), 1),
    notify: (n: ShellNotification) => notes.push(n),
    t: createTranslator(en),
  };
  const ids = async (name: string) => (await store.read(P, name)).map((r) => r.id);
  return { store, deps, requestPiece, evolved, apps, windows, notes, ids };
}

const ok = (piece = PASSING_PIECE): Answer => ({ piece, origin: "model" });

describe("growUnborn", () => {
  it("writes the Piece, the app, removes the unborn record and notifies with Undo", async () => {
    const h = await harness(ok({ ...PASSING_PIECE, writes: "a-sketch-pad" }));
    const result = await growUnborn(UNBORN, h.deps);
    expect(result.ok).toBe(true);
    expect(await h.ids(PIECES_COLLECTION)).toEqual([PASSING_PIECE.id]);
    const [app] = await h.store.read(P, APPS_COLLECTION);
    expect(app?.species).toBe("a-sketch-pad");
    expect(await h.ids(UNBORN_COLLECTION)).toEqual([]);
    expect(h.evolved[0]?.kind).toBe("addNewborn");
    expect(h.apps).toHaveLength(1);
    expect(h.windows).toEqual(h.apps);
    expect(h.notes[0]?.title).toBe(en["piece.grown.title"]);
    // The request's species was offered to the model.
    const offered = (h.requestPiece.mock.calls[0] as unknown as [{ collections: { name: string }[] }])[0].collections;
    expect(offered.map((c) => c.name)).toContain("a-sketch-pad");
  });

  it("closes the birth window that holds the not-yet card", async () => {
    const record = { ...UNBORN, id: "unborn-1764000000000-3" };
    const h = await harness(ok());
    await h.store.put(P, UNBORN_COLLECTION, record);
    const closed: string[] = [];
    await growUnborn(record, { ...h.deps, closeWindow: (id: string) => void closed.push(id) });
    expect(closed).toEqual(["birth-3"]);
  });
  it("defines the Piece_Collection only when the Piece binds to it", async () => {
    const bound = await harness(ok({ ...PASSING_PIECE, writes: "a-sketch-pad" }));
    await growUnborn(UNBORN, bound.deps);
    expect(bound.store.listCollections(P).map((c) => c.name)).toContain("a-sketch-pad");

    const unbound = await harness(ok());
    await growUnborn(UNBORN, unbound.deps);
    expect(unbound.store.listCollections(P).map((c) => c.name)).not.toContain("a-sketch-pad");
  });

  it("Undo restores the unborn record and removes the app and the Piece", async () => {
    const h = await harness(ok());
    const result = await growUnborn(UNBORN, h.deps);
    if (!result.ok) throw new Error("expected success");
    await result.undo();
    expect(await h.ids(PIECES_COLLECTION)).toEqual([]);
    expect(await h.ids(APPS_COLLECTION)).toEqual([]);
    expect(await h.ids(UNBORN_COLLECTION)).toEqual(["unborn-1"]);
    expect(h.apps).toEqual([]);
    expect(h.windows).toEqual([]);
    expect(h.evolved.at(-1)?.kind).toBe("removeNewborn");
  });

  it.each<[string, Answer, string]>([
    ["a Typed_Error", { code: "daily_cap_reached", message: "x" }, "piece.grow.failed.daily-cap-reached"],
    ["a failed call", { kind: "failed" }, "piece.grow.failed.offline"],
    ["a device-side rejection", ok(REJECTED_PIECES["external-load"]), "piece.grow.failed.rejected"],
    ["an unoffered binding", ok({ ...PASSING_PIECE, reads: "nowhere" }), "piece.grow.failed.rejected"],
    ["a write to a system source", ok({ ...PASSING_PIECE, writes: "news" }), "piece.grow.failed.rejected"],
  ])("keeps the Unborn_Species and every record on %s", async (_name, answer, reasonKey) => {
    const h = await harness(answer);
    expect(await growUnborn(UNBORN, h.deps)).toEqual({ ok: false, reasonKey });
    expect(await h.ids(UNBORN_COLLECTION)).toEqual(["unborn-1"]);
    expect(await h.ids(PIECES_COLLECTION)).toEqual([]);
    expect(await h.ids(APPS_COLLECTION)).toEqual([]);
    expect(h.evolved).toEqual([]);
    expect(h.notes).toEqual([]);
  });

  it("keeps the Unborn_Species when the client throws", async () => {
    const h = await harness(async () => {
      throw new Error("boom");
    });
    expect(await growUnborn(UNBORN, h.deps)).toEqual({ ok: false, reasonKey: "piece.grow.failed.offline" });
    expect(await h.ids(UNBORN_COLLECTION)).toEqual(["unborn-1"]);
  });

  it("gives a colliding Piece id a numeric suffix", async () => {
    const h = await harness(ok());
    await h.store.put(P, PIECES_COLLECTION, { id: PASSING_PIECE.id, format: 1, name: "Old", html: "<p>old</p>" });
    const result = await growUnborn(UNBORN, h.deps);
    expect(result.ok).toBe(true);
    expect((await h.ids(PIECES_COLLECTION)).sort()).toEqual([PASSING_PIECE.id, `${PASSING_PIECE.id}-2`].sort());
  });

  it("grows the Piece_Demo_Request from the bundled Piece_Cache, bound to the offered species", async () => {
    const entry = lookupPieceCache(BUNDLED_PIECES, PIECE_DEMO_REQUEST);
    if (!entry) throw new Error("no recorded piece: run `npm run record-cache -- --only=pieces`");
    const species = pieceSpeciesOf(PIECE_DEMO_REQUEST);
    const h = await harness(ok(entry.piece));
    const unborn = { ...UNBORN, request: PIECE_DEMO_REQUEST };
    await h.store.put(P, UNBORN_COLLECTION, unborn);
    const result = await growUnborn(unborn, h.deps);
    expect(result.ok).toBe(true);
    expect(entry.piece.reads).toBe(species);
    expect(entry.piece.writes).toBe(species);
  });
});

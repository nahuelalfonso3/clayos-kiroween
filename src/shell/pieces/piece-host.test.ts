import { describe, expect, it } from "vitest";
import type { CollectionSchema, StoreRecord } from "../../core/store/types";
import {
  INITIAL_PIECE_HOST_STATE,
  pieceHostStep,
  type PieceHostContext,
  type PieceHostEvent,
  type PieceHostState,
} from "./piece-host";

const NOTES: CollectionSchema = { name: "notes", fields: ["title"], systemSource: false };
const NEWS: CollectionSchema = { name: "news", fields: ["title"], systemSource: true };

function ctx(writes: string | undefined, writesSchema: CollectionSchema | null): PieceHostContext {
  return {
    block: { id: "p", type: "custom", piece: "x", props: {}, ...(writes ? { writes } : {}) } as PieceHostContext["block"],
    writesSchema,
  };
}

const msg = (data: unknown, fromFrame = true): PieceHostEvent => ({ kind: "message", fromFrame, data });
const step = (event: PieceHostEvent, c: PieceHostContext, state: PieceHostState = INITIAL_PIECE_HOST_STATE) =>
  pieceHostStep(state, event, c);

describe("pieceHostStep (Requirements 9.4 to 9.8)", () => {
  const writer = ctx("notes", NOTES);

  it("answers ready with the latest reads as a data message", () => {
    const records: StoreRecord[] = [{ id: "1", title: "a" }];
    const afterReads = step({ kind: "readsChanged", records }, writer).state;
    const { state, effects } = step(msg({ type: "ready" }), writer, afterReads);
    expect(state.ready).toBe(true);
    expect(effects).toEqual([{ kind: "post", message: { type: "data", records } }]);
  });

  it("puts a record that fits the writes collection", () => {
    const record = { id: "1", title: "hi" };
    expect(step(msg({ type: "put", record }), writer).effects).toEqual([{ kind: "put", collection: "notes", record }]);
  });

  it("ignores a put that does not fit, or when the block has no writes", () => {
    expect(step(msg({ type: "put", record: { id: "1", other: 1 } }), writer).effects).toEqual([]);
    expect(step(msg({ type: "put", record: { id: "1", title: "hi" } }), ctx(undefined, null)).effects).toEqual([]);
  });

  it("deletes by id in the writes collection", () => {
    expect(step(msg({ type: "delete", id: "1" }), writer).effects).toEqual([
      { kind: "remove", collection: "notes", id: "1" },
    ]);
  });

  it("ignores a delete without writes or without a schema", () => {
    expect(step(msg({ type: "delete", id: "1" }), ctx(undefined, null)).effects).toEqual([]);
    expect(step(msg({ type: "delete", id: "1" }), ctx("notes", null)).effects).toEqual([]);
  });

  it("ignores a delete when the writes collection is a system source", () => {
    const system = ctx("news", NEWS);
    expect(step(msg({ type: "delete", id: "1" }), system).effects).toEqual([]);
    expect(step(msg({ type: "put", record: { id: "1", title: "x" } }), system).effects).toEqual([]);
  });

  it("ignores messages that do not come from the frame", () => {
    expect(step(msg({ type: "delete", id: "1" }, false), writer).effects).toEqual([]);
  });

  it("tears down on the second load and then does nothing", () => {
    const first = step({ kind: "load" }, writer);
    expect(first.effects).toEqual([]);
    const second = step({ kind: "load" }, writer, first.state);
    expect(second.effects).toEqual([{ kind: "teardown", reason: "navigated" }]);
    expect(second.state.dead).toBe(true);
    expect(step(msg({ type: "delete", id: "1" }), writer, second.state).effects).toEqual([]);
  });
});

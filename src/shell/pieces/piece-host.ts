import type { Block } from "../../core/genome";
import {
  PIECE_PAYLOAD_MAX_BYTES,
  PieceToHostSchema,
  recordFitsCollection,
  utf8Length,
  type HostToPiece,
} from "../../core/pieces";
import type { CollectionSchema, StoreRecord } from "../../core/store/types";
import type { KitEventType } from "../../kit/types";

/** The largest height (px) a Piece_Frame may ask for. */
export const PIECE_MAX_HEIGHT = 4000;

export interface PieceHostContext {
  block: Block & { type: "custom" };
  writesSchema: CollectionSchema | null;
}

export type PieceHostEvent =
  | { kind: "message"; fromFrame: boolean; data: unknown }
  | { kind: "readsChanged"; records: readonly StoreRecord[] }
  | { kind: "load" };

export type PieceHostEffect =
  | { kind: "post"; message: HostToPiece }
  | { kind: "put"; collection: string; record: StoreRecord }
  | { kind: "remove"; collection: string; id: string }
  | { kind: "emit"; event: KitEventType }
  | { kind: "resize"; height: number }
  | { kind: "teardown"; reason: "navigated" };

export interface PieceHostState {
  ready: boolean;
  loads: number;
  dead: boolean;
  lastReads: readonly StoreRecord[];
}

export const INITIAL_PIECE_HOST_STATE: PieceHostState = {
  ready: false,
  loads: 0,
  dead: false,
  lastReads: [],
};

/** Store records are JSON by schema, but their static type is `unknown`-valued. */
type HostToPieceData = Extract<HostToPiece, { type: "data" }>["records"];

function dataMessage(records: readonly StoreRecord[]): PieceHostEffect {
  return { kind: "post", message: { type: "data", records: [...records] as HostToPieceData } };
}

function payloadTooBig(payload: unknown): boolean {
  if (payload === undefined) return false;
  try {
    return utf8Length(JSON.stringify(payload)) > PIECE_PAYLOAD_MAX_BYTES;
  } catch {
    return true;
  }
}

/** Pure host reducer: the only code deciding what a Piece_Frame may cause (Requirements 9.4 to 9.7). */
export function pieceHostStep(
  state: PieceHostState,
  event: PieceHostEvent,
  ctx: PieceHostContext,
): { state: PieceHostState; effects: PieceHostEffect[] } {
  if (state.dead) return { state, effects: [] };

  if (event.kind === "load") {
    const loads = state.loads + 1;
    if (loads >= 2) {
      return {
        state: { ...state, loads, ready: false, dead: true },
        effects: [{ kind: "teardown", reason: "navigated" }],
      };
    }
    return { state: { ...state, loads }, effects: [] };
  }

  if (event.kind === "readsChanged") {
    const next = { ...state, lastReads: event.records };
    return { state: next, effects: [dataMessage(event.records)] };
  }

  if (!event.fromFrame) return { state, effects: [] };
  const parsed = PieceToHostSchema.safeParse(event.data);
  if (!parsed.success) return { state, effects: [] };
  const msg = parsed.data;
  const writes = ctx.block.writes;

  switch (msg.type) {
    case "ready":
      return { state: { ...state, ready: true }, effects: [dataMessage(state.lastReads)] };
    case "put": {
      if (!writes || !ctx.writesSchema) return { state, effects: [] };
      if (!recordFitsCollection(msg.record, ctx.writesSchema)) return { state, effects: [] };
      return { state, effects: [{ kind: "put", collection: writes, record: msg.record }] };
    }
    case "delete": {
      if (!writes || !ctx.writesSchema || ctx.writesSchema.systemSource) return { state, effects: [] };
      return { state, effects: [{ kind: "remove", collection: writes, id: msg.id }] };
    }
    case "event": {
      if (payloadTooBig(msg.payload)) return { state, effects: [] };
      return { state, effects: [{ kind: "emit", event: msg.name }] };
    }
    case "resize":
      return {
        state,
        effects: [{ kind: "resize", height: Math.min(PIECE_MAX_HEIGHT, Math.max(0, msg.height)) }],
      };
  }
}

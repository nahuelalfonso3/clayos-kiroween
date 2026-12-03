import { z } from "zod";
import { StoreRecordSchema } from "../store/types";

/** The Kit_Events a Piece may report (Requirement 9.5). */
export const PIECE_EVENT_NAMES = [
  "taskStarted",
  "step",
  "taskFinished",
  "abandoned",
  "undo",
  "search",
] as const;

/** An `event` whose payload serializes to more than this is dropped. */
export const PIECE_PAYLOAD_MAX_BYTES = 1024;
/** A `put` record larger than this (as JSON) is dropped (Requirement 9.6). */
export const PIECE_RECORD_MAX_BYTES = 16_384;

/** The five message kinds a Piece_Frame may send to the host. */
export const PieceToHostSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("ready") }),
  z.strictObject({ type: z.literal("put"), record: StoreRecordSchema }),
  z.strictObject({ type: z.literal("delete"), id: z.string().min(1).max(128) }),
  z.strictObject({
    type: z.literal("event"),
    name: z.enum(PIECE_EVENT_NAMES),
    payload: z.json().exactOptional(),
  }),
  z.strictObject({ type: z.literal("resize"), height: z.number().int().min(0).max(4000) }),
]);
export type PieceToHost = z.infer<typeof PieceToHostSchema>;

/** The two message kinds the host may send to a Piece_Frame (Requirement 9.7). */
export const HostToPieceSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("data"), records: z.array(StoreRecordSchema) }),
  z.strictObject({ type: z.literal("theme"), vars: z.record(z.string(), z.string()) }),
]);
export type HostToPiece = z.infer<typeof HostToPieceSchema>;

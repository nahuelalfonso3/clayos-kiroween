import { z } from "zod";
import { CollectionSchemaSchema } from "../../../core/store";
import { ProfileId } from "../_birth/birth-request";

/** Largest accepted request body, in bytes. */
export const PIECE_MAX_BODY_BYTES = 16_384;

export const PIECE_MAX_TEXT_CHARS = 300;
export const PIECE_MAX_NEEDS_CHARS = 200;
export const PIECE_MAX_COLLECTIONS = 24;

export const PieceRequestSchema = z.strictObject({
  profileId: ProfileId,
  text: z.string().trim().min(1).max(PIECE_MAX_TEXT_CHARS),
  needs: z.string().trim().min(1).max(PIECE_MAX_NEEDS_CHARS),
  /** The Offered_Collections: names and fields only. */
  collections: z.array(CollectionSchemaSchema).max(PIECE_MAX_COLLECTIONS),
});
export type PieceRequest = z.infer<typeof PieceRequestSchema>;

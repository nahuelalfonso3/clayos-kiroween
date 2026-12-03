import { z } from "zod";
import { pieceCheck } from "./check";

/** Largest `html` a Piece may have, in UTF-8 bytes (Requirement 8.2). */
export const PIECE_MAX_BYTES = 65_536;

export const PieceSchema = z.strictObject({
  format: z.literal(1),
  id: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(64),
  name: z.string().min(1).max(60),
  html: z.string().min(1),
  reads: z.string().min(1).exactOptional(),
  writes: z.string().min(1).exactOptional(),
  recordedWith: z.string().min(1).exactOptional(),
  recordedAt: z.iso.datetime().exactOptional(),
});
export type Piece = z.infer<typeof PieceSchema>;

export const PieceCacheEntrySchema = z.strictObject({
  requests: z.array(z.string().min(1)).min(1),
  piece: PieceSchema.extend({
    recordedWith: z.string().min(1),
    recordedAt: z.iso.datetime(),
  }).superRefine((piece, ctx) => {
    const result = pieceCheck(piece);
    if (result.ok) return;
    for (const reason of result.reasons) {
      ctx.addIssue({
        code: "custom",
        message: `piece rejected (${reason.code}): ${reason.detail}`,
        path: ["html"],
      });
    }
  }),
});
export type PieceCacheEntry = z.infer<typeof PieceCacheEntrySchema>;

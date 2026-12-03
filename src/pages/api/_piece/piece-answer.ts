import { z } from "zod";
import { PieceSchema } from "../../../core/pieces";

export const PIECE_ERROR_CODES = [
  "method_not_allowed",
  "too_large",
  "invalid_input",
  "rate_limited",
  "daily_cap_reached",
  "cache_only",
  "piece_rejected",
  "model_unavailable",
] as const;
export type PieceErrorCode = (typeof PIECE_ERROR_CODES)[number];

export const PIECE_ORIGINS = ["model", "fallback-model", "cache"] as const;

/** The answer carries no `recordedWith`/`recordedAt`; those belong to cache files. */
export const PieceAnswerSchema = z.strictObject({
  piece: PieceSchema,
  origin: z.enum(PIECE_ORIGINS),
});
export type PieceAnswer = z.infer<typeof PieceAnswerSchema>;

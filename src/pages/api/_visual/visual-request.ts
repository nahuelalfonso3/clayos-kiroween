import { z } from "zod";
import { VisualGenomeSchema } from "../../../core/visual/schema";
import { ProfileId } from "../_birth/birth-request";

/** Largest accepted request body, in bytes (Size_Cap). */
export const MAX_VISUAL_BODY_BYTES = 16384;

export const VisualRequestSchema = z.strictObject({
  profileId: ProfileId,
  genome: VisualGenomeSchema,
  request: z.string().trim().min(1).max(500),
});

export type VisualRequest = z.infer<typeof VisualRequestSchema>;

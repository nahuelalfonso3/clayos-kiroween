import { z } from "zod";
import { AppGenomeSchema } from "../../../core/genome";
import {
  CollectionDescriptor,
  MAX_COLLECTIONS,
  ProfileId,
} from "../_birth/birth-request";

/** Largest accepted request body, in bytes (Size_Cap). */
export const MAX_MUTATION_BODY_BYTES = 32768;

const Count = z.number().finite().nonnegative();
const Rate = z.number().finite().nonnegative().max(1);

/** Aggregated numbers only, never raw Task_Records. */
export const FitnessSummarySchema = z.strictObject({
  taskCount: z.int().nonnegative(),
  medianSeconds: Count,
  medianSteps: Count,
  abandonRate: Rate,
  undoRate: Rate,
  reopenRate: Rate,
  searchRate: Rate,
});

export const MutationRequestSchema = z.strictObject({
  profileId: ProfileId,
  genome: AppGenomeSchema,
  fitness: FitnessSummarySchema,
  collections: z.array(CollectionDescriptor).max(MAX_COLLECTIONS),
  nextVersion: z.int().min(2).max(999),
});

export type MutationRequest = z.infer<typeof MutationRequestSchema>;

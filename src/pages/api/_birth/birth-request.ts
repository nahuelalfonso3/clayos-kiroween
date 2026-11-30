import { z } from "zod";
import { CollectionSchemaSchema, DEMO_PROFILE_ID } from "../../../core/store";

/** Largest accepted request body, in bytes (Size_Cap). */
export const MAX_BODY_BYTES = 16384;

export const MAX_TEXT_CHARS = 500;
export const MAX_COLLECTIONS = 32;
export const MAX_FIELDS = 16;
export const MAX_FIELD_NAME_CHARS = 40;

/** The id form `createProfile` returns: `own-` and 16 lowercase hex characters. */
const OWN_PROFILE_ID = /^own-[0-9a-f]{16}$/;

export const ProfileId = z
  .string()
  .refine((id) => id === DEMO_PROFILE_ID || OWN_PROFILE_ID.test(id), "unknown profile id form");

export const CollectionDescriptor = CollectionSchemaSchema.extend({
  fields: z.array(z.string().min(1).max(MAX_FIELD_NAME_CHARS)).max(MAX_FIELDS),
});

export const BirthRequestSchema = z.strictObject({
  text: z.string().trim().min(1).max(MAX_TEXT_CHARS),
  profileId: ProfileId,
  collections: z.array(CollectionDescriptor).max(MAX_COLLECTIONS),
});
export type BirthRequest = z.infer<typeof BirthRequestSchema>;

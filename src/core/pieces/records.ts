import { utf8Length } from "./check";
import { PIECE_RECORD_MAX_BYTES } from "./messages";
import { StoreRecordSchema, type CollectionSchema, type StoreRecord } from "../store/types";

/**
 * Whether a record a Piece wants to write may go into a collection: never a
 * system source, only known fields, valid store record, at most 16 KB of JSON
 * (Requirement 9.6).
 */
export function recordFitsCollection(record: StoreRecord, schema: CollectionSchema): boolean {
  if (schema.systemSource) return false;
  if (!StoreRecordSchema.safeParse(record).success) return false;
  for (const key of Object.keys(record)) {
    if (key !== "id" && !schema.fields.includes(key)) return false;
  }
  let json: string;
  try {
    json = JSON.stringify(record);
  } catch {
    return false;
  }
  return utf8Length(json) <= PIECE_RECORD_MAX_BYTES;
}

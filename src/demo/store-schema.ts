import { NEWS_COLLECTION } from "../core/store";
import type { CollectionSchema } from "../core/store";

/** The collection Spending reads and writes; `news` comes from the store bootstrap. */
export const EXPENSES_COLLECTION: CollectionSchema = {
  name: "expenses",
  fields: ["entry", "label", "amount", "at"],
  systemSource: false,
};

/** Every collection the demo profile's apps read or write. */
export const DEMO_STORE_SCHEMA: readonly CollectionSchema[] = [NEWS_COLLECTION, EXPENSES_COLLECTION];

import { createStore, get, set } from "idb-keyval";
import { z } from "zod";
import type { TourRecord } from "./tour-state";

const TourRecordSchema = z.strictObject({ dismissed: z.boolean() });

export interface TourRecordStore {
  read(): Promise<TourRecord | null>;
  write(record: TourRecord): Promise<void>;
}

// Same database and object store as the Device_Record (an idb-keyval database
// holds one object store), under its own key.
const DB_NAME = "clayos-device";
const STORE_NAME = "device";
const KEY = "tour";

/**
 * The Judge_Tour record. An invalid or missing record reads as null (not
 * dismissed). Where IndexedDB is missing or a write fails, the memory copy
 * is what `read` returns.
 */
export function createTourRecordStore(): TourRecordStore {
  let memory: TourRecord | null = null;
  let idb: ReturnType<typeof createStore> | null | undefined;
  const open = (): ReturnType<typeof createStore> | null => {
    if (idb !== undefined) return idb;
    try {
      idb = typeof globalThis.indexedDB === "undefined" ? null : createStore(DB_NAME, STORE_NAME);
    } catch {
      idb = null;
    }
    return idb;
  };

  return {
    async read() {
      const store = open();
      if (store) {
        try {
          const parsed = TourRecordSchema.safeParse(await get<unknown>(KEY, store));
          if (parsed.success) return parsed.data;
          // Nothing valid stored: a failed earlier write may still be in memory.
          return memory ? { ...memory } : null;
        } catch {
          // Fall through to the memory copy.
        }
      }
      return memory ? { ...memory } : null;
    },
    async write(record) {
      const valid = TourRecordSchema.parse(record);
      memory = { ...valid };
      const store = open();
      if (!store) return;
      try {
        await set(KEY, valid, store);
      } catch {
        // The memory copy keeps this session working.
      }
    },
  };
}

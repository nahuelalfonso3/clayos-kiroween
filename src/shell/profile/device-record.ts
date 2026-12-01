import { createStore, get, set } from "idb-keyval";
import { z } from "zod";
import { DEMO_PROFILE_ID, isOwnProfileId } from "../../core/store";

export const DeviceRecordSchema = z.strictObject({
  format: z.literal(1),
  activeProfileId: z.string(),
  ownProfileId: z.string().nullable(),
});

export type DeviceRecord = z.infer<typeof DeviceRecordSchema>;

export interface DeviceRecordStore {
  read(): Promise<DeviceRecord | null>;
  write(record: DeviceRecord): Promise<void>;
}

const DB_NAME = "clayos-device";
const STORE_NAME = "device";
const KEY = "device";

/**
 * The Device_Record lives in its own IndexedDB database, apart from the Profile
 * store's key space. Where IndexedDB is missing or fails, it is kept in memory.
 */
export function createDeviceRecordStore(): DeviceRecordStore {
  let memory: DeviceRecord | null = null;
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
          const parsed = DeviceRecordSchema.safeParse(await get<unknown>(KEY, store));
          return parsed.success ? parsed.data : null;
        } catch {
          // Fall through to the memory copy.
        }
      }
      return memory ? { ...memory } : null;
    },
    async write(record) {
      const valid = DeviceRecordSchema.parse(record);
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

/** The own id only when it passes `isOwnProfileId`; the demo Profile otherwise. */
export function resolveActiveProfile(record: DeviceRecord | null): string {
  if (record && isOwnProfileId(record.activeProfileId)) return record.activeProfileId;
  return DEMO_PROFILE_ID;
}

import { createStore, get, set } from "idb-keyval";
import { z } from "zod";
import { DEMO_PROFILE_ID, isOwnProfileId } from "../../core/store";

const Base64Url = z.string().regex(/^[A-Za-z0-9_-]+$/);

/** A device pairing: the room, the key (never shown, never sent), and the Profile it syncs. */
export const PairingSchema = z.strictObject({
  roomId: Base64Url.length(22),
  /** 32 raw bytes, base64url. Never shown, logged or sent. */
  key: Base64Url.length(43),
  /** Null on the joining device until the first snapshot names the Profile. */
  profileId: z.string().nullable(),
  pairedAt: z.iso.datetime(),
  /** The Own_Profile this device had before joining; restored on Unpair. */
  replacedOwnProfileId: z.string().nullable().exactOptional(),
});

export type Pairing = z.infer<typeof PairingSchema>;

/** Sync progress kept on the device: what was last seen per record, and when it last synced. */
export const SyncStateSchema = z.strictObject({
  knownVersion: z.number().int().min(0),
  lastSyncedAt: z.iso.datetime().nullable(),
});

export type SyncState = z.infer<typeof SyncStateSchema>;

export const DeviceRecordSchema = z.strictObject({
  format: z.literal(1),
  activeProfileId: z.string(),
  ownProfileId: z.string().nullable(),
  /** The Language_Setting. Absent means `system` (Requirement 6.2). */
  language: z.enum(["system", "en", "es"]).exactOptional(),
  pairing: PairingSchema.exactOptional(),
  syncState: SyncStateSchema.exactOptional(),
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

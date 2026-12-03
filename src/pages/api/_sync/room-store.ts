import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import { SyncEnvelopeSchema, type SyncEnvelope } from "../../../core/sync/envelope";

export interface StoredRoom {
  envelope: SyncEnvelope;
  etag: string;
}

export type RoomWriteCondition = { ifMatch: string } | { ifAbsent: true };

export interface RoomStore {
  read(room: string): Promise<StoredRoom | null>;
  write(room: string, envelope: SyncEnvelope, cond: RoomWriteCondition): Promise<"ok" | "conflict">;
}

/** Rooms older than this with no write are deleted by Vercel Blob. */
export const SYNC_TTL_DAYS = 60;

const ROOM_PATTERN = /^[A-Za-z0-9_-]+$/;

function pathFor(room: string): string {
  if (!ROOM_PATTERN.test(room)) throw new Error("invalid room id");
  return `sync/${room}.json`;
}

/** In-memory RoomStore for tests; ETags are a counter. */
export function createMemoryRoomStore(): RoomStore & { snapshot(): ReadonlyMap<string, StoredRoom> } {
  const rooms = new Map<string, StoredRoom>();
  let counter = 0;
  return {
    async read(room) {
      const stored = rooms.get(room);
      return stored ? { envelope: structuredClone(stored.envelope), etag: stored.etag } : null;
    },
    async write(room, envelope, cond) {
      const current = rooms.get(room);
      if ("ifAbsent" in cond) {
        if (current) return "conflict";
      } else if (!current || current.etag !== cond.ifMatch) {
        return "conflict";
      }
      counter += 1;
      rooms.set(room, { envelope: structuredClone(envelope), etag: `"mem-${counter}"` });
      return "ok";
    },
    snapshot() {
      return new Map(
        [...rooms].map(([k, v]) => [k, { envelope: structuredClone(v.envelope), etag: v.etag }]),
      );
    },
  };
}

function isConflict(error: unknown): boolean {
  if (error instanceof BlobPreconditionFailedError) return true;
  const message = error instanceof Error ? error.message : "";
  return /already exists/i.test(message);
}

/** RoomStore on Vercel Blob: private objects, uncached reads, conditional writes. */
export function createBlobRoomStore(token: string): RoomStore {
  return {
    async read(room) {
      const result = await get(pathFor(room), { access: "private", useCache: false, token });
      if (!result || result.statusCode !== 200) return null;
      try {
        const text = await new Response(result.stream).text();
        const parsed = SyncEnvelopeSchema.safeParse(JSON.parse(text));
        return parsed.success ? { envelope: parsed.data, etag: result.blob.etag } : null;
      } catch {
        return null;
      }
    },
    async write(room, envelope, cond) {
      try {
        await put(pathFor(room), JSON.stringify(envelope), {
          access: "private",
          allowOverwrite: "ifMatch" in cond,
          ...("ifMatch" in cond ? { ifMatch: cond.ifMatch } : {}),
          ttlDays: SYNC_TTL_DAYS,
          contentType: "application/json",
          addRandomSuffix: false,
          token,
        });
        return "ok";
      } catch (error) {
        if (isConflict(error)) return "conflict";
        throw error;
      }
    },
  };
}

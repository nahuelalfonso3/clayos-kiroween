import type { APIRoute } from "astro";
import { systemClock } from "../../core/time/clock";
import { consoleSink } from "./_ai/log";
import { InMemoryUsageStore } from "./_guard/usage-store";
import { handleSync, readSyncToken } from "./_sync/handle-sync";
import { createBlobRoomStore, type RoomStore } from "./_sync/room-store";

export const prerender = false;

/** The sync bucket: separate from the AI Usage_Store, so AI counts are never touched. */
const syncUsage = new InMemoryUsageStore();

let cached: { token: string; rooms: RoomStore } | null = null;

function roomsFor(token: string): RoomStore | null {
  if (!token) return null;
  if (!cached || cached.token !== token) cached = { token, rooms: createBlobRoomStore(token) };
  return cached.rooms;
}

const handler: APIRoute = ({ request, clientAddress }) => {
  const token = readSyncToken();
  let ip = "unknown";
  try {
    ip = clientAddress || ip;
  } catch {
    // No client address available (for example under a local preview): share one bucket.
  }
  return handleSync(request, {
    token,
    rooms: roomsFor(token),
    usage: syncUsage,
    clock: systemClock,
    log: consoleSink,
    ip,
  });
};

export const GET: APIRoute = handler;
export const POST: APIRoute = handler;
export const ALL: APIRoute = handler;

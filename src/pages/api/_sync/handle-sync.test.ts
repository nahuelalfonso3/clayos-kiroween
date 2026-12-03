import { describe, expect, it } from "vitest";
import type { SyncEnvelope } from "../../../core/sync/envelope";
import { fixedClock } from "../../../core/time/clock";
import { InMemoryUsageStore } from "../_guard/usage-store";
import { SYNC_IP_HOURLY_LIMIT, handleSync, type SyncHandlerDeps } from "./handle-sync";
import { createMemoryRoomStore, type RoomStore } from "./room-store";

const TOKEN = "vercel_blob_rw_TESTTOKEN_abc123";
const ROOM = "R".repeat(22);
const URL_BASE = "https://clayos.test/api/sync";

function envelope(version: number, ct = "A".repeat(22)): SyncEnvelope {
  return { v: 1, alg: "A256GCM", room: ROOM, iv: "A".repeat(16), ct, version };
}

function post(body: unknown): Request {
  return new Request(URL_BASE, { method: "POST", body: JSON.stringify(body) });
}
function get(room?: string): Request {
  return new Request(room ? `${URL_BASE}?room=${room}` : URL_BASE);
}

function setup(over: Partial<SyncHandlerDeps> = {}) {
  const rooms = createMemoryRoomStore();
  const lines: string[] = [];
  const usage = new InMemoryUsageStore();
  const deps: SyncHandlerDeps = {
    token: TOKEN,
    rooms,
    usage,
    clock: fixedClock(new Date("2026-11-30T10:00:00Z")),
    log: (l) => lines.push(l),
    ip: "1.2.3.4",
    ...over,
  };
  return { deps, rooms, lines, usage };
}

describe("handleSync", () => {
  it("answers 503 sync_not_configured for GET and POST without a token", async () => {
    const { deps } = setup({ token: "", rooms: null });
    for (const req of [get(ROOM), post(envelope(1))]) {
      const res = await handleSync(req, deps);
      expect(res.status).toBe(503);
      expect((await res.json()).code).toBe("sync_not_configured");
    }
  });

  it("GET without room reports configured", async () => {
    const { deps } = setup();
    const res = await handleSync(get(), deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ configured: true });
  });

  it("GET on an empty room answers 204", async () => {
    const { deps } = setup();
    const res = await handleSync(get(ROOM), deps);
    expect(res.status).toBe(204);
  });

  it("GET returns the latest envelope after pushes", async () => {
    const { deps } = setup();
    expect((await handleSync(post(envelope(1)), deps)).status).toBe(200);
    expect((await handleSync(post(envelope(2)), deps)).status).toBe(200);
    const res = await handleSync(get(ROOM), deps);
    expect(res.status).toBe(200);
    expect((await res.json()).envelope).toEqual(envelope(2));
  });

  it("answers 409 with storedVersion for a stale version", async () => {
    const { deps } = setup();
    await handleSync(post(envelope(5)), deps);
    const res = await handleSync(post(envelope(5)), deps);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe("sync_conflict");
    expect(body.storedVersion).toBe(5);
  });

  it("maps a lost race to 409 with the fresh stored version", async () => {
    const inner = createMemoryRoomStore();
    await inner.write(ROOM, envelope(3), { ifAbsent: true });
    let reads = 0;
    const racing: RoomStore = {
      async read(room) {
        reads += 1;
        // First read sees version 3; the competitor then lands version 4.
        const seen = await inner.read(room);
        if (reads === 1) {
          const cur = await inner.read(room);
          await inner.write(room, envelope(4), { ifMatch: cur!.etag });
        }
        return seen;
      },
      write: (room, env, cond) => inner.write(room, env, cond),
    };
    const { deps } = setup({ rooms: racing });
    const res = await handleSync(post(envelope(10)), deps);
    expect(res.status).toBe(409);
    expect((await res.json()).storedVersion).toBe(4);
  });

  it("answers rate_limited on the 361st request of the hour and leaves AI counts alone", async () => {
    const { deps, usage } = setup();
    const aiUsage = new InMemoryUsageStore();
    const now = deps.clock.now();
    for (let i = 0; i < SYNC_IP_HOURLY_LIMIT; i += 1) {
      expect((await handleSync(get(), deps)).status).toBe(200);
    }
    const res = await handleSync(get(), deps);
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe("rate_limited");
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect(usage.countIpInLastHour("1.2.3.4", now)).toBe(SYNC_IP_HOURLY_LIMIT);
    expect(aiUsage.countAiRequestsToday(now)).toBe(0);
    expect(usage.countAiRequestsToday(now)).toBe(0);
  });

  it("maps a storage error to 502 sync_unavailable", async () => {
    const broken: RoomStore = {
      read: async () => {
        throw new Error("boom");
      },
      write: async () => "ok",
    };
    const { deps } = setup({ rooms: broken });
    const res = await handleSync(get(ROOM), deps);
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("sync_unavailable");
  });

  it("logs no ciphertext and no token", async () => {
    const ct = "Zm9vYmFyYmF6cXV4dGVzdA";
    const { deps, lines } = setup();
    await handleSync(post(envelope(1, ct)), deps);
    await handleSync(get(ROOM), deps);
    expect(lines.length).toBe(2);
    for (const line of lines) {
      expect(line).not.toContain(ct);
      expect(line).not.toContain(TOKEN);
      expect(line).not.toContain('"ct"');
    }
  });
});

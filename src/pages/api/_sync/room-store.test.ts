import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncEnvelope } from "../../../core/sync/envelope";
import { fixedClock } from "../../../core/time/clock";
import { InMemoryUsageStore } from "../_guard/usage-store";

const blob = vi.hoisted(() => {
  class BlobPreconditionFailedError extends Error {}
  return { put: vi.fn(), get: vi.fn(), BlobPreconditionFailedError };
});
vi.mock("@vercel/blob", () => ({
  put: blob.put,
  get: blob.get,
  BlobPreconditionFailedError: blob.BlobPreconditionFailedError,
}));

import { handleSync } from "./handle-sync";
import { createBlobRoomStore } from "./room-store";

const TOKEN = "vercel_blob_rw_FAKE_token";
const ROOM = "R".repeat(22);
const env: SyncEnvelope = {
  v: 1,
  alg: "A256GCM",
  room: ROOM,
  iv: "A".repeat(16),
  ct: "A".repeat(22),
  version: 2,
};

beforeEach(() => {
  blob.put.mockReset();
  blob.get.mockReset();
});

describe("createBlobRoomStore", () => {
  it("writes a new room private, with a TTL and without overwrite", async () => {
    blob.put.mockResolvedValue({});
    const res = await createBlobRoomStore(TOKEN).write(ROOM, env, { ifAbsent: true });
    expect(res).toBe("ok");
    const [path, , opts] = blob.put.mock.calls[0]!;
    expect(path).toBe(`sync/${ROOM}.json`);
    expect(opts).toMatchObject({
      access: "private",
      ttlDays: 60,
      allowOverwrite: false,
      addRandomSuffix: false,
      token: TOKEN,
    });
    expect(opts).not.toHaveProperty("ifMatch");
  });

  it("passes ifMatch and allows overwrite for an existing room", async () => {
    blob.put.mockResolvedValue({});
    await createBlobRoomStore(TOKEN).write(ROOM, env, { ifMatch: '"etag-1"' });
    expect(blob.put.mock.calls[0]![2]).toMatchObject({
      access: "private",
      ttlDays: 60,
      allowOverwrite: true,
      ifMatch: '"etag-1"',
    });
  });

  it("reads privately and uncached", async () => {
    blob.get.mockResolvedValue({
      statusCode: 200,
      stream: new Response(JSON.stringify(env)).body,
      blob: { etag: '"e"' },
    });
    const stored = await createBlobRoomStore(TOKEN).read(ROOM);
    expect(stored).toEqual({ envelope: env, etag: '"e"' });
    expect(blob.get.mock.calls[0]![1]).toMatchObject({
      access: "private",
      useCache: false,
      token: TOKEN,
    });
  });

  it("reads an unparseable stored body as empty", async () => {
    blob.get.mockResolvedValue({
      statusCode: 200,
      stream: new Response("not json").body,
      blob: { etag: '"e"' },
    });
    expect(await createBlobRoomStore(TOKEN).read(ROOM)).toBeNull();
  });

  it("maps a precondition failure and 'already exists' to conflict", async () => {
    const store = createBlobRoomStore(TOKEN);
    blob.put.mockRejectedValueOnce(new blob.BlobPreconditionFailedError("etag mismatch"));
    expect(await store.write(ROOM, env, { ifMatch: '"x"' })).toBe("conflict");
    blob.put.mockRejectedValueOnce(new Error("This blob already exists"));
    expect(await store.write(ROOM, env, { ifAbsent: true })).toBe("conflict");
  });

  it("maps any other Blob error to sync_unavailable through the handler", async () => {
    blob.get.mockResolvedValue(null);
    blob.put.mockRejectedValue(new Error("network down"));
    const res = await handleSync(
      new Request("https://clayos.test/api/sync", { method: "POST", body: JSON.stringify(env) }),
      {
        token: TOKEN,
        rooms: createBlobRoomStore(TOKEN),
        usage: new InMemoryUsageStore(),
        clock: fixedClock(new Date("2026-11-30T10:00:00Z")),
        log: () => {},
        ip: "1.2.3.4",
      },
    );
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("sync_unavailable");
  });
});

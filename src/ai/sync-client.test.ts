import { describe, expect, it } from "vitest";
import { createSyncTransport } from "./sync-client";

const envelope = { v: 1, alg: "A256GCM", room: "A".repeat(22), iv: "A".repeat(16), ct: "A".repeat(22), version: 1 } as const;
const reply = (status: number, body?: unknown) =>
  (async () => new Response(body === undefined ? null : JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("sync transport", () => {
  it("maps GET results", async () => {
    expect(await createSyncTransport(reply(200, { envelope })).get(envelope.room)).toEqual({ kind: "ok", envelope });
    expect(await createSyncTransport(reply(204)).get(envelope.room)).toEqual({ kind: "empty" });
    expect(await createSyncTransport(reply(429, {})).get(envelope.room)).toEqual({ kind: "failed", reason: "rate-limited" });
    expect(await createSyncTransport(reply(503, {})).get(envelope.room)).toEqual({ kind: "failed", reason: "server" });
    expect(await createSyncTransport(reply(200, { envelope: { x: 1 } })).get(envelope.room)).toEqual({ kind: "failed", reason: "server" });
    const down = (async () => {
      throw new TypeError("network");
    }) as unknown as typeof fetch;
    expect(await createSyncTransport(down).get(envelope.room)).toEqual({ kind: "failed", reason: "offline" });
  });

  it("maps POST results and sends only the envelope", async () => {
    let sent = "";
    const spy = (async (_u: string, init: RequestInit) => {
      sent = String(init.body);
      return new Response(JSON.stringify({ version: 1 }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await createSyncTransport(spy).post(envelope)).toEqual({ kind: "ok", version: 1 });
    expect(JSON.parse(sent)).toEqual(envelope);
    expect(await createSyncTransport(reply(409, { code: "sync_conflict", storedVersion: 4 })).post(envelope)).toEqual({ kind: "conflict", storedVersion: 4 });
    expect(await createSyncTransport(reply(429, {})).post(envelope)).toEqual({ kind: "failed", reason: "rate-limited" });
    expect(await createSyncTransport(reply(502, {})).post(envelope)).toEqual({ kind: "failed", reason: "server" });
  });
});

import { describe, expect, it } from "vitest";
import { PairingSchema } from "../profile/device-record";
import { SyncEnvelopeSchema, SyncSnapshotSchema, syncAad } from "../../core/sync";
import { generatePairing, openEnvelope, sealSnapshot } from "./sync-crypto";

const snapshot = SyncSnapshotSchema.parse({
  format: 1,
  profileId: "own-0123456789abcdef",
  collections: [],
  entries: [],
});
const NOW = new Date("2026-01-01T00:00:00.000Z");

describe("sync-crypto", () => {
  it("generates a valid, unique pairing", async () => {
    const a = await generatePairing("own-0123456789abcdef", NOW);
    const b = await generatePairing("own-0123456789abcdef", NOW);
    expect(PairingSchema.safeParse(a).success).toBe(true);
    expect(a.roomId).not.toBe(b.roomId);
    expect(a.key).not.toBe(b.key);
  });

  it("round-trips, with a fresh iv per envelope", async () => {
    const p = await generatePairing("own-0123456789abcdef", NOW);
    const e1 = await sealSnapshot(snapshot, p, 1);
    const e2 = await sealSnapshot(snapshot, p, 1);
    expect(SyncEnvelopeSchema.safeParse(e1).success).toBe(true);
    expect(e1.iv).not.toBe(e2.iv);
    expect(await openEnvelope(e1, p)).toEqual({ ok: true, snapshot });
  });

  it("fails on wrong key, changed version, other room and bad plaintext", async () => {
    const p = await generatePairing("own-0123456789abcdef", NOW);
    const other = await generatePairing("own-0123456789abcdef", NOW);
    const e = await sealSnapshot(snapshot, p, 3);
    expect(await openEnvelope(e, { ...p, key: other.key })).toEqual({ ok: false, reason: "decrypt" });
    expect(await openEnvelope({ ...e, version: 4 }, p)).toEqual({ ok: false, reason: "decrypt" });
    expect(await openEnvelope({ ...e, room: other.roomId }, p)).toEqual({ ok: false, reason: "room" });

    // Valid ciphertext of non-snapshot JSON → parse.
    const key = await crypto.subtle.importKey(
      "raw",
      Uint8Array.from(atob(p.key.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0)),
      "AES-GCM",
      false,
      ["encrypt"],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(syncAad(p.roomId, 1)) },
        key,
        new TextEncoder().encode('{"x":1}'),
      ),
    );
    const b64 = (u: Uint8Array) =>
      btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(
      await openEnvelope({ v: 1, alg: "A256GCM", room: p.roomId, iv: b64(iv), ct: b64(ct), version: 1 }, p),
    ).toEqual({ ok: false, reason: "parse" });
  });
});

import {
  SyncEnvelopeSchema,
  SyncSnapshotSchema,
  syncAad,
  type SyncEnvelope,
  type SyncSnapshot,
} from "../../core/sync";
import type { Pairing } from "../profile/device-record";

export type OpenResult =
  | { ok: true; snapshot: SyncSnapshot }
  | { ok: false; reason: "decrypt" | "parse" | "room" };

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const std = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(std + "=".repeat((4 - (std.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function importKey(pairing: Pairing): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", fromBase64Url(pairing.key), { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

/** A new Pairing: a random 16-byte room and a fresh AES-GCM 256 key. Never log the key. */
export async function generatePairing(profileId: string, now: Date): Promise<Pairing> {
  const room = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  return {
    roomId: toBase64Url(room),
    key: toBase64Url(raw),
    profileId,
    pairedAt: now.toISOString(),
  };
}

/** Encrypts a snapshot into an envelope bound to its room and version. */
export async function sealSnapshot(
  snapshot: SyncSnapshot,
  pairing: Pairing,
  version: number,
): Promise<SyncEnvelope> {
  const key = await importKey(pairing);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(snapshot));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv,
        additionalData: new TextEncoder().encode(syncAad(pairing.roomId, version)),
      },
      key,
      plain,
    ),
  );
  return SyncEnvelopeSchema.parse({
    v: 1,
    alg: "A256GCM",
    room: pairing.roomId,
    iv: toBase64Url(iv),
    ct: toBase64Url(ct),
    version,
  });
}

/** Decrypts an envelope; never throws. The caller keeps local data on failure. */
export async function openEnvelope(envelope: SyncEnvelope, pairing: Pairing): Promise<OpenResult> {
  if (envelope.room !== pairing.roomId) return { ok: false, reason: "room" };
  let plain: ArrayBuffer;
  try {
    const key = await importKey(pairing);
    plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: fromBase64Url(envelope.iv),
        additionalData: new TextEncoder().encode(syncAad(envelope.room, envelope.version)),
      },
      key,
      fromBase64Url(envelope.ct),
    );
  } catch {
    return { ok: false, reason: "decrypt" };
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(plain);
    const parsed = SyncSnapshotSchema.safeParse(JSON.parse(text));
    return parsed.success ? { ok: true, snapshot: parsed.data } : { ok: false, reason: "parse" };
  } catch {
    return { ok: false, reason: "parse" };
  }
}

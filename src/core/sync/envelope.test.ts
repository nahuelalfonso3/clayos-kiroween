import { describe, expect, it } from "vitest";
import {
  SYNC_CT_MAX_BYTES,
  SYNC_CT_MIN_BYTES,
  SyncEnvelopeSchema,
  decodedLength,
  syncAad,
} from "./envelope";

/** A canonical (zero padding bits) base64url string that decodes to `bytes` bytes. */
const b64 = (bytes: number): string => "A".repeat(Math.ceil((bytes * 4) / 3));

const ROOM = "A".repeat(22);

const envelope = (over: Record<string, unknown> = {}) => ({
  v: 1,
  alg: "A256GCM",
  room: ROOM,
  iv: b64(12),
  ct: b64(SYNC_CT_MIN_BYTES),
  version: 1,
  ...over,
});

const ok = (over: Record<string, unknown> = {}) => SyncEnvelopeSchema.safeParse(envelope(over)).success;

describe("decodedLength", () => {
  it("counts the bytes of canonical unpadded base64url", () => {
    expect(decodedLength("")).toBe(0);
    expect(decodedLength(b64(11))).toBe(11);
    expect(decodedLength(b64(12))).toBe(12);
    expect(decodedLength(b64(13))).toBe(13);
  });

  it("returns null for a length of 1 mod 4, bad characters and nonzero padding bits", () => {
    expect(decodedLength("AAAAA")).toBeNull();
    expect(decodedLength("AAA=")).toBeNull();
    expect(decodedLength("AB")).toBeNull();
    expect(decodedLength("AAB")).toBeNull();
    expect(decodedLength("AA")).toBe(1);
    expect(decodedLength("AAA")).toBe(2);
  });
});

describe("SyncEnvelopeSchema", () => {
  it("accepts a well-formed envelope", () => {
    expect(ok()).toBe(true);
  });

  it("accepts a 12-byte iv and rejects 11 or 13 bytes", () => {
    expect(ok({ iv: b64(12) })).toBe(true);
    expect(ok({ iv: b64(11) })).toBe(false);
    expect(ok({ iv: b64(13) })).toBe(false);
  });

  it("bounds ct between 16 bytes and 512 KB", () => {
    expect(ok({ ct: b64(15) })).toBe(false);
    expect(ok({ ct: b64(16) })).toBe(true);
    expect(ok({ ct: b64(SYNC_CT_MAX_BYTES) })).toBe(true);
    expect(ok({ ct: b64(SYNC_CT_MAX_BYTES + 1) })).toBe(false);
  });

  it("rejects a non-canonical base64url string", () => {
    // 22 characters decode to 16 bytes, but a last character of B sets padding bits.
    expect(ok({ ct: `${"A".repeat(21)}B` })).toBe(false);
    expect(ok({ ct: `${"A".repeat(21)}=` })).toBe(false);
    expect(ok({ iv: `${"A".repeat(15)}=` })).toBe(false);
  });

  it("rejects extra keys, a wrong version tag, algorithm or room length", () => {
    expect(ok({ extra: 1 })).toBe(false);
    expect(ok({ v: 2 })).toBe(false);
    expect(ok({ alg: "A128GCM" })).toBe(false);
    expect(ok({ room: "A".repeat(21) })).toBe(false);
    expect(ok({ room: "A".repeat(23) })).toBe(false);
  });

  it("requires a positive integer version", () => {
    expect(ok({ version: 0 })).toBe(false);
    expect(ok({ version: 1.5 })).toBe(false);
    expect(ok({ version: 7 })).toBe(true);
  });
});

describe("syncAad", () => {
  it("binds the room and the version", () => {
    expect(syncAad("abc", 3)).toBe("clayos-sync:1:abc:3");
    expect(syncAad(ROOM, 12)).toBe(`clayos-sync:1:${ROOM}:12`);
  });
});

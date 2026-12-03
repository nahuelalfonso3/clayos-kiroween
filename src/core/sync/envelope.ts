import { z } from "zod";

/** Room id: 16 bytes as base64url, no padding. */
export const SYNC_ROOM_CHARS = 22;
/** AES-GCM ciphertext is at least the 16-byte tag. */
export const SYNC_CT_MIN_BYTES = 16;
export const SYNC_CT_MAX_BYTES = 524_288;
/** base64url of 512 KB plus the other fields. */
export const SYNC_MAX_BODY_BYTES = 720_000;

export const Base64Url = z.string().regex(/^[A-Za-z0-9_-]*$/);

const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/**
 * Number of bytes a canonical, unpadded base64url string decodes to.
 * Returns null when the string is not canonical: a character outside the
 * alphabet, a length of 1 mod 4, or nonzero padding bits in the last character.
 */
export function decodedLength(b64url: string): number | null {
  if (!/^[A-Za-z0-9_-]*$/.test(b64url)) return null;
  const rem = b64url.length % 4;
  if (rem === 1) return null;
  if (rem !== 0) {
    const last = B64_ALPHABET.indexOf(b64url[b64url.length - 1] as string);
    const mask = rem === 2 ? 0b1111 : 0b11;
    if ((last & mask) !== 0) return null;
  }
  return Math.floor((b64url.length * 3) / 4);
}

export const SyncEnvelopeSchema = z.strictObject({
  v: z.literal(1),
  alg: z.literal("A256GCM"),
  room: Base64Url.length(SYNC_ROOM_CHARS),
  iv: Base64Url.refine((s) => decodedLength(s) === 12),
  ct: Base64Url.refine((s) => {
    const n = decodedLength(s);
    return n !== null && n >= SYNC_CT_MIN_BYTES && n <= SYNC_CT_MAX_BYTES;
  }),
  version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export type SyncEnvelope = z.infer<typeof SyncEnvelopeSchema>;

/** Additional authenticated data bound to one envelope. */
export function syncAad(room: string, version: number): string {
  return `clayos-sync:1:${room}:${version}`;
}

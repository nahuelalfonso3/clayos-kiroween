import { SYNC_ROOM_CHARS } from "./envelope";

/** A 256-bit key as unpadded base64url. */
const PAIR_KEY_CHARS = 43;

const ROOM_RE = new RegExp(`^[A-Za-z0-9_-]{${SYNC_ROOM_CHARS}}$`);
const KEY_RE = new RegExp(`^[A-Za-z0-9_-]{${PAIR_KEY_CHARS}}$`);

export function encodePairFragment(roomId: string, key: string): string {
  return `pair=${roomId}.${key}`;
}

/** Reads `pair=<room>.<key>` (with or without a leading `#`). Anything else is null. */
export function decodePairFragment(hash: string): { roomId: string; key: string } | null {
  const body = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!body.startsWith("pair=")) return null;
  const parts = body.slice("pair=".length).split(".");
  if (parts.length !== 2) return null;
  const [roomId, key] = parts as [string, string];
  if (!ROOM_RE.test(roomId) || !KEY_RE.test(key)) return null;
  return { roomId, key };
}

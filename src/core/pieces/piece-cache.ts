import { cacheKey } from "../genome/cache-key";
import type { PieceCacheEntry } from "./schema";

export type PieceCache = readonly PieceCacheEntry[];

/** The entry whose `requests` hold a text with the same Cache_Key, or null. */
export function lookupPieceCache(cache: PieceCache, text: string): PieceCacheEntry | null {
  const key = cacheKey(text);
  return cache.find((entry) => entry.requests.some((r) => cacheKey(r) === key)) ?? null;
}

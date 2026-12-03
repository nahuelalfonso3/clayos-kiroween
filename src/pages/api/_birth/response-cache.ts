import { z } from "zod";
import { BirthAnswerSchema } from "./birth-answer";
import { cacheKey } from "./cache-key";

/** One Response_Cache file. Only real model output is cached: origin is `model` or `fallback-model`. */
export const CacheEntrySchema = z.strictObject({
  requests: z.array(z.string().min(1)).min(1),
  answer: BirthAnswerSchema.refine(
    (answer) => answer.origin === "model" || answer.origin === "fallback-model",
    { message: "a cached answer must come from a model" },
  ),
  recordedWith: z.string().min(1),
  recordedAt: z.iso.datetime(),
});
export type CacheEntry = z.infer<typeof CacheEntrySchema>;

export type ResponseCache = readonly CacheEntry[];

/** The entry whose `requests` hold a text with the same Cache_Key, or null. */
export function lookupCache(cache: ResponseCache, text: string): CacheEntry | null {
  const key = cacheKey(text);
  return cache.find((entry) => entry.requests.some((request) => cacheKey(request) === key)) ?? null;
}

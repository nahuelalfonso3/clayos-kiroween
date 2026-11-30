/**
 * The Cache_Key of a request text: lower-cased, trimmed, runs of white space
 * collapsed to one space, trailing `.`, `!` and `?` removed.
 */
export function cacheKey(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/, "");
}

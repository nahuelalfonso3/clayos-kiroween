import { z } from "zod";

/** A trimmed, non-empty string of at most `max` characters with no line break. */
function oneLine(max: number) {
  return z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !/[\r\n\u2028\u2029]/.test(s), { message: "must be a single line" });
}

/** One sentence of text, for example a Hypothesis (trimmed, non-empty, at most `max` characters, no line break). */
export function oneSentence(max: number) {
  return oneLine(max);
}

/** A short name, for example a Nickname (trimmed, non-empty, at most `max` characters, no line break). */
export function shortName(max: number) {
  return oneLine(max);
}

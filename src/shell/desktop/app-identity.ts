/** Pure helpers that turn a genome's `species` into what the shell shows. */

const LETTERS_ONLY = /^\p{L}+$/u;

export { appTitle } from "../../core/genome/app-title";

/**
 * App_Monogram: from the space-separated words of the title made only of
 * letters. Two or more: the first letter of each of the first two. One: its
 * first two letters. The second letter is lower-case. With none, the first two
 * characters of the title.
 */
export function appMonogram(title: string): string {
  const words = title.split(/\s+/).filter((word) => LETTERS_ONLY.test(word));
  const [first, second] = words;
  if (first === undefined) return Array.from(title).slice(0, 2).join("");
  const letters =
    second === undefined
      ? Array.from(first).slice(0, 2)
      : [Array.from(first)[0] as string, Array.from(second)[0] as string];
  const [a = "", b = ""] = letters;
  return a.toUpperCase() + b.toLowerCase();
}

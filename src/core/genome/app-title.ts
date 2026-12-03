const DIGITS_ONLY = /^\p{Nd}+$/u;

function capitalize(word: string): string {
  const [first = "", ...rest] = Array.from(word);
  return first.toUpperCase() + rest.join("");
}

/**
 * App_Title: hyphens become spaces, except a hyphen right after a word made
 * only of digits, and each word starts with a capital letter.
 * `7-minute-workout` → "7-Minute Workout", `dev-news` → "Dev News".
 */
export function appTitle(species: string): string {
  const words = species.split("-").filter((word) => word.length > 0);
  let title = "";
  words.forEach((word, index) => {
    if (index > 0) title += DIGITS_ONLY.test(words[index - 1] as string) ? "-" : " ";
    title += capitalize(word);
  });
  return title;
}

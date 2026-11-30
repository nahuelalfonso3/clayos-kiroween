import { KIT_TYPES, type KitType } from "../../../core/genome";

const MAX_SPECIES = 40;
const FALLBACK_SPECIES = "newcomer";

/**
 * Lower-case words joined by hyphens, at most 40 characters, never empty.
 * Non-letter, non-digit characters separate words.
 */
export function toSpecies(text: string): string {
  const words = text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0);
  let out = words.join("-").slice(0, MAX_SPECIES).replace(/^-+|-+$/g, "");
  if (out === "") out = FALLBACK_SPECIES;
  return out;
}

/** Keyword table, checked in order; the first piece with a matching keyword wins. */
const KEYWORDS: ReadonlyArray<readonly [KitType, readonly string[]]> = [
  ["timer", ["timer", "stopwatch", "countdown", "pomodoro", "workout", "exercise", "interval", "meditat", "minute", "focus"]],
  ["calendar", ["calendar", "schedule", "plan", "agenda", "appointment", "event", "meeting", "deadline", "trip", "week"]],
  ["chart", ["chart", "graph", "spend", "spending", "expense", "budget", "track", "habit", "weight", "mood", "sleep", "progress"]],
  ["cards", ["news", "digest", "headline", "article", "read", "reading", "feed", "brief", "stories"]],
  ["table", ["table", "compare", "comparison", "spreadsheet", "grid", "inventory"]],
  ["form", ["form", "survey", "questionnaire", "checklist", "todo", "to-do", "task", "tasks"]],
  ["list", ["list", "log", "journal", "diary", "note", "notes", "ideas", "collection", "shopping", "groceries"]],
  ["text", ["text", "write", "quote", "summary", "memo"]],
];

/** The closest kit piece for a request, from the text alone. Deterministic; defaults to `list`. */
export function closestKitPiece(text: string): KitType {
  const lower = text.toLowerCase();
  for (const [piece, words] of KEYWORDS) {
    if (words.some((w) => lower.includes(w))) return piece;
  }
  return "list";
}

// Guards the table against drifting from the kit.
for (const [piece] of KEYWORDS) {
  if (!KIT_TYPES.includes(piece)) throw new Error(`Unknown kit piece ${piece}`);
}

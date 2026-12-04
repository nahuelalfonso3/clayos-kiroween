import type { UiLanguage } from "../../i18n";

/** What a launcher request asks for: a change of the whole system's look, or a new app. */
export type LookIntent = "look" | "app";

const STRONG = {
  en: [
    "wallpaper",
    "background image",
    "color scheme",
    "colour scheme",
    "make it feel like",
    "make it look like",
    "dark mode",
    "light mode",
    // Needs of a person (accessibility): the whole system should adapt.
    "bigger",
    "larger text",
    "hard to read",
    "can't see well",
    "cant see well",
    "low vision",
    "my hands",
    "tremor",
    "hard to tap",
    "hard to click",
    "easier to tap",
    "dyslexia",
    "can't hear",
    "cant hear",
    "deaf",
    "less motion",
    "motion sickness",
  ],
  es: [
    "fondo de pantalla",
    "que se sienta como",
    "que parezca",
    "modo oscuro",
    "modo claro",
    "mas grande",
    "letra mas grande",
    "me cuesta leer",
    "no veo bien",
    "baja vision",
    "mis manos",
    "temblor",
    "me cuesta tocar",
    "dislexia",
    "no escucho",
    "sordo",
    "menos movimiento",
    "me mareo",
  ],
} as const;

const WEAK = {
  en: ["background", "theme", "colors", "colours", "palette"],
  es: ["fondo", "tema", "colores", "paleta"],
} as const;

const APP_CUES = {
  en: [
    "app",
    "tracker",
    "track",
    "log",
    "list",
    "timer",
    "clock",
    "planner",
    "checklist",
    "digest",
    "music",
    "noise",
    "check",
    "park",
  ],
  es: ["aplicacion", "lista", "registro", "temporizador", "reloj", "musica", "ruido"],
} as const;

/** Lowercase, then drop diacritics (NFD, remove combining marks). */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Whole-word / whole-phrase match on folded text. */
function containsAny(folded: string, phrases: readonly string[]): boolean {
  return phrases.some((phrase) => {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(folded);
  });
}

/** Both languages are always checked; `language` only decides which list goes first. */
function ordered<T>(lists: { en: readonly T[]; es: readonly T[] }, language: UiLanguage): T[] {
  return language === "es" ? [...lists.es, ...lists.en] : [...lists.en, ...lists.es];
}

/**
 * Decides whether a request is about the system's look or about a new app.
 * Strong phrases always mean `look`. Weak words mean `look` only when no app cue appears.
 */
export function detectLookIntent(text: string, language: UiLanguage): LookIntent {
  const folded = fold(text);
  if (containsAny(folded, ordered(STRONG, language))) return "look";
  if (!containsAny(folded, ordered(WEAK, language))) return "app";
  return containsAny(folded, ordered(APP_CUES, language)) ? "app" : "look";
}

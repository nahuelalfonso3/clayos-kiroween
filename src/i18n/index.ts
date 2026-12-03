import en from "./en.json";
import es from "./es.json";
import type { Catalog } from "./translate";

// Language choice, locales and catalog comparison.

export const CATALOGS = { en, es } satisfies Record<string, Catalog>;

export const UI_LANGUAGES = ["en", "es"] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];
export type LanguageSetting = "system" | UiLanguage;
export type LocalePurpose = "default" | "clock" | "us";

/** `system` follows the navigator: Spanish when it starts with `es` (any case), English otherwise. */
export function resolveUiLanguage(
  setting: LanguageSetting,
  navigatorLanguage: string | undefined,
): UiLanguage {
  if (setting !== "system") return setting;
  return typeof navigatorLanguage === "string" && /^es/i.test(navigatorLanguage.trim())
    ? "es"
    : "en";
}

/** BCP 47 locale for formatting: `en`, `en-GB` (clock), `en-US` (us); `es-419` for every Spanish purpose. */
export function localeFor(lang: UiLanguage, purpose: LocalePurpose = "default"): string {
  if (lang === "es") return "es-419";
  if (purpose === "clock") return "en-GB";
  if (purpose === "us") return "en-US";
  return "en";
}

/** Same pattern the translator uses, so both agree on what a Placeholder is. */
const PLACEHOLDER = /\{([a-zA-Z][a-zA-Z0-9-]*)(?::([^|}]*)\|([^}]*))?\}/g;

/** Sorted multiset of Placeholder names in `text`; a plural form counts as a Placeholder of its name. */
export function placeholders(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1] as string).sort();
}

export interface CatalogDrift {
  /** Keys in `a` that `b` lacks. */
  missing: string[];
  /** Keys in `b` that `a` lacks. */
  extra: string[];
  /** Shared keys whose Placeholder multisets differ. */
  placeholderMismatch: string[];
}

/** Compares `b` against the reference `a`. */
export function catalogDrift(a: Catalog, b: Catalog): CatalogDrift {
  const missing: string[] = [];
  const extra: string[] = [];
  const placeholderMismatch: string[] = [];
  for (const key of Object.keys(a)) {
    if (!Object.hasOwn(b, key)) {
      missing.push(key);
      continue;
    }
    const left = placeholders(a[key] as string);
    const right = placeholders(b[key] as string);
    if (left.length !== right.length || left.some((name, i) => name !== right[i])) {
      placeholderMismatch.push(key);
    }
  }
  for (const key of Object.keys(b)) if (!Object.hasOwn(a, key)) extra.push(key);
  return { missing, extra, placeholderMismatch };
}

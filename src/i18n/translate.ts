export type Catalog = Readonly<Record<string, string>>;
export type TranslateValues = Readonly<Record<string, string | number>>;
export type Translator = (key: string, values?: TranslateValues) => string;

/**
 * Builds `t(key, values?)` over a flat catalog. `{name}` placeholders are
 * replaced from `values`; an unknown placeholder is left as written, and a
 * missing key returns the key itself instead of throwing. `{name:one|other}`
 * picks a word by the numeric value of `name` (`one` when it equals 1).
 */
export function createTranslator(catalog: Catalog): Translator {
  return (key, values) => {
    const text = Object.hasOwn(catalog, key) ? catalog[key] : undefined;
    if (text === undefined) return key;
    if (!values) return text;
    return text.replace(
      /\{([a-zA-Z][a-zA-Z0-9-]*)(?::([^|}]*)\|([^}]*))?\}/g,
      (match, name: string, one?: string, other?: string) => {
        if (!Object.hasOwn(values, name)) return match;
        if (one === undefined) return String(values[name]);
        return Number(values[name]) === 1 ? one : (other ?? "");
      },
    );
  };
}

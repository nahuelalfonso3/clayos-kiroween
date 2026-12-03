import { ACCENT_TOKENS, type AccentToken } from "./schema";
/** The app accent of an unparsed genome, or undefined when it has none or an unknown one. */
export function genomeAccent(genome: unknown): AccentToken | undefined {
  if (typeof genome !== "object" || genome === null) return undefined;
  const value = (genome as { accent?: unknown }).accent;
  return ACCENT_TOKENS.find((token) => token === value);
}
/** CSS variable names for an accent token: the strong color and its soft tint. */
export function accentVars(token: AccentToken): { readonly strong: string; readonly soft: string } {
  switch (token) {
    case "life":
      return { strong: "var(--clay-color-life)", soft: "var(--clay-color-life-soft)" };
    case "muted":
      return { strong: "var(--clay-color-muted)", soft: "var(--clay-color-field)" };
    case "accent":
      return { strong: "var(--clay-color-accent)", soft: "var(--clay-color-accent-soft)" };
  }
}

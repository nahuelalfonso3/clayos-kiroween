import type { Translator } from "../../i18n/translate";

export interface GenerationLabelInput {
  gen: number;
  /** The genome's `born` instant (ISO 8601 string or Date). */
  born: string | Date;
  /** The current instant, taken from the Clock by the caller. */
  now: Date;
  t: Translator;
  /** BCP 47 locale for the relative time; English when absent. */
  locale?: string;
  /** True for a Simulated_Specimen: the label then ends with the Simulated_Label. */
  simulated?: boolean;
}

const UNITS: ReadonlyArray<readonly [Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 24 * 3600_000],
  ["month", 30 * 24 * 3600_000],
  ["day", 24 * 3600_000],
  ["hour", 3600_000],
  ["minute", 60_000],
];

function relativeTime(born: Date, now: Date, locale: string): string {
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "always" });
  const diff = born.getTime() - now.getTime();
  const abs = Math.abs(diff);
  for (const [unit, size] of UNITS) {
    if (abs >= size) return formatter.format(Math.trunc(diff / size), unit);
  }
  return formatter.format(0, "minute");
}

/**
 * "Gen 1 · born 2 days ago" for the first generation, "Gen 4 · evolved 2 days
 * ago" for later ones. Takes instants and never reads a clock.
 */
export function generationLabel(input: GenerationLabelInput): string {
  const label = baseLabel(input);
  return input.simulated ? `${label} · ${input.t("simulated.label")}` : label;
}

function baseLabel({ gen, born, now, t, locale = "en" }: GenerationLabelInput): string {
  const bornAt = born instanceof Date ? born : new Date(born);
  // Under a minute old, or born a few ms ahead of the Clock: never "in 0 minutes".
  if (now.getTime() - bornAt.getTime() < 60_000) {
    return t(gen <= 1 ? "generation.born-now" : "generation.evolved-now", { gen });
  }
  const ago = t("generation.ago", { relative: relativeTime(bornAt, now, locale) });
  return t(gen <= 1 ? "generation.born" : "generation.evolved", { gen, ago });
}

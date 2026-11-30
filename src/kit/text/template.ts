import type { Clock } from "../../core/time/clock";

/** Minimal local record shape (the kit never imports the store). */
export type TemplateRecord = { id: string } & Record<string, unknown>;

export type TemplatePeriod = "today" | "week";

export type TemplateExpression =
  | { kind: "count"; collection: string; period?: TemplatePeriod }
  | { kind: "sum"; collection: string; field: string; period?: TemplatePeriod };

/** Shown in place of a malformed expression or a foreign collection. */
export const EM_DASH = "\u2014";

const NAME = "[A-Za-z_][A-Za-z0-9_-]*";
const COUNT_RE = new RegExp(`^count\\s+(${NAME})(?:\\s+(today|week))?$`);
const SUM_RE = new RegExp(`^sum\\s+(${NAME})\\.(${NAME})(?:\\s+(today|week))?$`);
const EXPRESSION_RE = /\{\{([^{}]*)\}\}/g;

/** Parses the inside of `{{ ... }}`; returns null when malformed. */
export function parseExpression(source: string): TemplateExpression | null {
  const text = source.trim();
  const count = COUNT_RE.exec(text);
  if (count) {
    return { kind: "count", collection: count[1] as string, period: count[2] as TemplatePeriod | undefined };
  }
  const sum = SUM_RE.exec(text);
  if (sum) {
    return {
      kind: "sum",
      collection: sum[1] as string,
      field: sum[2] as string,
      period: sum[3] as TemplatePeriod | undefined,
    };
  }
  return null;
}

/** The record's `at` as a Date when it is a valid ISO 8601 string, else null. */
function recordInstant(record: TemplateRecord): Date | null {
  const at = record["at"];
  if (typeof at !== "string") return null;
  if (!/^\d{4}-\d{2}-\d{2}(?:[T ]|$)/.test(at)) return null;
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** [start, end) of the local day or Monday-based local week holding `now`. */
function periodBounds(period: TemplatePeriod, now: Date): [number, number] {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  if (period === "today") {
    return [new Date(y, m, d).getTime(), new Date(y, m, d + 1).getTime()];
  }
  const offset = (now.getDay() + 6) % 7; // Monday = 0
  return [new Date(y, m, d - offset).getTime(), new Date(y, m, d - offset + 7).getTime()];
}

function inPeriod(record: TemplateRecord, bounds: [number, number] | null): boolean {
  if (!bounds) return true;
  const instant = recordInstant(record);
  if (!instant) return true; // no Record_Instant counts in both periods
  const time = instant.getTime();
  return time >= bounds[0] && time < bounds[1];
}

/** Evaluates a parsed expression over the records; the result is a plain number. */
export function evaluateExpression(
  expression: TemplateExpression,
  records: readonly TemplateRecord[],
  clock: Clock,
): number {
  const bounds = expression.period ? periodBounds(expression.period, clock.now()) : null;
  const selected = records.filter((record) => inPeriod(record, bounds));
  if (expression.kind === "count") return selected.length;
  let total = 0;
  for (const record of selected) {
    const value = record[expression.field];
    if (typeof value === "number" && Number.isFinite(value)) total += value;
  }
  return total;
}

/**
 * Renders a template: each `{{...}}` is replaced by its formatted value, or by
 * an em dash when malformed or naming a collection other than `reads`. All
 * other characters pass through unchanged.
 */
export function renderTemplate(
  template: string,
  records: readonly TemplateRecord[],
  reads: string | undefined,
  clock: Clock,
  locale: string,
): string {
  let formatter: Intl.NumberFormat;
  try {
    formatter = new Intl.NumberFormat(locale);
  } catch {
    formatter = new Intl.NumberFormat("en");
  }
  return template.replace(EXPRESSION_RE, (_match, inner: string) => {
    const expression = parseExpression(inner);
    if (!expression || reads === undefined || expression.collection !== reads) return EM_DASH;
    return formatter.format(evaluateExpression(expression, records, clock));
  });
}

/**
 * Top bar date and time formatting (Requirements 6.4, 6.5).
 *
 * Pure: takes a Date (from the injected Clock) and formats it in the device's
 * time zone unless a zone is given. Parts are assembled by hand so the output
 * does not depend on the ICU version's punctuation.
 */

const DEFAULT_LOCALE = "en-GB";

function partsOf(
  date: Date,
  options: Intl.DateTimeFormatOptions,
  locale: string,
): Map<string, string> {
  const parts = new Intl.DateTimeFormat(locale, options).formatToParts(date);
  return new Map(parts.map((p) => [p.type, p.value]));
}

/** Short date: weekday, day and month, for example "Thu 26 Nov". */
export function formatDate(
  date: Date,
  timeZone?: string,
  locale: string = DEFAULT_LOCALE,
): string {
  const p = partsOf(
    date,
    { weekday: "short", day: "numeric", month: "short", timeZone },
    locale,
  );
  return `${p.get("weekday") ?? ""} ${p.get("day") ?? ""} ${p.get("month") ?? ""}`;
}

/** 24-hour time without a leading zero on the hour, for example "7:42" or "21:05". */
export function formatTime(
  date: Date,
  timeZone?: string,
  locale: string = DEFAULT_LOCALE,
): string {
  const p = partsOf(
    date,
    { hour: "numeric", minute: "2-digit", hourCycle: "h23", timeZone },
    locale,
  );
  const hour = String(Number(p.get("hour") ?? "0"));
  return `${hour}:${p.get("minute") ?? "00"}`;
}

/**
 * Identifies the minute an instant falls in. Two instants share a key exactly
 * when they are in the same minute, so a change of key means the top bar
 * should refresh.
 */
export function minuteKey(date: Date): number {
  return Math.floor(date.getTime() / 60_000);
}

import type { Translator } from "../../i18n/translate";

/** Local Monday 00:00 of the week containing `now`, using the device's time zone. */
export function weekStart(now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(now);
  const order = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const back = Math.max(0, order.indexOf(parts));
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 0, 0, 0, 0);
}

/**
 * Time_Recovered_Counter label (Requirements 18.4, 18.7). Pure.
 *
 * Whole minutes from 1 minute up, whole seconds below it, the short form when
 * the Work_Area is narrow, and `null` (hide the counter) while nothing whole
 * has been recovered. The wording always says it is an estimate.
 */
export function formatTimeRecovered(
  ms: number,
  narrow: boolean,
  t: Translator,
): string | null {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  if (ms < 60_000) {
    const seconds = Math.floor(ms / 1000);
    return seconds < 1 ? null : t("topbar.time-recovered.seconds", { n: seconds });
  }
  const n = Math.floor(ms / 60_000);
  return t(narrow ? "topbar.time-recovered.short" : "topbar.time-recovered", { n });
}

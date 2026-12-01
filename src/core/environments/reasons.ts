import { localTimeLabel } from "../time/local-time";
import type { Translate } from "../evolution/types";
import type { EnvironmentSwitch } from "./types";

/** Requirement 4.3: "Switched to your Study environment". */
export function switchTitle(sw: EnvironmentSwitch, t: Translate): string {
  return t("environment.switched.title", { name: t(`environment.name.${sw.to}`) });
}

/** Requirement 4.4: one catalog key per (cause, new Environment) pair. */
export function switchReasonKey(sw: Pick<EnvironmentSwitch, "cause" | "to">): string {
  return `environment.reason.${sw.cause}.${sw.to}`;
}

/** Reasons that promise apps first; each has a `-plain` twin for an Environment with no Featured_Apps. */
const APP_REASON_KEYS = new Set(["environment.reason.clock-night.night", "environment.reason.clock-morning.morning"]);

/** Requirement 4.4: times are quoted in the device zone, 24-hour, no leading zero. */
export function switchReason(
  sw: EnvironmentSwitch,
  t: Translate,
  timeZone: string,
  /** False when the new Environment has no Featured_Apps: the reason then never mentions apps. */
  hasFeatured = true,
): string {
  const values: Record<string, string | number> = {
    time: localTimeLabel(new Date(sw.values.at), timeZone),
    name: t(`environment.name.${sw.to}`),
  };
  if (sw.values.until !== undefined) {
    values.until = localTimeLabel(new Date(sw.values.until), timeZone);
  }
  const pinned = sw.values.pinned ?? sw.values.unpinned;
  if (pinned !== undefined) {
    values.pinned = t(`environment.name.${pinned}`);
  }
  const key = switchReasonKey(sw);
  const plainKey = `${key}-plain`;
  return t(hasFeatured || !APP_REASON_KEYS.has(key) ? key : plainKey, values);
}

/** Trimmed, non-empty, no line break, ends with ".", "!" or "?", and no sentence end before the last character. */
export function isOneSentence(text: string): boolean {
  if (text.length === 0 || text !== text.trim()) return false;
  if (/[\r\n]/.test(text)) return false;
  if (!/[.!?]$/.test(text)) return false;
  const body = text.slice(0, -1);
  // A sentence end is ".", "!" or "?" followed by whitespace or the end; "7.5" or "a.b" stay inside one sentence.
  return !/[.!?](\s|$)/.test(body);
}

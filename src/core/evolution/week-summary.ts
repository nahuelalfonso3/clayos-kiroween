import { z } from "zod";
import { addLocalDays, localDateKey, mondayOf } from "../time/local-time";
import type { Specimen, TaskRecord, Translate } from "./types";

/** Only numbers and dates. Nothing a user typed can reach this object. */
export interface WeekSummary {
  weekStart: string;
  weekEnd: string;
  appsCreated: number;
  tasksFinished: number;
  medianMinutesPerApp: number;
  selections: number;
  unbornSpecies: number;
  timeRecoveredMinutes: number;
  timeRecoveredIsEstimate: true;
}

export interface WeekSummaryInput {
  /** A species is born when its first genome was born (`genome.born`); `enteredAt` is the fallback. */
  specimens: readonly (Pick<Specimen, "species" | "enteredAt"> & { genome?: { born?: string } })[];
  tasks: readonly Pick<TaskRecord, "species" | "startedAt" | "durationMs" | "outcome">[];
  selections: readonly { at: string }[];
  unborn: readonly { savedAt: string }[];
  weeklyTimeRecoveredMs: number;
  now: Date;
  timeZone: string;
}

const MS_PER_MINUTE = 60_000;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The Week_Summary of the Share_Week that contains `now` in `timeZone`. */
export function weekSummary(input: WeekSummaryInput): WeekSummary {
  const { timeZone } = input;
  const weekStart = mondayOf(localDateKey(input.now, timeZone));
  const weekEnd = addLocalDays(weekStart, 6);
  // Date keys are zero-padded, so string comparison orders them by date.
  const inWeek = (iso: string): boolean => {
    const time = new Date(iso);
    if (Number.isNaN(time.getTime())) return false;
    const key = localDateKey(time, timeZone);
    return key >= weekStart && key <= weekEnd;
  };

  const earliest = new Map<string, number>();
  for (const s of input.specimens) {
    const ms = new Date(s.genome?.born ?? s.enteredAt).getTime();
    if (Number.isNaN(ms)) continue;
    const prev = earliest.get(s.species);
    if (prev === undefined || ms < prev) earliest.set(s.species, ms);
  }
  let appsCreated = 0;
  for (const ms of earliest.values()) if (inWeek(new Date(ms).toISOString())) appsCreated += 1;

  let tasksFinished = 0;
  const perSpecies = new Map<string, number>();
  for (const t of input.tasks) {
    if (!inWeek(t.startedAt)) continue;
    if (t.outcome === "finished") tasksFinished += 1;
    perSpecies.set(t.species, (perSpecies.get(t.species) ?? 0) + t.durationMs);
  }
  const minutes = [...perSpecies.values()].map((ms) => ms / MS_PER_MINUTE);
  const medianMinutesPerApp = Math.round(median(minutes) * 10) / 10;

  return {
    weekStart,
    weekEnd,
    appsCreated,
    tasksFinished,
    medianMinutesPerApp,
    selections: input.selections.filter((s) => inWeek(s.at)).length,
    unbornSpecies: input.unborn.filter((u) => inWeek(u.savedAt)).length,
    timeRecoveredMinutes: Math.floor(Math.max(0, input.weeklyTimeRecoveredMs) / MS_PER_MINUTE),
    timeRecoveredIsEstimate: true,
  };
}

const DateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Count = z.number().int().nonnegative();

/** The Share_JSON: format 1 and the nine fields, nothing else. */
export const ShareJsonSchema = z
  .object({
    format: z.literal(1),
    weekStart: DateKey,
    weekEnd: DateKey,
    appsCreated: Count,
    tasksFinished: Count,
    medianMinutesPerApp: z.number().nonnegative(),
    selections: Count,
    unbornSpecies: Count,
    timeRecoveredMinutes: Count,
    timeRecoveredIsEstimate: z.literal(true),
  })
  .strict();

export function shareJson(summary: WeekSummary): string {
  return JSON.stringify(
    ShareJsonSchema.parse({
      format: 1,
      weekStart: summary.weekStart,
      weekEnd: summary.weekEnd,
      appsCreated: summary.appsCreated,
      tasksFinished: summary.tasksFinished,
      medianMinutesPerApp: summary.medianMinutesPerApp,
      selections: summary.selections,
      unbornSpecies: summary.unbornSpecies,
      timeRecoveredMinutes: summary.timeRecoveredMinutes,
      timeRecoveredIsEstimate: summary.timeRecoveredIsEstimate,
    }),
    null,
    2,
  );
}

function utcOfKey(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function shareText(summary: WeekSummary, t: Translate, locale: string): string {
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const num = new Intl.NumberFormat(locale);
  return t("share.text", {
    start: date.format(utcOfKey(summary.weekStart)),
    end: date.format(utcOfKey(summary.weekEnd)),
    apps: num.format(summary.appsCreated),
    tasks: num.format(summary.tasksFinished),
    median: num.format(summary.medianMinutesPerApp),
    selections: num.format(summary.selections),
    unborn: num.format(summary.unbornSpecies),
    minutes: num.format(summary.timeRecoveredMinutes),
  });
}

import { checkAa } from "./contrast";
import { VISUAL_GENE_BOUNDS } from "./gene-bounds";
import type { GeneChange } from "./gene-changes";
import { isLockedGene } from "./genes";
import type { LookSignal } from "./look-signal";
import type { VisualGenome } from "./schema";
import { VISUAL_EVOLUTION_CONFIG, type VisualEvolutionConfig } from "./visual-evolution-config";

export type LookPattern = "night-dimming" | "text-enlarging";

export interface LookProposal {
  pattern: LookPattern;
  changes: GeneChange[];
  /** "Dimmed night" or "Larger text". */
  name: string;
  counts: { nights?: number; signals?: number };
  /** Ids of the signals that made the pattern. */
  signalIds: string[];
}

const DAY_MS = 86_400_000;

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
}

function localParts(instant: Date, timeZone: string): LocalParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
  });
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type === "year" || part.type === "month" || part.type === "day" || part.type === "hour") {
      parts[part.type] = Number.parseInt(part.value, 10);
    }
  }
  return {
    year: parts.year ?? 0,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    // Some engines write midnight as 24 even with h23.
    hour: (parts.hour ?? 0) % 24,
  };
}

/** The local date of the night `at` belongs to, or null when it is outside the window. */
function nightKey(instant: Date, timeZone: string, startHour: number, endHour: number): string | null {
  const { year, month, day, hour } = localParts(instant, timeZone);
  if (hour >= startHour) return `${year}-${month}-${day}`;
  if (hour < endHour) {
    const previous = new Date(Date.UTC(year, month - 1, day - 1));
    return `${previous.getUTCFullYear()}-${previous.getUTCMonth() + 1}-${previous.getUTCDate()}`;
  }
  return null;
}

function scaleColor(color: string, factor: number): string {
  const channel = (start: number) =>
    Math.round(Number.parseInt(color.slice(start, start + 2), 16) * factor)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

function nightChanges(current: VisualGenome, factors: readonly number[]): GeneChange[] {
  const ordered = [...factors].sort((a, b) => a - b);
  let result: GeneChange[] = [];
  for (const factor of ordered) {
    result = [
      { path: "colors.ground", value: scaleColor(current.colors.ground, factor) },
      { path: "colors.surface", value: scaleColor(current.colors.surface, factor) },
    ];
    const candidate: VisualGenome = {
      ...current,
      colors: {
        ...current.colors,
        ground: result[0]?.value as string,
        surface: result[1]?.value as string,
      },
    };
    if (checkAa(candidate).pass) return result;
  }
  // None passed: the weakest factor is the last one tried.
  return result;
}

/**
 * Decides whether the user's look changes ask for a Look_Proposal
 * (Requirements 12.2 to 12.8). Pure: time comes only from `now`, local time
 * only from `timeZone`, and every call returns a fresh object.
 */
export function detectLook(input: {
  signals: readonly LookSignal[];
  current: VisualGenome;
  past: readonly { pattern: LookPattern; at: string }[];
  now: Date;
  timeZone: string;
  config?: VisualEvolutionConfig;
}): LookProposal | null {
  const { signals, current, past, now, timeZone } = input;
  const config = input.config ?? VISUAL_EVOLUTION_CONFIG;
  const nowMs = now.getTime();

  const quiet = (pattern: LookPattern): boolean =>
    past.some((entry) => {
      if (entry.pattern !== pattern) return false;
      const at = new Date(entry.at).getTime();
      return at > nowMs - config.quietDays * DAY_MS;
    });

  const inWindow = (signal: LookSignal, days: number): Date | null => {
    const at = new Date(signal.at);
    const ms = at.getTime();
    return ms > nowMs - days * DAY_MS && ms <= nowMs ? at : null;
  };

  // night-dimming
  const nightLocked =
    isLockedGene("colors.ground", current.locked) || isLockedGene("colors.surface", current.locked);
  if (!nightLocked && !quiet("night-dimming")) {
    const nights = new Set<string>();
    const nightSignalIds: string[] = [];
    for (const signal of signals) {
      if (!(signal.groundLuminanceDelta < 0)) continue;
      const at = inWindow(signal, config.nightDimming.withinDays);
      if (at === null) continue;
      const key = nightKey(at, timeZone, config.nightWindow.startHour, config.nightWindow.endHour);
      if (key !== null) {
        nights.add(key);
        nightSignalIds.push(signal.id);
      }
    }
    if (nights.size >= config.nightDimming.distinctNights) {
      return {
        pattern: "night-dimming",
        changes: nightChanges(current, config.nightDimming.dimFactors),
        name: "Dimmed night",
        counts: { nights: nights.size },
        signalIds: nightSignalIds,
      };
    }
  }

  // text-enlarging
  if (!isLockedGene("type.scale", current.locked) && !quiet("text-enlarging")) {
    let count = 0;
    const enlargingIds: string[] = [];
    for (const signal of signals) {
      if (signal.scaleDelta > 0 && inWindow(signal, config.textEnlarging.withinDays) !== null) {
        count += 1;
        enlargingIds.push(signal.id);
      }
    }
    if (count >= config.textEnlarging.signals) {
      const raised = Math.min(current.type.scale + config.textEnlarging.step, VISUAL_GENE_BOUNDS.scale.max);
      return {
        pattern: "text-enlarging",
        changes: [{ path: "type.scale", value: raised }],
        name: "Larger text",
        counts: { signals: count },
        signalIds: enlargingIds,
      };
    }
  }

  return null;
}

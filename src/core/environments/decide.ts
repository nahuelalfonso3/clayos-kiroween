import { localMinutes } from "../time/local-time";
import { ENVIRONMENT_CONFIG } from "./config";
import type { EnvironmentDecision, EnvironmentInput, Hold } from "./types";

/** True when `minutes` lies in the local-hours window `[startHour, endHour)`, wrapping past midnight. */
function inWindow(minutes: number, window: { readonly startHour: number; readonly endHour: number }): boolean {
  const start = window.startHour * 60;
  const end = window.endHour * 60;
  return start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

/** Requirements 3.4 to 3.7 only: no Pin, no Hold. */
export function ruleDecision(input: EnvironmentInput): EnvironmentDecision {
  const config = input.config ?? ENVIRONMENT_CONFIG;
  const atMs = input.at.getTime();
  const at = input.at.toISOString();

  // The latest-ending Study_Block that holds the instant (start <= at < end).
  let until: number | null = null;
  for (const block of input.blocks) {
    const start = Date.parse(block.start);
    const end = Date.parse(block.end);
    if (start <= atMs && atMs < end && (until === null || end > until)) until = end;
  }
  if (until !== null) {
    return {
      environment: "study",
      cause: "calendar",
      values: { at, until: new Date(until).toISOString() },
    };
  }

  const minutes = localMinutes(input.at, input.timeZone);
  if (inWindow(minutes, config.nightWindow)) {
    return { environment: "night", cause: "clock-night", values: { at } };
  }
  if (inWindow(minutes, config.morningWindow)) {
    return { environment: "morning", cause: "clock-morning", values: { at } };
  }
  return {
    environment: "everyday",
    cause: input.previous === "study" ? "block-ended" : "clock-day",
    values: { at },
  };
}

/**
 * The full priority: Pin, then Hold, then the rules (Requirements 3.2 to 3.8).
 * Returns the Hold still in force, or null once it is released.
 */
export function decideEnvironment(input: EnvironmentInput): {
  decision: EnvironmentDecision;
  hold: Hold | null;
} {
  if (input.pin !== null) {
    return {
      decision: {
        environment: input.pin,
        cause: "pin",
        values: { at: input.at.toISOString(), pinned: input.pin },
      },
      hold: input.hold ? { ...input.hold } : null,
    };
  }

  const rule = ruleDecision(input);
  const hold = input.hold;
  if (hold !== null && rule.environment === hold.undone) {
    return {
      decision: { environment: hold.kept, cause: rule.cause, values: { ...rule.values } },
      hold: { ...hold },
    };
  }
  return { decision: rule, hold: null };
}

import type { ScriptItem } from "../evolution/loop";
import type { EvolutionInput } from "../evolution/types";
import type { AppGenome } from "../genome/schema";
import type { Random } from "../time/random";
import type { SimulationConfig } from "./config";
import { taskShape } from "./user";

/**
 * The Simulated_User's week as one ordered script (Requirements 8.2, 8.3, 8.6, 8.9).
 *
 * Pure: time comes only from `config.start`, randomness only from the passed `Random`
 * (five draws per Task, through `taskShape`).
 */

/** A hand edit of one Gene at night. The look driver, not the evolution loop, handles it. */
export interface EditGeneItem {
  kind: "editGene";
  at: Date;
  change: "dim";
}

/** The evolution loop's `ScriptItem` plus the Look_Changes the look driver consumes. */
export type SimulationScriptItem = ScriptItem | EditGeneItem;

const MINUTE_MS = 60_000;
const DAY_MINUTES = 1440;
/** Pause between closing and reopening an app that the user regrets, inside the 2-minute Reopen interval. */
const REOPEN_AFTER_MS = 30_000;
const REOPEN_OPEN_MS = 5_000;
/** The Task a genome-less caller gets: one short Task with one step. */
const FALLBACK_SHAPE = { durationMs: 2500, steps: 1 };

/** The instant (epoch ms) of a local minute of a simulated day. */
export function localMinuteInstant(config: SimulationConfig, day: number, minute: number): number {
  return Date.parse(config.start) + (day * DAY_MINUTES + minute) * MINUTE_MS;
}

/** The sessions the Simulated_User still has: inside the week and not after a dropped species' last day. */
export function plannedSessions(config: SimulationConfig): SimulationConfig["user"]["sessions"][number][] {
  const dropAfter: Readonly<Record<string, number>> = config.user.dropAfterDay;
  return [...config.user.sessions]
    .filter((s) => s.day < config.days && (dropAfter[s.species] === undefined || s.day <= dropAfter[s.species]!))
    .sort((a, b) => a.day - b.day || a.atLocalMinute - b.atLocalMinute);
}

export type SessionInput = Extract<EvolutionInput, { kind: "kit" | "window" }>;

export interface SessionShape {
  durationMs: number;
  steps: number;
  regret: { undo: boolean; search: boolean; reopen: boolean };
}

/**
 * The inputs of one session that starts at `t0` (epoch ms), in time order: open, Task, close, and a reopen
 * when the user regrets it. Pure. The run driver calls it at dispatch time with the genome actually in use.
 */
export function sessionItems(species: string, genomeId: string, t0: number, shape: SessionShape): SessionInput[] {
  const { durationMs, steps, regret } = shape;
  const out: SessionInput[] = [];
  const when = (at: number): Date => new Date(at);
  const kit = (type: "taskStarted" | "step" | "taskFinished" | "abandoned" | "undo" | "search", at: number): void => {
    out.push({ kind: "kit", type, genomeId, at: when(at) });
  };
  const win = (action: "opened" | "closed", at: number): void => {
    out.push({ kind: "window", action, genomeId, species, at: when(at) });
  };
  win("opened", t0);
  kit("taskStarted", t0);
  for (let i = 1; i <= steps; i++) kit("step", t0 + Math.floor((durationMs * i) / (steps + 1)));
  if (regret.search) kit("search", t0 + Math.floor(durationMs / 2));
  const end = t0 + durationMs;
  // A Task whose user both searched and undid never got what they came for.
  kit(regret.undo && regret.search ? "abandoned" : "taskFinished", end);
  if (regret.undo) kit("undo", end + 500);
  const closedAt = end + 1000;
  win("closed", closedAt);
  if (regret.reopen) {
    const reopenedAt = closedAt + REOPEN_AFTER_MS;
    win("opened", reopenedAt);
    win("closed", reopenedAt + REOPEN_OPEN_MS);
  }
  return out;
}

/**
 * `genomes` are the genomes the Simulated_User starts with (one per species). Without a genome
 * for a species the Task gets a fixed shape and the id `<species>-v1`.
 * The `genomeId` of each item names the species' first version; a driver that runs a Trial
 * addresses the version in use.
 */
export function buildScript(
  config: SimulationConfig,
  random: Random,
  genomes: readonly AppGenome[] = [],
): SimulationScriptItem[] {
  const start = Date.parse(config.start);
  const minuteAt = (day: number, minute: number): number => localMinuteInstant(config, day, minute);
  const items: { at: number; item: SimulationScriptItem }[] = [];
  const push = (at: number, item: SimulationScriptItem): void => {
    items.push({ at, item });
  };

  // A tick on every simulated minute, first so it precedes anything else at the same instant.
  const totalMinutes = config.days * DAY_MINUTES;
  for (let m = 0; m <= totalMinutes; m++) {
    const at = start + m * MINUTE_MS;
    push(at, { kind: "tick", at: new Date(at) });
  }

  const sessions = plannedSessions(config);

  for (const session of sessions) {
    const { species } = session;
    const genome = genomes.find((g) => g.species === species);
    const genomeId = genome?.id ?? `${species}-v1`;
    const shape = genome ? taskShape(genome, random) : null;
    const durationMs = shape?.durationMs ?? FALLBACK_SHAPE.durationMs;
    const steps = shape?.steps ?? FALLBACK_SHAPE.steps;
    const regret = shape?.regret ?? { undo: false, search: false, reopen: false };

    const t0 = minuteAt(session.day, session.atLocalMinute);
    for (const item of sessionItems(species, genomeId, t0, { durationMs, steps, regret })) push(item.at.getTime(), item);
  }

  for (const edit of config.user.nightDimEdits) {
    if (edit.day >= config.days) continue;
    const at = minuteAt(edit.day, edit.atLocalMinute);
    push(at, { kind: "editGene", at: new Date(at), change: "dim" });
  }

  // Stable sort: equal instants keep insertion order (ticks, then sessions in order, then edits).
  return items.sort((a, b) => a.at - b.at).map((entry) => entry.item);
}

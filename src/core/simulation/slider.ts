import { ENVIRONMENT_IDS, type EnvironmentId } from "../environments/types";
import { lineageGraph, type LineageGraph } from "../evolution/lineage";
import type { SpecimenStatus } from "../evolution/types";
import type { AppGenome } from "../genome/schema";
import { DEFAULT_VISUAL_ID } from "../visual/visual-records";
import type { SimulatedWeek, WeekEvent } from "./types";

/** An extinction counts as "just crossed" when it happened within this long before the instant. */
export const JUST_CROSSED_MS = 2 * 60 * 60 * 1000;

export interface SliderView {
  /** Week_Events up to the instant, newest first. */
  events: WeekEvent[];
  /** The shown Family: the Specimens that had entered by the instant. */
  tree: LineageGraph;
  /** Status each node held at the instant. */
  statuses: Record<string, SpecimenStatus>;
  /** Node ids whose extinction event the instant just crossed. */
  extinctAt: string[];
  /** Visual_Generation current at the instant. */
  generationId: string;
  /** Environment current at the instant. */
  environment: EnvironmentId;
}

interface SpecimenView {
  id: string;
  genome: AppGenome;
  enteredAt: string;
  diedAt?: string;
  finalStatus: SpecimenStatus;
}

const isEnvironment = (value: unknown): value is EnvironmentId =>
  typeof value === "string" && (ENVIRONMENT_IDS as readonly string[]).includes(value);

function specimensOf(week: SimulatedWeek, species: string): SpecimenView[] {
  const out: SpecimenView[] = [];
  for (const raw of week.records.specimens) {
    const r = raw as Record<string, unknown>;
    if (r.kind !== "specimen" || r.species !== species) continue;
    const view: SpecimenView = {
      id: r.id as string,
      genome: r.genome as AppGenome,
      enteredAt: r.enteredAt as string,
      finalStatus: r.status as SpecimenStatus,
    };
    if (typeof r.diedAt === "string") view.diedAt = r.diedAt;
    out.push(view);
  }
  return out;
}

function statusAt(s: SpecimenView, past: readonly WeekEvent[], instantIso: string): SpecimenStatus {
  const ended = past.find(
    (e) => (e.kind === "selection" && e.ids[1] === s.id) || (e.kind === "extinction" && e.ids[0] === s.id),
  );
  if (ended) return ended.kind === "extinction" ? "extinct" : "fossil";
  // No event names it: trust the record's own death instant.
  if (s.diedAt !== undefined && s.diedAt <= instantIso && (s.finalStatus === "fossil" || s.finalStatus === "extinct")) {
    return s.finalStatus;
  }
  const resolves = (trial: WeekEvent): boolean =>
    past.some(
      (e) =>
        e.kind === "selection" &&
        e.at >= trial.at &&
        e.ids.length === 2 &&
        trial.ids.includes(e.ids[0] as string) &&
        trial.ids.includes(e.ids[1] as string),
    );
  const onTrial = past.some((e) => e.kind === "mutation" && e.ids.includes(s.id) && !resolves(e));
  return onTrial ? "on trial" : "alive";
}

/**
 * What the Time_Slider shows at `instant` (Requirements 13.5 to 13.9). Pure: reads only its
 * arguments and returns fresh objects, so the week is never changed.
 */
export function sliderView(week: SimulatedWeek, instant: Date, species: string): SliderView {
  const t = instant.getTime();
  const iso = instant.toISOString();
  const past = week.events.filter((e) => new Date(e.at).getTime() <= t);

  const entered = specimensOf(week, species)
    .filter((s) => new Date(s.enteredAt).getTime() <= t)
    .sort((a, b) => (a.enteredAt < b.enteredAt ? -1 : a.enteredAt > b.enteredAt ? 1 : 0));
  const ids = new Set(entered.map((s) => s.id));

  const statuses: Record<string, SpecimenStatus> = {};
  for (const s of entered) statuses[s.id] = statusAt(s, past, iso);

  const extinctAt = past
    .filter((e) => e.kind === "extinction" && t - new Date(e.at).getTime() <= JUST_CROSSED_MS)
    .map((e) => e.ids[0] as string)
    .filter((id) => ids.has(id));

  const lastVisual = [...past].reverse().find((e) => e.kind === "visual");
  const generationId = lastVisual?.ids[0] ?? DEFAULT_VISUAL_ID;

  const lastSwitch = [...past].reverse().find((e) => e.kind === "environment" && isEnvironment(e.ids[1]));
  const firstSwitch = week.events.find((e) => e.kind === "environment" && isEnvironment(e.ids[0]));
  const environment = (lastSwitch?.ids[1] ?? firstSwitch?.ids[0] ?? "everyday") as EnvironmentId;

  return {
    events: [...past].reverse().map((e) => ({ ...e, ids: [...e.ids], values: { ...e.values } })),
    tree: lineageGraph(entered),
    statuses,
    extinctAt: [...new Set(extinctAt)],
    generationId,
    environment,
  };
}

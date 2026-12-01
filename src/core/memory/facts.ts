import { ENVIRONMENT_CONFIG } from "../environments/config";
import { appHabits } from "../environments/featured";
import {
  EnvironmentUseRecordSchema,
  loadEnvironmentState,
} from "../environments/records";
import type { EnvironmentId } from "../environments/types";
import { summarize } from "../evolution/fitness";
import { TaskRecordSchema } from "../evolution/records";
import type { TaskRecord } from "../evolution/types";
import { addLocalDays, localDateKey } from "../time/local-time";
import { loadLineage } from "../visual/visual-records";
import type { VisualGeneration } from "../visual/lineage";
import { LookSignalSchema } from "../visual/look-signal";
import type {
  DerivedItem,
  LearnedFact,
  MemoryOptions,
  ProfileRecords,
  RecordRef,
} from "./types";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const newest = (instants: readonly string[]): string => instants.reduce((m, i) => (i > m ? i : m), "");

/**
 * The generation `rootId` and every non-shipped generation whose first-parent chain reaches it,
 * in lineage order. Only generations that exist are returned.
 */
export function generationChain(
  generations: readonly VisualGeneration[],
  rootId: string,
): VisualGeneration[] {
  const byId = new Map(generations.map((g) => [g.genome.id, g]));
  const reaches = (start: VisualGeneration): boolean => {
    const seen = new Set<string>();
    let id: string | undefined = start.genome.id;
    while (id !== undefined && !seen.has(id)) {
      if (id === rootId) return true;
      seen.add(id);
      id = byId.get(id)?.genome.parents[0];
    }
    return false;
  };
  return generations.filter((g) => !g.shipped && reaches(g));
}

const generationItems = (chain: readonly VisualGeneration[]): DerivedItem[] =>
  chain.map((g) => ({
    kind: "generation",
    ref: { collection: "visuals", id: `gen:${g.genome.id}` },
    name: g.genome.name ?? g.genome.id,
  }));

/** Every Learned_Fact, computed from the stored records. Reads no clock and no randomness. */
export function listFacts(records: ProfileRecords, opts: MemoryOptions): LearnedFact[] {
  const config = opts.config ?? ENVIRONMENT_CONFIG;
  const facts: LearnedFact[] = [];
  const state = loadEnvironmentState(records.environment, opts.now);
  const lineage = loadLineage(opts.shipped, records.visuals);
  const nameOf = (id: string): string | null =>
    lineage.generations.find((g) => g.genome.id === id)?.genome.name ?? null;

  // App habits and rules.
  const uses: {
    id: string;
    species: string;
    environment: EnvironmentId;
    day: string;
    count: number;
    lastAt: string;
  }[] = [];
  for (const raw of records["environment-use"]) {
    const parsed = EnvironmentUseRecordSchema.safeParse(raw);
    if (parsed.success) uses.push(parsed.data);
  }
  const today = localDateKey(opts.now, opts.timeZone);
  const first = addLocalDays(today, -(config.appHabit.withinDays - 1));
  const windowCount = (species: string, environment: EnvironmentId): number =>
    uses
      .filter((u) => u.species === species && u.environment === environment && u.day >= first && u.day <= today)
      .reduce((sum, u) => sum + u.count, 0);

  const habits = appHabits(uses, opts.now, opts.timeZone, config);
  const habitFacts: LearnedFact[] = [];
  for (const [species, envs] of habits) {
    for (const environment of envs) {
      if (environment === "everyday") continue;
      const own = uses.filter((u) => u.species === species && u.environment === environment);
      habitFacts.push({
        id: `app-habit:${species}:${environment}`,
        kind: "app-habit",
        source: "learned",
        date: newest(own.map((u) => u.lastAt)),
        subject: {
          kind: "app-habit",
          species,
          environment,
          rule: false,
          tasks: windowCount(species, environment),
        },
        evidence: own.map((u): RecordRef => ({ collection: "environment-use", id: u.id })),
        derived: [{ kind: "featured-place", species, environment }],
      });
    }
  }
  habitFacts.sort((a, b) => cmp(a.id, b.id));

  const ruleFacts: LearnedFact[] = Object.keys(state.appRules)
    .sort(cmp)
    .map((species) => {
      const rule = state.appRules[species]!;
      return {
        id: `app-rule:${species}`,
        kind: "app-habit",
        source: "set-by-you",
        date: rule.setAt,
        subject: {
          kind: "app-habit",
          species,
          environment: rule.environment,
          rule: true,
          tasks: rule.environment === "none" ? 0 : windowCount(species, rule.environment),
        },
        evidence: [{ collection: "environment", id: "environment-state", part: `appRules.${species}` }],
        derived:
          rule.environment === "none"
            ? []
            : [{ kind: "featured-place", species, environment: rule.environment }],
      } satisfies LearnedFact;
    });
  facts.push(...ruleFacts, ...habitFacts);

  // Look habits.
  const slots = [
    ["home", state.homeLook, "homeLook"],
    ["study", state.lookHabits.study ?? null, "lookHabits.study"],
    ["night", state.lookHabits.night ?? null, "lookHabits.night"],
  ] as const;
  for (const [slot, choice, part] of slots) {
    if (choice === null) continue;
    facts.push({
      id: `look-habit:${slot}`,
      kind: "look-habit",
      source: choice.by === "edit" ? "set-by-you" : "learned",
      date: choice.setAt,
      subject: {
        kind: "look-habit",
        slot,
        generationId: choice.generationId,
        generationName: nameOf(choice.generationId),
      },
      evidence: [{ collection: "environment", id: "environment-state", part }],
      derived: [{ kind: "future-wears", slot }],
    });
  }

  // Look proposals (read first: signals point at them).
  const proposals = records.visuals
    .filter((r) => r["kind"] === "proposal" && typeof r["at"] === "string")
    .sort((a, b) => cmp(String(a["at"]), String(b["at"])) || cmp(a.id, b.id));
  const proposalsOf = (signalId: string) =>
    proposals.filter((p) => Array.isArray(p["signalIds"]) && (p["signalIds"] as unknown[]).includes(signalId));
  const chainOf = (p: Record<string, unknown>): VisualGeneration[] =>
    typeof p["generationId"] === "string"
      ? generationChain(lineage.generations, p["generationId"])
      : [];

  // Look signals.
  const signals = records["look-signals"]
    .map((raw) => LookSignalSchema.safeParse(raw))
    .flatMap((r) => (r.success ? [r.data] : []))
    .sort((a, b) => cmp(a.at, b.at) || cmp(a.id, b.id));
  for (const signal of signals) {
    const derived: DerivedItem[] = [];
    for (const p of proposalsOf(signal.id)) {
      derived.push({ kind: "look-proposal", ref: { collection: "visuals", id: p.id } });
      derived.push(...generationItems(chainOf(p)));
    }
    facts.push({
      id: `look-signal:${signal.id}`,
      kind: "look-signal",
      source: "you-changed-look",
      date: signal.at,
      subject: {
        kind: "look-signal",
        at: signal.at,
        dimmed: signal.groundLuminanceDelta < 0,
        enlarged: signal.scaleDelta > 0,
      },
      evidence: [{ collection: "look-signals", id: signal.id }],
      derived,
    });
  }

  // Look proposals.
  for (const p of proposals) {
    const generationId = typeof p["generationId"] === "string" ? p["generationId"] : null;
    facts.push({
      id: `look-proposal:${p.id}`,
      kind: "look-proposal",
      source: "i-changed-look",
      date: String(p["at"]),
      subject: {
        kind: "look-proposal",
        pattern: p["pattern"] as "night-dimming" | "text-enlarging",
        signals: Array.isArray(p["signalIds"]) ? p["signalIds"].length : 0,
        generationId,
        generationName: generationId === null ? null : nameOf(generationId),
      },
      evidence: [{ collection: "visuals", id: p.id }],
      derived: generationItems(chainOf(p)),
    });
  }

  // Fitness patterns.
  const tasks: TaskRecord[] = [];
  for (const raw of records.tasks) {
    const parsed = TaskRecordSchema.safeParse(raw);
    if (parsed.success) tasks.push(parsed.data);
  }
  const species = [...new Set(tasks.map((t) => t.species))].sort(cmp);
  for (const s of species) {
    const own = tasks.filter((t) => t.species === s);
    const derived: DerivedItem[] = [];
    for (const sel of records.selections) {
      if (sel["species"] !== s || sel["forgotten"] === true || !isObject(sel["incumbentSummary"])) continue;
      derived.push({ kind: "selection-numbers", ref: { collection: "selections", id: sel.id, part: "numbers" } });
    }
    for (const sp of records.specimens) {
      if (sp["kind"] !== "specimen" || sp["species"] !== s) continue;
      const cause = sp["cause"];
      if (isObject(cause) && cause["kind"] === "lost") {
        derived.push({ kind: "cause-numbers", ref: { collection: "specimens", id: sp.id, part: "cause" } });
      }
    }
    for (const sp of records.specimens) {
      const trial = sp["trial"];
      if (sp["kind"] !== "specimen" || sp["species"] !== s || !isObject(trial) || typeof trial["id"] !== "string") continue;
      const trialId = trial["id"];
      if (derived.some((d) => d.kind === "trial-counts" && d.trialId === trialId)) continue;
      derived.push({
        kind: "trial-counts",
        trialId,
        refs: own.filter((t) => t.trialId === trialId).map((t) => ({ collection: "tasks", id: t.id })),
      });
    }
    facts.push({
      id: `fitness-pattern:${s}`,
      kind: "fitness-pattern",
      source: "from-use-of-app",
      date: newest(own.map((t) => t.startedAt)),
      subject: { kind: "fitness-pattern", species: s, summary: summarize(own) },
      evidence: own.map((t) => ({ collection: "tasks", id: t.id })),
      derived,
    });
  }

  return facts;
}

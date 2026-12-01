import type { FitnessConfig } from "./fitness-config";
import { fitnessScore, summarize } from "./fitness";
import type {
  EngineContext,
  EvolutionState,
  FitnessMode,
  FitnessSummary,
  Selection,
  SelectionMetric,
  Specimen,
  TaskRecord,
  Trial,
  UndoToken,
} from "./types";

type ScoreConfig = Pick<FitnessConfig, "stepWeight" | "abandonPenalty" | "regretPenalty">;

/**
 * Candidate only when both versions have a score and the Candidate's is strictly
 * lower; ties and missing scores keep the Incumbent (Requirements 11.2, 11.3, 11.5).
 */
export function decide(
  incumbent: FitnessSummary,
  candidate: FitnessSummary,
  config: ScoreConfig,
  mode: FitnessMode = "focused",
): "incumbent" | "candidate" {
  const a = fitnessScore(incumbent, config, mode);
  const b = fitnessScore(candidate, config, mode);
  return a !== null && b !== null && b < a ? "candidate" : "incumbent";
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;
const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const percent = (rate: number): number => Math.round(rate * 100);

interface MetricReading {
  metric: "steps" | "time" | "abandoned" | "regret";
  /** Value in the units shown in the sentence. */
  value: (s: FitnessSummary) => number;
  /** Raw value used to compare. */
  raw: (s: FitnessSummary) => number;
}

/** In tie-break order. Steps and time show their value; the two rates show percentages. */
const METRICS: readonly MetricReading[] = [
  { metric: "steps", value: (s) => round1(s.medianSteps), raw: (s) => s.medianSteps },
  { metric: "time", value: (s) => round1(s.medianSeconds), raw: (s) => s.medianSeconds },
  { metric: "abandoned", value: (s) => percent(s.abandonRate), raw: (s) => s.abandonRate },
  {
    metric: "regret",
    value: (s) => percent(s.undoRate + s.reopenRate + s.searchRate),
    raw: (s) => s.undoRate + s.reopenRate + s.searchRate,
  },
];

export interface SurvivalReason {
  metric: SelectionMetric;
  survivor: number;
  other: number;
}

/**
 * The Survival_Sentence's structured reason: the metric with the largest relative
 * difference `(loser − survivor) / loser` in the survivor's favor (ties in the order
 * steps, time, abandoned, regret; time is skipped in `free` mode), else `fallback`.
 * For the fallback metrics `survivor` and `other` are the two Task counts.
 */
export function survivalReason(
  survivor: FitnessSummary,
  loser: FitnessSummary,
  mode: FitnessMode,
  fallback: "kept" | "untested" | "too-few",
): SurvivalReason {
  if (fallback === "kept") {
    const pick = (skipTime: boolean): { m: MetricReading; rel: number } | null => {
      let best: { m: MetricReading; rel: number } | null = null;
      for (const m of METRICS) {
        if ((mode === "free" || skipTime) && m.metric === "time") continue;
        const l = m.raw(loser);
        const s = m.raw(survivor);
        if (l <= 0 || s >= l) continue;
        const rel = (l - s) / l;
        if (best === null || rel > best.rel) best = { m, rel };
      }
      return best;
    };
    const best = pick(false);
    if (best !== null && best.m.metric === "time") {
      const a = round1(survivor.medianSeconds);
      const b = round1(loser.medianSeconds);
      if (a !== b) return { metric: "time", survivor: a, other: b };
      // Equal at one decimal: show one more, and if still equal explain the win by another factor.
      const a2 = round2(survivor.medianSeconds);
      const b2 = round2(loser.medianSeconds);
      if (a2 !== b2) return { metric: "time", survivor: a2, other: b2 };
      const other = pick(true);
      if (other !== null) {
        const similar = { steps: "similar-steps", abandoned: "similar-abandoned", regret: "similar-regret" } as const;
        const metric = similar[other.m.metric as keyof typeof similar];
        if (metric) return { metric, survivor: other.m.value(survivor), other: other.m.value(loser) };
      }
      return { metric: "time", survivor: round3(survivor.medianSeconds), other: round3(loser.medianSeconds) };
    }
    if (best !== null) {
      return { metric: best.m.metric, survivor: best.m.value(survivor), other: best.m.value(loser) };
    }
  }
  return { metric: fallback, survivor: survivor.taskCount, other: loser.taskCount };
}

/** The Survival_Sentence, worded through `t` (`evolution.survived.<metric>`). */
export function survivalSentence(reason: SurvivalReason, t: EngineContext["t"]): string {
  const diff = Math.round((reason.other - reason.survivor) * 10) / 10;
  return t(`evolution.survived.${reason.metric}`, { survivor: reason.survivor, other: reason.other, diff });
}

/** The mode's mutation threshold, as used when a Trial ends or a Selection is undone. */
export function baseThreshold(ctx: Pick<EngineContext, "runMode" | "config">, pilotMode: boolean): number {
  const key = ctx.runMode === "compressed" ? "compressed" : pilotMode ? "pilot" : "real-use";
  return ctx.config.mutationThreshold[key];
}

export interface SelectOptions {
  state: EvolutionState;
  at: Date;
  /** True when the Trial ended by its day limit rather than by Task counts. */
  dayLimit?: boolean;
}

/**
 * Runs the Selection of `trial`: summarizes each version over the Trial's tagged
 * records, decides, sets the survivor `alive` and the loser `fossil` with a
 * Cause_Of_Death, and appends the Selection record.
 */
export function select(
  trial: Trial,
  records: readonly TaskRecord[],
  ctx: EngineContext,
  opts: SelectOptions,
): { state: EvolutionState; selection: Selection; token: UndoToken } {
  const { state, at } = opts;
  const incumbent = state.specimens.find((s) => s.id === trial.incumbentId);
  const candidate = state.specimens.find((s) => s.id === trial.candidateId);
  if (incumbent === undefined || candidate === undefined) {
    throw new Error(`Trial ${trial.id} names a version that is not in the Population`);
  }
  const tagged = records.filter((r) => r.trialId === trial.id);
  const incSummary = summarize(tagged.filter((r) => r.genomeId === incumbent.id));
  const candSummary = summarize(tagged.filter((r) => r.genomeId === candidate.id));
  const mode = ctx.modeOf?.(incumbent.species) ?? ctx.fitnessMode;

  const window = ctx.config.trialWindow[trial.mode];
  const minOnDayLimit = "minTasksOnDayLimit" in window ? window.minTasksOnDayLimit : 0;
  const untested = incSummary.taskCount === 0 || candSummary.taskCount === 0;
  const tooFew =
    opts.dayLimit === true && (incSummary.taskCount < minOnDayLimit || candSummary.taskCount < minOnDayLimit);

  let winner: "incumbent" | "candidate";
  let fallback: "kept" | "untested" | "too-few" = "kept";
  if (untested) {
    winner = "incumbent";
    fallback = "untested";
  } else if (tooFew) {
    winner = "incumbent";
    fallback = "too-few";
  } else {
    winner = decide(incSummary, candSummary, ctx.config, mode);
  }

  const survivor = winner === "candidate" ? candidate : incumbent;
  const loser = winner === "candidate" ? incumbent : candidate;
  const survSummary = winner === "candidate" ? candSummary : incSummary;
  const loseSummary = winner === "candidate" ? incSummary : candSummary;
  const reason = survivalReason(survSummary, loseSummary, mode, fallback);
  const sentence = survivalSentence(reason, ctx.t);
  const lostSentence = ctx.t("evolution.cause.lost", { other: survivor.version, sentence });

  const atIso = at.toISOString();
  const used = new Set(state.selections.map((s) => s.id));
  let id = `sel-${ctx.random.nextU32().toString(36)}`;
  while (used.has(id)) id = `sel-${ctx.random.nextU32().toString(36)}`;

  const selection: Selection = {
    id,
    species: incumbent.species,
    mode: trial.mode,
    at: atIso,
    incumbentId: incumbent.id,
    candidateId: candidate.id,
    survivorId: survivor.id,
    fossilId: loser.id,
    incumbentSummary: incSummary,
    candidateSummary: candSummary,
    fitnessMode: mode,
    reason,
    sentence,
  };

  const token: UndoToken = {
    specimens: [incumbent, candidate].map((s) => ({
      id: s.id,
      status: s.status,
      ...(s.cause !== undefined ? { cause: s.cause } : {}),
      ...(s.diedAt !== undefined ? { diedAt: s.diedAt } : {}),
      ...(s.trial !== undefined ? { trial: s.trial } : {}),
      incumbentSince: s.incumbentSince,
      askFrom: s.askFrom,
      askAfter: s.askAfter,
    })),
    endedTrial: trial,
  };

  const threshold = baseThreshold(ctx, state.pilotMode);
  const specimens = state.specimens.map((s): Specimen => {
    if (s.id === survivor.id) {
      const { trial: _t, diedAt: _d, cause: _c, ...rest } = s;
      return {
        ...rest,
        status: "alive",
        incumbentSince: s.id === candidate.id ? atIso : s.incumbentSince,
        askFrom: atIso,
        askAfter: threshold,
      };
    }
    if (s.id === loser.id) {
      const { trial: _t, ...rest } = s;
      return { ...rest, status: "fossil", cause: { kind: "lost", sentence: lostSentence }, diedAt: atIso };

    }
    return s;
  });

  return {
    state: { ...state, specimens, selections: [...state.selections, selection] },
    selection,
    token,
  };
}

/**
 * Swaps the two versions' statuses and causes back and removes the Selection record.
 * A no-op unless the Selection is the species' latest, no Trial runs for the species,
 * the survivor is still `alive` and the loser is still a `fossil` with a `lost` cause.
 * The version that becomes alive again loses its `diedAt`, and its `askFrom` becomes
 * `at` with `askAfter` at the mode's threshold.
 */
export function undoSelection(
  state: EvolutionState,
  selectionId: string,
  at: Date,
  ctx: Pick<EngineContext, "runMode" | "config">,
): EvolutionState {
  const selection = state.selections.find((s) => s.id === selectionId);
  if (selection === undefined) return state;
  const speciesSelections = state.selections.filter((s) => s.species === selection.species);
  if (speciesSelections[speciesSelections.length - 1]?.id !== selection.id) return state;
  const members = state.specimens.filter((s) => s.species === selection.species);
  if (members.some((s) => s.status === "on trial" || s.trial !== undefined)) return state;
  const survivor = state.specimens.find((s) => s.id === selection.survivorId);
  const loser = state.specimens.find((s) => s.id === selection.fossilId);
  if (survivor === undefined || loser === undefined) return state;
  if (survivor.status !== "alive") return state;
  if (loser.status !== "fossil" || loser.cause?.kind !== "lost") return state;

  const atIso = at.toISOString();
  const threshold = baseThreshold(ctx, state.pilotMode);
  const specimens = state.specimens.map((s): Specimen => {
    if (s.id === loser.id) {
      const { cause: _c, diedAt: _d, ...rest } = s;
      return { ...rest, status: "alive", incumbentSince: s.incumbentSince ?? atIso, askFrom: atIso, askAfter: threshold };
    }
    if (s.id === survivor.id) {
      const { cause: _c, ...rest } = s;
      return { ...rest, status: "fossil", cause: loser.cause!, diedAt: atIso };
    }
    return s;
  });
  return { ...state, specimens, selections: state.selections.filter((s) => s.id !== selection.id) };
}

import { createEvolutionLoop } from "../evolution/loop";
import { FITNESS_CONFIG } from "../evolution/fitness-config";
import { latinName } from "../evolution/latin-name";
import { createEvolutionState } from "../evolution/engine";
import { turnOf } from "../evolution/trials";
import type { EvolutionEffect, EvolutionInput, EvolutionState } from "../evolution/types";
import type { EnvironmentUse } from "../environments/featured";
import { lookFor } from "../environments/looks";
import { stepEnvironment } from "../environments/switch";
import type { EnvironmentState } from "../environments/types";
import type { Clock } from "../time/clock";
import { localDateKey } from "../time/local-time";
import { createRandom } from "../time/random";
import { acceptVisual } from "../visual/acceptance";
import { applyGeneChanges } from "../visual/gene-changes";
import { GENE_PATHS, geneValue } from "../visual/genes";
import { detectLook } from "../visual/look-detector";
import { lookReducer, type VisualLineage } from "../visual/lineage";
import { lookSignalFor, type LookSignal } from "../visual/look-signal";
import { stampVisual } from "../visual/stamping";
import type { VisualGenome } from "../visual/schema";
import { loadLineage } from "../visual/visual-records";
import { SIMULATION_CONFIG } from "./config";
import { localMinuteInstant, plannedSessions, sessionItems, type SessionInput } from "./script";
import type { Outcome, SimulationDeps, SimulationResult } from "./types";
import { taskShape } from "./user";

/**
 * Runs the Simulated_User's week through the real engines (Requirements 8.1 to 8.6, 8.9, 9.4).
 *
 * One seeded `Random`, one run clock, the Spec 4 loop in Compressed_Mode, and beside it a look and
 * environment driver. Nothing here reads the wall clock or `Math.random`.
 */

const MINUTE_MS = 60_000;
const DAY_MINUTES = 1440;
/** How much a hand edit darkens ground and surface, mildest last; the first that passes Visual_Acceptance wins. */
const DIM_FACTORS = [0.92, 0.95, 0.98] as const;

type Step =
  | SessionInput
  | { kind: "tick"; at: Date }
  | { kind: "session"; at: Date; species: string }
  | { kind: "editGene"; at: Date };

function scaleColor(color: string, factor: number): string {
  const channel = (start: number): string =>
    Math.round(Number.parseInt(color.slice(start, start + 2), 16) * factor)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** Ticks, then sessions, then edits at one instant, as the script orders them. */
const RANK: Record<Step["kind"], number> = { tick: 0, session: 1, editGene: 2, kit: 3, window: 3 };

function initialEnvironment(start: string): EnvironmentState {
  return { current: "everyday", since: start, pin: null, hold: null, homeLook: null, lookHabits: {}, appRules: {} };
}

export async function runSimulation(deps: SimulationDeps): Promise<SimulationResult> {
  const config = deps.config ?? SIMULATION_CONFIG;
  const { timeZone, start } = config;
  const startMs = Date.parse(start);
  const endMs = startMs + config.days * DAY_MINUTES * MINUTE_MS;
  const random = createRandom(deps.seed);

  // The run clock answers with the instant of the step being applied, so every stamp the engines
  // and the mutation source make lies on the simulated timeline.
  let cursor = startMs;
  const clock: Clock = { now: () => new Date(cursor) };

  const source = typeof deps.source === "function" ? deps.source(clock) : deps.source;
  const loop = createEvolutionLoop(
    {
      clock,
      random,
      config: FITNESS_CONFIG,
      runMode: "compressed",
      fitnessMode: "focused",
      schema: deps.schema,
      t: deps.t,
    },
    source,
    createEvolutionState(),
  );

  const outcomes: Outcome[] = [];
  const collect = (effects: readonly EvolutionEffect[], state: EvolutionState): void => {
    for (const effect of effects) {
      if (effect.kind === "trialStarted") {
        outcomes.push({
          at: effect.trial.startedAt,
          kind: "mutation",
          ids: [effect.trial.incumbentId, effect.trial.candidateId],
          key: "evolution.dividing.title",
          values: { from: effect.fromVersion, to: effect.toVersion, hypothesis: effect.trial.hypothesis },
        });
      } else if (effect.kind === "selected") {
        const survivor = state.specimens.find((s) => s.id === effect.selection.survivorId);
        outcomes.push({
          at: effect.selection.at,
          kind: "selection",
          ids: [effect.selection.survivorId, effect.selection.fossilId],
          key: "evolution.selection.title",
          values: { version: survivor?.version ?? 0 },
        });
      } else if (effect.kind === "extinct") {
        const gone = state.specimens.find((s) => s.id === effect.formerIncumbentId);
        outcomes.push({
          at: gone?.diedAt ?? new Date(cursor).toISOString(),
          kind: "extinction",
          ids: [effect.formerIncumbentId],
          key: "evolution.extinct.title",
          values: { app: gone?.nickname ?? effect.species, version: gone?.version ?? 0, days: effect.days },
        });
      }
    }
  };
  loop.subscribe((step) => collect(step.effects, step.state));

  const dispatch = async (input: EvolutionInput): Promise<void> => {
    loop.dispatch(input);
    await loop.settled();
  };

  for (const genome of deps.demoGenomes) {
    await dispatch({
      kind: "addNewborn",
      genome,
      nickname: latinName(genome.species, 1),
      at: new Date(startMs),
    });
  }

  // ---- look driver -------------------------------------------------------------------------
  let visual: VisualLineage = (({ unreadable: _u, ...rest }) => rest)(loadLineage(deps.shipped, []));
  const lookSignals: LookSignal[] = [];
  let changeCount = 0;
  const currentLook = (): VisualGenome => {
    const found = visual.generations.find((g) => g.genome.id === visual.currentId);
    return (found ?? (visual.generations[0] as (typeof visual.generations)[number])).genome;
  };
  const takenIds = (): ReadonlySet<string> => new Set(visual.generations.map((g) => g.genome.id));

  const runDetector = (at: Date): void => {
    const current = currentLook();
    const proposal = detectLook({ signals: lookSignals, current, past: visual.proposals, now: at, timeZone });
    if (!proposal) return;
    const atIso = at.toISOString();
    const accepted = acceptVisual(current, applyGeneChanges(current, proposal.changes));
    if (accepted.kind === "rejected") {
      visual = lookReducer(visual, { type: "proposed", pattern: proposal.pattern, at: atIso, signalIds: proposal.signalIds }).lineage;
      return;
    }
    const night = proposal.pattern === "night-dimming";
    const reason = night
      ? deps.t("visual.evolved.night.reason", { nights: proposal.counts.nights ?? 0 })
      : deps.t("visual.evolved.text.reason", { count: proposal.counts.signals ?? 0 });
    const genome = stampVisual(current, accepted.genome, { name: proposal.name, reason, takenIds: takenIds() });
    visual = lookReducer(visual, {
      type: "proposed",
      pattern: proposal.pattern,
      at: atIso,
      signalIds: proposal.signalIds,
      generationId: genome.id,
    }).lineage;
    changeCount += 1;
    const born = lookReducer(visual, { type: "born", changeId: `look-${changeCount}`, genome, origin: "evolved", at: atIso });
    visual = born.lineage;
    outcomes.push({
      at: atIso,
      kind: "visual",
      ids: [genome.id],
      key: night ? "visual.evolved.night.title" : "visual.evolved.text.title",
      values: { name: genome.name ?? genome.id, gen: genome.gen },
    });
  };

  const handEditDim = (at: Date): void => {
    const current = currentLook();
    for (const factor of DIM_FACTORS) {
      const result = acceptVisual(
        current,
        applyGeneChanges(current, [
          { path: "colors.ground", value: scaleColor(current.colors.ground, factor) },
          { path: "colors.surface", value: scaleColor(current.colors.surface, factor) },
        ]),
      );
      if (result.kind === "rejected") continue;
      const atIso = at.toISOString();
      const genome = stampVisual(current, result.genome, {
        reason: deps.t("visual.edited.reason", { gene: "ground" }),
        takenIds: takenIds(),
      });
      const signal = lookSignalFor(current, genome, `signal-${lookSignals.length + 1}`, at);
      changeCount += 1;
      visual = lookReducer(visual, {
        type: "born",
        changeId: `look-${changeCount}`,
        genome,
        origin: "edited",
        at: atIso,
        signalId: signal.id,
      }).lineage;
      lookSignals.push(signal);
      outcomes.push({
        at: atIso,
        kind: "visual",
        ids: [genome.id],
        key: "visual.edited.title",
        values: { name: genome.name ?? genome.id, gen: genome.gen },
      });
      runDetector(at);
      return;
    }
  };

  // ---- environment driver ------------------------------------------------------------------
  let environment = initialEnvironment(start);
  let switchCount = 0;
  const usage = new Map<string, EnvironmentUse>();

  const wear = (targetId: string, at: Date): void => {
    const target = visual.generations.find((g) => g.genome.id === targetId);
    if (!target) return;
    const current = currentLook();
    const changes = GENE_PATHS.filter((path) => geneValue(target.genome, path) !== geneValue(current, path)).map(
      (path) => ({ path, value: geneValue(target.genome, path) }),
    );
    if (acceptVisual(current, applyGeneChanges(current, changes)).kind === "rejected") return;
    changeCount += 1;
    visual = lookReducer(visual, { type: "wear", changeId: `look-${changeCount}`, id: targetId, at: at.toISOString() }).lineage;
  };

  const stepEnv = (at: Date): void => {
    switchCount += 1;
    const result = stepEnvironment(environment, { at, timeZone, blocks: [], switchId: `switch-${switchCount}` });
    environment = result.state;
    const sw = result.switch;
    if (!sw) return;
    wear(lookFor(environment, sw.to), at);
    outcomes.push({
      at: at.toISOString(),
      kind: "environment",
      ids: [sw.from, sw.to],
      key: "environment.switched.title",
      values: { name: deps.t(`environment.name.${sw.to}`), cause: sw.cause, from: sw.from, to: sw.to },
    });
  };

  const countUse = (species: string, at: Date): void => {
    const day = localDateKey(at, timeZone);
    const key = `${environment.current}|${day}|${species}`;
    const existing = usage.get(key);
    usage.set(key, {
      species,
      environment: environment.current,
      day,
      count: (existing?.count ?? 0) + 1,
      lastAt: at.toISOString(),
    });
  };

  // ---- timeline ----------------------------------------------------------------------------
  const base: Step[] = [];
  for (let m = 0; m <= config.days * DAY_MINUTES; m++) base.push({ kind: "tick", at: new Date(startMs + m * MINUTE_MS) });
  for (const session of plannedSessions(config)) {
    base.push({
      kind: "session",
      species: session.species,
      at: new Date(localMinuteInstant(config, session.day, session.atLocalMinute)),
    });
  }
  for (const edit of config.user.nightDimEdits) {
    if (edit.day < config.days) {
      base.push({ kind: "editGene", at: new Date(localMinuteInstant(config, edit.day, edit.atLocalMinute)) });
    }
  }
  // Stable: equal instants keep the order ticks, sessions, edits.
  const queue = base
    .map((step, index) => ({ step, index }))
    .sort((a, b) => a.step.at.getTime() - b.step.at.getTime() || RANK[a.step.kind] - RANK[b.step.kind] || a.index - b.index)
    .map((entry) => entry.step);
  // Inputs a session expands to at dispatch time; always later than the session that made them.
  let spawned: SessionInput[] = [];
  let next = 0;

  while (next < queue.length || spawned.length > 0) {
    const fromQueue = queue[next];
    const fromSpawned = spawned[0];
    let step: Step;
    if (fromQueue && (!fromSpawned || fromQueue.at.getTime() <= fromSpawned.at.getTime())) {
      step = fromQueue;
      next += 1;
    } else {
      step = spawned.shift() as SessionInput;
    }
    cursor = step.at.getTime();

    switch (step.kind) {
      case "tick":
        await dispatch(step);
        stepEnv(step.at);
        break;
      case "editGene":
        handEditDim(step.at);
        break;
      case "session": {
        // The version in use is whose Turn it is; its blocks decide how the Task goes (Requirement 8.6).
        const genomeId = turnOf(loop.getState(), step.species);
        const specimen = loop.getState().specimens.find((s) => s.id === genomeId);
        if (!genomeId || !specimen) break;
        countUse(step.species, step.at);
        const shape = taskShape(specimen.genome, random);
        const items = sessionItems(step.species, genomeId, step.at.getTime(), shape);
        spawned = [...spawned, ...items].sort((a, b) => a.at.getTime() - b.at.getTime());
        break;
      }
      default:
        await dispatch(step);
    }
  }

  // Requirement 8.9: the week ends with no running Trial, so loading it never leaves one running.
  // A Trial the last Tasks did not resolve is stopped at the end instant ("Stop the mutation").
  cursor = endMs;
  for (const specimen of loop.getState().specimens) {
    if (specimen.trial) await dispatch({ kind: "stopTrial", species: specimen.species, at: new Date(endMs) });
  }

  return {
    evolution: loop.getState(),
    visual,
    environment,
    uses: [...usage.values()],
    lookSignals,
    outcomes,
    config,
    seed: deps.seed,
    start,
    end: new Date(endMs).toISOString(),
  };
}

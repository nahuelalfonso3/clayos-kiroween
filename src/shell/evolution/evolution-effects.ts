import type {
  DiscardReason,
  EvolutionEffect,
  EvolutionInput,
  EvolutionState,
  NoProposalWhy,
  Selection,
  Specimen,
} from "../../core/evolution/types";
import type { LoopStep } from "../../core/evolution/loop";
import type { Translator } from "../../i18n/translate";
import { appTitle } from "../desktop/app-identity";
import type { WindowAction } from "../desktop/window-manager";
import type { ShellNotification } from "../notifications/notifications";

/** What the Early_Result_Card needs; the Desktop renders it with `EarlyResultCard`. */
export interface EarlyResultView {
  selection: Selection;
  versions: { incumbent: number; candidate: number };
  onUndo: () => void;
}

/**
 * Everything the effects can touch on the Desktop. The Desktop (task 12.6) provides it;
 * tests provide fakes. Nothing here reads the DOM or the engine directly.
 */
export interface EvolutionEffectsHost {
  t: Translator;
  now: () => Date;
  dispatchWindow: (action: WindowAction) => void;
  dispatchEvolution: (input: EvolutionInput) => void;
  notify: (notification: ShellNotification) => void;
  /** Plays Mitosis over the Incumbent's window; resolves when done (a fade under Reduced_Motion). */
  playMitosis: (incumbentId: string) => Promise<void>;
  /**
   * Plays the extinction motion on the window with this id toward the Fossil_Record_Tile.
   * Resolves at once when the window is not on screen.
   */
  playExtinction: (windowId: string) => Promise<void>;
  /** The Hypothesis of the running Live_Trial's banner, or null to hide it. */
  showBanner: (hypothesis: string | null) => void;
  /** The Early_Result_Card, or null to hide it. */
  showEarlyResult: (view: EarlyResultView | null) => void;
}

export type EvolutionEffectsHandler = (effects: readonly EvolutionEffect[], step: LoopStep) => Promise<void>;

const BACKGROUND_ERROR_KEYS: Record<NoProposalWhy, string> = {
  none: "evolution.no-mutation",
  failed: "evolution.error.failed-call",
  error: "evolution.error.failed-call",
  cache_only: "evolution.error.cache-only",
  daily_cap_reached: "evolution.error.daily-cap-reached",
  rate_limited: "evolution.error.rate-limited",
};

const NO_PROPOSAL: ReadonlySet<string> = new Set(Object.keys(BACKGROUND_ERROR_KEYS));

/** The catalog prefix (`.title` and `.reason` follow) for a discarded or unanswered mutation. */
export function outcomeKey(reason: DiscardReason | NoProposalWhy): string {
  return NO_PROPOSAL.has(reason) ? BACKGROUND_ERROR_KEYS[reason as NoProposalWhy] : "evolution.no-mutation";
}

function specimenById(state: EvolutionState, id: string): Specimen | undefined {
  return state.specimens.find((s) => s.id === id);
}

/** Maps engine effects to Desktop actions, notifications and motion (Requirements 10.10, 11.8, 12.5 to 12.9, 13.2 to 13.6, 14.4, 14.5, 15.5). */
export function createEvolutionEffects(host: EvolutionEffectsHost): EvolutionEffectsHandler {
  const { t } = host;

  const openApp = (id: string): void => host.dispatchWindow({ type: "open", id, kind: "app" });

  const closeWithExtinction = async (id: string): Promise<void> => {
    try {
      await host.playExtinction(id);
    } catch {
      // A failed animation must never keep a window on screen.
    }
    host.dispatchWindow({ type: "close", id });
  };

  async function onTrialStarted(effect: Extract<EvolutionEffect, { kind: "trialStarted" }>, state: EvolutionState) {
    const { trial } = effect;
    const candidate = specimenById(state, trial.candidateId);
    if (trial.mode !== "live") {
      host.notify({
        id: `evolution-dividing-${trial.id}`,
        title: t("evolution.dividing.title", { from: effect.fromVersion, to: effect.toVersion }),
        reason: t("evolution.dividing.reason", { hypothesis: trial.hypothesis }),
        undo: () =>
          host.dispatchEvolution({
            kind: "stopTrial",
            species: candidate?.species ?? "",
            at: host.now(),
          }),
      });
      return;
    }
    host.showBanner(trial.hypothesis);
    try {
      await host.playMitosis(trial.incumbentId);
    } catch {
      // Motion is decoration; the Trial goes on without it.
    }
    openApp(trial.incumbentId);
    openApp(trial.candidateId);
    host.dispatchWindow({ type: "sideBySide", a: trial.incumbentId, b: trial.candidateId });
  }

  async function onSelected(effect: Extract<EvolutionEffect, { kind: "selected" }>, state: EvolutionState) {
    const { selection } = effect;
    const survivor = specimenById(state, selection.survivorId);
    const undoSelection = (): void =>
      host.dispatchEvolution({ kind: "undoSelection", selectionId: selection.id, at: host.now() });

    if (selection.mode !== "live") {
      host.notify({
        id: `evolution-selected-${selection.id}`,
        title: t("evolution.selection.title", { version: survivor?.version ?? 0 }),
        reason: selection.sentence,
        undo: undoSelection,
      });
      return;
    }

    host.showBanner(null);
    host.showEarlyResult({
      selection,
      versions: {
        incumbent: specimenById(state, selection.incumbentId)?.version ?? 0,
        candidate: specimenById(state, selection.candidateId)?.version ?? 0,
      },
      onUndo: () => {
        undoSelection();
        host.showEarlyResult(null);
        openApp(selection.fossilId);
      },
    });
    await closeWithExtinction(selection.fossilId);
  }

  async function onExtinct(effect: Extract<EvolutionEffect, { kind: "extinct" }>, state: EvolutionState) {
    const former = specimenById(state, effect.formerIncumbentId);
    const ids = state.specimens.filter((s) => s.species === effect.species).map((s) => s.id);
    host.notify({
      id: `evolution-extinct-${effect.formerIncumbentId}`,
      title: t("evolution.extinct.title", { app: appTitle(effect.species), version: former?.version ?? 0 }),
      reason: t("evolution.extinct.reason", { days: effect.days }),
      undo: () => host.dispatchEvolution({ kind: "revive", genomeId: effect.formerIncumbentId, at: host.now() }),
    });
    await Promise.all(ids.map(closeWithExtinction));
  }

  function handle(effect: EvolutionEffect, state: EvolutionState): Promise<void> | void {
    switch (effect.kind) {
      case "trialStarted":
        return onTrialStarted(effect, state);
      case "turnChanged":
        host.dispatchWindow({ type: "focus", id: effect.genomeId });
        return;
      case "selected":
        return onSelected(effect, state);
      case "extinct":
        return onExtinct(effect, state);
      case "revived": {
        const version = specimenById(state, effect.genomeId)?.version ?? 0;
        host.notify({
          id: `evolution-revived-${effect.genomeId}`,
          title: t("evolution.revived.title", { version }),
          reason: t("evolution.revived.reason"),
          undo: () => host.dispatchEvolution({ kind: "restore", token: effect.token }),
        });
        return;
      }
      case "mutationDiscarded": {
        const key = outcomeKey(effect.reason);
        host.notify({
          id: `evolution-discarded-${effect.species}-${host.now().getTime()}`,
          title: t(`${key}.title`),
          reason: t(`${key}.reason`),
        });
        return;
      }
      case "trialStopped":
        host.showBanner(null);
        return;
      default:
        // askMutation is the loop's business, not the Desktop's.
        return;
    }
  }

  return async (effects, step) => {
    const pending: Promise<void>[] = [];
    for (const effect of effects) {
      const result = handle(effect, step.state);
      if (result) pending.push(result);
    }
    await Promise.all(pending);
  };
}

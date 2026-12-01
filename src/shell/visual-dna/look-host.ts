import type { Clock } from "../../core/time/clock";
import type { Random } from "../../core/time/random";
import type { DataStore, StoreRecord } from "../../core/store";
import {
  VisualRecordSchema,
  acceptVisual,
  applyGeneChanges,
  detectLook,
  geneValue,
  GENE_PATHS,
  diffVisualRecords,
  isLockedGene,
  loadLineage,
  lockGene,
  lookReducer,
  lookSignalFor,
  stampVisual,
  toVisualRecords,
  unlockGene,
  type Acceptance,
  type GeneChange,
  type GenePath,
  type LookAction,
  type LookSignal,
  type RejectionReason,
  type VisualGenome,
  type VisualLineage,
} from "../../core/visual";
import type { Translator } from "../../i18n/translate";
import type { ErrorCode } from "../../pages/api/_birth/birth-answer";
import type { VisualClient } from "../../ai/visual-client";
import type { FitnessRecorder } from "../evolution/fitness-recorder";
import type { ShellNotification } from "../notifications/notifications";
import { applyTheme } from "../theme/theme-applier";
import type { RejectionLike } from "./rejection-text";

const VISUALS = "visuals";

export type WearOutcome =
  | { kind: "worn"; changeId: string }
  | { kind: "already" }
  | { kind: "kept"; reason: RejectionReason }
  | { kind: "gone" };
export interface LookChangeInfo {
  changeId: string;
  currentId: string;
  user: boolean;
  at: string;
}
export interface LookHost {
  getState(): VisualLineage;
  subscribe(listener: (lineage: VisualLineage) => void): () => void;
  editGene(change: GeneChange, label: string): Acceptance;
  setGeneLock(path: GenePath, locked: boolean): void;
  ask(request: string): Promise<AskOutcome>;
  restore(id: string): void;
  undo(changeId: string): void;
  /** Switches to an existing generation without a Look_Signal, Notification or detector run. */
  wear(targetId: string): WearOutcome;
  isLatest(changeId: string): boolean;
  onLookChange(listener: (change: LookChangeInfo) => void): () => void;
  onLookUndo(listener: (changeId: string) => void): () => void;
  reload(
    records: readonly unknown[],
    signals: readonly LookSignal[],
  ): { currentRemoved: boolean; removedName: string | null };
  /** Resolves when the queued writes have finished or failed. */
  settled(): Promise<void>;
}

export type AskOutcome =
  | { kind: "born"; genome: VisualGenome }
  | { kind: "rejected"; reason: RejectionLike }
  | { kind: "error"; code: ErrorCode | "failed" };

export interface LookHostDeps {
  store: DataStore;
  profileId: string;
  clock: Clock;
  random: Random;
  t: Translator;
  root: HTMLElement;
  reducedMotion: () => boolean;
  timeZone: string;
  shipped: readonly VisualGenome[];
  client: VisualClient;
  recorder: Pick<FitnessRecorder, "recordLookSignal" | "forgetLookSignal">;
  initial: { records: unknown[]; signals: LookSignal[] };
  notify: (n: ShellNotification) => void;
}

export function createLookHost(deps: LookHostDeps): LookHost {
  const { t } = deps;
  const { unreadable: _unreadable, ...loaded } = loadLineage(deps.shipped, deps.initial.records);
  let lineage: VisualLineage = loaded;
  let signals: LookSignal[] = [...deps.initial.signals];
  const listeners = new Set<(l: VisualLineage) => void>();
  const changeListeners = new Set<(c: LookChangeInfo) => void>();
  const undoListeners = new Set<(changeId: string) => void>();

  // Records known to be in the store. A failed write leaves them behind, so the next diff retries.
  const persisted = new Map<string, StoreRecord>();
  function resetPersisted(records: readonly unknown[]): void {
    persisted.clear();
    for (const raw of records) {
      const parsed = VisualRecordSchema.safeParse(raw);
      if (parsed.success) persisted.set(parsed.data.id, raw as StoreRecord);
    }
  }
  resetPersisted(deps.initial.records);
  let writes: Promise<void> = Promise.resolve();

  function save(): void {
    writes = writes.then(async () => {
      const target = toVisualRecords(lineage, deps.shipped);
      const { puts, removes } = diffVisualRecords([...persisted.values()], target);
      for (const record of puts) {
        try {
          await deps.store.put(deps.profileId, VISUALS, record);
          persisted.set(record.id, record);
        } catch {
          /* kept in memory; the next diff retries it */
        }
      }
      for (const id of removes) {
        try {
          await deps.store.remove(deps.profileId, VISUALS, id);
          persisted.delete(id);
        } catch {
          /* retried by the next diff */
        }
      }
    });
  }

  function currentGenome(l: VisualLineage = lineage): VisualGenome {
    const found = l.generations.find((g) => g.genome.id === l.currentId);
    return (found ?? (l.generations[0] as (typeof l.generations)[number])).genome;
  }

  function takenIds(): ReadonlySet<string> {
    return new Set(lineage.generations.map((g) => g.genome.id));
  }

  function freshId(prefix: string, taken: (id: string) => boolean): string {
    let id: string;
    do id = `${prefix}-${deps.random.nextU32().toString(36)}`;
    while (taken(id));
    return id;
  }

  const newChangeId = (): string => freshId("look", (id) => lineage.history.some((c) => c.id === id));

  function commit(
    prev: VisualLineage,
    next: VisualLineage,
    notification?: ShellNotification,
    change?: { changeId: string; user: boolean; at: string },
  ): void {
    lineage = next;
    if (prev.currentId !== next.currentId) {
      applyTheme(deps.root, currentGenome(next), { reducedMotion: deps.reducedMotion() });
    }
    save();
    for (const listener of [...listeners]) listener(lineage);
    if (notification) deps.notify(notification);
    if (change) {
      const info: LookChangeInfo = { ...change, currentId: lineage.currentId };
      for (const listener of [...changeListeners]) listener(info);
    }
  }

  function undoNotification(id: string, title: string, reason: string): ShellNotification {
    return { id: `look-note-${id}`, title, reason, undo: () => host.undo(id) };
  }

  function saveSignal(signal: LookSignal): string {
    signals = [...signals, signal];
    deps.recorder.recordLookSignal(signal);
    return signal.id;
  }

  function runDetector(): void {
    const current = currentGenome();
    const proposal = detectLook({
      signals,
      current,
      past: lineage.proposals,
      now: deps.clock.now(),
      timeZone: deps.timeZone,
    });
    if (!proposal) return;
    const at = deps.clock.now().toISOString();
    const prev = lineage;
    const accepted = acceptVisual(current, applyGeneChanges(current, proposal.changes));
    if (accepted.kind === "rejected") {
      const proposed: LookAction = {
        type: "proposed",
        pattern: proposal.pattern,
        at,
        signalIds: proposal.signalIds,
      };
      commit(prev, lookReducer(prev, proposed).lineage);
      return;
    }
    const night = proposal.pattern === "night-dimming";
    const reason = night
      ? t("visual.evolved.night.reason", { nights: proposal.counts.nights ?? 0 })
      : t("visual.evolved.text.reason", { count: proposal.counts.signals ?? 0 });
    const genome = stampVisual(current, accepted.genome, { name: proposal.name, reason, takenIds: takenIds() });
    const proposed: LookAction = {
      type: "proposed",
      pattern: proposal.pattern,
      at,
      signalIds: proposal.signalIds,
      generationId: genome.id,
    };
    const withProposal = lookReducer(prev, proposed).lineage;
    const changeId = newChangeId();
    const born = lookReducer(withProposal, { type: "born", changeId, genome, origin: "evolved", at });
    commit(
      prev,
      born.lineage,
      undoNotification(
        changeId,
        t(night ? "visual.evolved.night.title" : "visual.evolved.text.title"),
        reason,
      ),
      { changeId, user: false, at },
    );
  }

  const host: LookHost = {
    getState: () => lineage,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    editGene(change, label) {
      const current = currentGenome();
      const result = acceptVisual(current, applyGeneChanges(current, [change]));
      if (result.kind === "rejected") return result;
      const now = deps.clock.now();
      const genome = stampVisual(current, result.genome, {
        reason: t("visual.edited.reason", { gene: label }),
        takenIds: takenIds(),
      });
      const signal = lookSignalFor(current, genome, freshId("signal", (id) => signals.some((s) => s.id === id)), now);
      const changeId = newChangeId();
      const prev = lineage;
      const next = lookReducer(prev, {
        type: "born",
        changeId,
        genome,
        origin: "edited",
        at: now.toISOString(),
        signalId: signal.id,
      }).lineage;
      commit(prev, next, undoNotification(changeId, t("visual.edited.title"), genome.reason), {
        changeId,
        user: true,
        at: now.toISOString(),
      });
      saveSignal(signal);
      runDetector();
      return { kind: "accepted", genome };
    },

    setGeneLock(path, locked) {
      const current = currentGenome();
      if (isLockedGene(path, current.locked) === locked) return;
      const list = locked ? lockGene(current.locked, path) : unlockGene(current.locked, path);
      const prev = lineage;
      commit(prev, lookReducer(prev, { type: "setLocked", locked: list }).lineage);
    },

    async ask(request) {
      const answer = await deps.client.requestVisual({
        profileId: deps.profileId,
        current: currentGenome(),
        request,
      });
      if ("code" in answer) return { kind: "error", code: answer.code };
      if (answer.kind === "failed") return { kind: "error", code: "failed" };
      if (answer.kind === "rejected") return { kind: "rejected", reason: answer.reason };
      // The look may have changed, or a gene been locked, while the request was in flight.
      const current = currentGenome();
      const result = acceptVisual(current, applyGeneChanges(current, answer.changes));
      if (result.kind === "rejected") return { kind: "rejected", reason: result.reason };
      const genome = stampVisual(current, result.genome, {
        name: answer.name,
        reason: answer.reason,
        takenIds: takenIds(),
      });
      const changeId = newChangeId();
      const prev = lineage;
      const at = deps.clock.now().toISOString();
      const next = lookReducer(prev, { type: "born", changeId, genome, origin: "asked", at }).lineage;
      commit(prev, next, undoNotification(changeId, answer.name, answer.reason), { changeId, user: true, at });
      return { kind: "born", genome };
    },

    restore(id) {
      const target = lineage.generations.find((g) => g.genome.id === id);
      if (!target || id === lineage.currentId) return;
      const now = deps.clock.now();
      const signal = lookSignalFor(
        currentGenome(),
        target.genome,
        freshId("signal", (s) => signals.some((x) => x.id === s)),
        now,
      );
      const changeId = newChangeId();
      const prev = lineage;
      const step = lookReducer(prev, {
        type: "restore",
        changeId,
        id,
        at: now.toISOString(),
        signalId: signal.id,
      });
      if (step.outcome !== "applied") return;
      commit(
        prev,
        step.lineage,
        undoNotification(
          changeId,
          t("visual.restored.title", { name: target.genome.name ?? target.genome.id }),
          t("visual.restored.reason", { gen: target.genome.gen }),
        ),
        { changeId, user: true, at: now.toISOString() },
      );
      saveSignal(signal);
      runDetector();
    },

    undo(changeId) {
      const prev = lineage;
      const entry = prev.history.find((c) => c.id === changeId);
      const step = lookReducer(prev, { type: "undo", changeId });
      if (step.outcome === "not-latest") {
        deps.notify({
          id: `look-note-too-late-${changeId}`,
          title: t("visual.undo.too-late.title"),
          reason: t("visual.undo.too-late.reason"),
        });
        return;
      }
      if (step.outcome !== "applied") return;
      commit(prev, step.lineage);
      for (const listener of [...undoListeners]) listener(changeId);
      if (entry?.signalId !== undefined) {
        const signalId = entry.signalId;
        signals = signals.filter((s) => s.id !== signalId);
        deps.recorder.forgetLookSignal(signalId);
      }
    },

    wear(targetId) {
      const target = lineage.generations.find((g) => g.genome.id === targetId);
      if (!target) return { kind: "gone" };
      const current = currentGenome();
      const changes = GENE_PATHS.filter((path) => geneValue(target.genome, path) !== geneValue(current, path)).map(
        (path) => ({ path, value: geneValue(target.genome, path) }),
      );
      const result = acceptVisual(current, applyGeneChanges(current, changes));
      if (result.kind === "rejected") {
        return result.reason.kind === "no-change" ? { kind: "already" } : { kind: "kept", reason: result.reason };
      }
      const changeId = newChangeId();
      const prev = lineage;
      const at = deps.clock.now().toISOString();
      const step = lookReducer(prev, { type: "wear", changeId, id: targetId, at });
      if (step.outcome !== "applied") return { kind: "already" };
      commit(prev, step.lineage, undefined, { changeId, user: false, at });
      return { kind: "worn", changeId };
    },
    isLatest(changeId) {
      return lineage.history[lineage.history.length - 1]?.id === changeId;
    },
    onLookChange(listener) {
      changeListeners.add(listener);
      return () => {
        changeListeners.delete(listener);
      };
    },
    onLookUndo(listener) {
      undoListeners.add(listener);
      return () => {
        undoListeners.delete(listener);
      };
    },
    reload(records, nextSignals) {
      const previous = currentGenome();
      const { unreadable: _u, ...fresh } = loadLineage(deps.shipped, records);
      const currentRemoved = !fresh.generations.some((g) => g.genome.id === previous.id);
      lineage = { ...fresh, history: [] };
      signals = [...nextSignals];
      resetPersisted(records);
      if (lineage.currentId !== previous.id) {
        applyTheme(deps.root, currentGenome(), { reducedMotion: deps.reducedMotion() });
      }
      for (const listener of [...listeners]) listener(lineage);
      return { currentRemoved, removedName: currentRemoved ? (previous.name ?? previous.id) : null };
    },
    async settled() {
      let seen: Promise<void>;
      do {
        seen = writes;
        await seen;
      } while (seen !== writes);
    },
  };

  runDetector();
  return host;
}

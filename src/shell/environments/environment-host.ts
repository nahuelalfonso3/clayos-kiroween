import {
  featuredApps,
  isOneSentence,
  learnLook,
  loadEnvironmentState,
  loadStudyBlocks,
  lookFor,
  pinEnvironment,
  stepEnvironment,
  studyBlockRecords,
  switchReason,
  switchTitle,
  toEnvironmentRecord,
  undoSwitch,
  unpinEnvironment,
  type CalendarImport,
  type EnvironmentId,
  type EnvironmentState,
  type EnvironmentSwitch,
  type EnvironmentUse,
  type ImportReport,
  type LookChoice,
  type StepContext,
  type StudyBlock,
} from "../../core/environments";
import type { DataStore } from "../../core/store";
import type { Clock } from "../../core/time/clock";
import type { Random } from "../../core/time/random";
import type { Translator } from "../../i18n/translate";
import type { Scheduler } from "../birth/birth-handler";
import type { ShellNotification } from "../notifications/notifications";
import type { LookHost, WearOutcome } from "../visual-dna/look-host";
import { geneLabel } from "../visual-dna/rejection-text";

const ENVIRONMENT = "environment";
const STUDY_BLOCKS = "study-blocks";
const MAX_BLOCKS = 2000;

/** What the Top_Bar, the menu, the Dock and the First_Up_Row read. */
export interface EnvironmentView {
  state: EnvironmentState;
  blocks: readonly StudyBlock[];
  lastImport: CalendarImport | null;
  /** The Switch_Reason of the latest switch still in force; null when there is none. */
  reason: string | null;
  /** Species, Featured_Apps order. */
  featured: readonly string[];
}

export interface EnvironmentHost {
  getState(): EnvironmentView;
  subscribe(listener: (view: EnvironmentView) => void): () => void;
  /** Requirement 4.1 */
  run(): void;
  /** Requirement 5.4 */
  pin(env: EnvironmentId): void;
  /** Requirement 5.5 */
  unpin(): void;
  /** Requirements 4.5, 7.8, 7.9 */
  undo(switchId: string): void;
  /** Requirement 2.9: replaces every earlier block record and writes the import record. */
  setStudyBlocks(blocks: StudyBlock[], importedAt: string, report: ImportReport): Promise<void>;
  /** Requirement 2.13 */
  clearStudyBlocks(): Promise<void>;
  /** Recomputes the Featured_Apps after the uses or the installed apps changed. */
  refresh(): void;
  /** Requirement 11.2 */
  reload(records: { environment: readonly unknown[]; studyBlocks: readonly unknown[] }): void;
  stop(): void;
  settled(): Promise<void>;
}

export interface EnvironmentHostDeps {
  store: DataStore;
  profileId: string;
  clock: Clock;
  random: Random;
  timeZone: string;
  t: Translator;
  scheduler: Scheduler;
  lookHost: LookHost;
  initial: { environment: readonly unknown[]; studyBlocks: readonly unknown[] };
  notify: (n: ShellNotification) => void;
  dismiss: (id: string) => void;
  /** The Fitness_Recorder's Environment_Use. */
  uses?: () => readonly EnvironmentUse[];
  /** The Installed_Apps' species and the Environments their genomes list. */
  installed?: () => readonly { species: string; environments: readonly string[] }[];
}

interface LearnedSlot {
  slot: "home" | "study" | "night";
  previous: LookChoice | null;
}

const byStart = (a: StudyBlock, b: StudyBlock): number =>
  a.start < b.start ? -1 : a.start > b.start ? 1 : a.end < b.end ? -1 : a.end > b.end ? 1 : 0;

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

export function createEnvironmentHost(deps: EnvironmentHostDeps): EnvironmentHost {
  const { t, lookHost, timeZone } = deps;
  const hadRecord = deps.initial.environment.length > 0;
  let state = loadEnvironmentState(deps.initial.environment, deps.clock.now());
  let loaded = loadStudyBlocks(deps.initial.studyBlocks);
  let blocks: StudyBlock[] = loaded.blocks;
  let lastImport: CalendarImport | null = loaded.lastImport;
  let reason: string | null = null;
  let latest: EnvironmentSwitch | null = null;
  let latestNoteId: string | null = null;
  const wears = new Map<string, string>();
  const learned = new Map<string, LearnedSlot>();
  const listeners = new Set<(view: EnvironmentView) => void>();
  let writes: Promise<void> = Promise.resolve();
  let lastMinute = -1;
  let stopped = false;

  const enqueue = (job: () => Promise<void>): Promise<void> => {
    writes = writes.then(() => job().catch(() => undefined));
    return writes;
  };
  const saveState = (): void => {
    const record = toEnvironmentRecord(state);
    void enqueue(() => deps.store.put(deps.profileId, ENVIRONMENT, record));
  };

  const computeFeatured = (): string[] =>
    featuredApps({
      environment: state.current,
      uses: deps.uses?.() ?? [],
      rules: state.appRules,
      installed: deps.installed?.() ?? [],
      now: deps.clock.now(),
      timeZone,
    });

  let view: EnvironmentView;
  const rebuild = (): void => {
    view = { state, blocks, lastImport, reason, featured: computeFeatured() };
    for (const listener of [...listeners]) listener(view);
  };

  const context = (): StepContext => ({
    at: deps.clock.now(),
    timeZone,
    blocks,
    switchId: deps.random.nextU32().toString(16).padStart(8, "0"),
  });

  const keptExplanation = (outcome: WearOutcome): string | undefined => {
    if (outcome.kind === "gone") return t("environment.look.kept.gone");
    if (outcome.kind !== "kept") return undefined;
    if (outcome.reason.kind === "locked") {
      const labels = [...new Set(outcome.reason.paths.filter((p) => p !== "locked").map((p) => geneLabel(p, t)))];
      return t("environment.look.kept.locked", { genes: labels.join(", ") });
    }
    return t("environment.look.kept.other");
  };

  const applySwitch = (sw: EnvironmentSwitch): void => {
    saveState();
    const outcome = lookHost.wear(lookFor(state, sw.to));
    if (outcome.kind === "worn") wears.set(sw.id, outcome.changeId);
    if (latestNoteId !== null) deps.dismiss(latestNoteId);
    const text = switchReason(sw, t, timeZone, computeFeatured().length > 0);
    const explanation = keptExplanation(outcome);
    const id = `env-switch-${sw.id}`;
    latest = sw;
    latestNoteId = id;
    reason = isOneSentence(text) ? text : null;
    deps.notify({
      id,
      title: switchTitle(sw, t),
      reason: text,
      undo: () => host.undo(sw.id),
      ...(explanation !== undefined ? { explanation } : {}),
    });
  };

  /** The first environment chosen at boot, when nothing moved, is applied without a notification. */
  const applySilently = (sw: EnvironmentSwitch): void => {
    saveState();
    lookHost.wear(lookFor(state, sw.to));
  };

  const commitResult = (
    result: { state: EnvironmentState; switch: EnvironmentSwitch | null },
    boot = false,
  ): void => {
    const changed = result.state !== state;
    const before = boot && result.switch ? computeFeatured() : [];
    state = result.state;
    if (result.switch) {
      const quiet = boot && (!hadRecord || sameList(before, computeFeatured()));
      if (quiet) applySilently(result.switch);
      else applySwitch(result.switch);
    } else if (changed) saveState();
    rebuild();
  };

  const run = (boot = false): void => {
    if (stopped) return;
    const ctx = context();
    lastMinute = Math.floor(ctx.at.getTime() / 60_000);
    commitResult(stepEnvironment(state, ctx), boot);
  };

  const offLook = lookHost.onLookChange((change) => {
    if (!change.user || stopped) return;
    const result = learnLook(state, change.currentId, change.at, "look-change");
    state = result.state;
    learned.set(change.changeId, result.replaced);
    saveState();
    rebuild();
  });
  const offUndo = lookHost.onLookUndo((changeId) => {
    const slot = learned.get(changeId);
    if (!slot || stopped) return;
    learned.delete(changeId);
    if (slot.slot === "home") {
      state = { ...state, homeLook: slot.previous };
    } else {
      const { [slot.slot]: _removed, ...rest } = state.lookHabits;
      state = { ...state, lookHabits: slot.previous ? { ...rest, [slot.slot]: slot.previous } : rest };
    }
    saveState();
    rebuild();
  });

  const stopTick = deps.scheduler.every(() => {
    const minute = Math.floor(deps.clock.now().getTime() / 60_000);
    if (minute !== lastMinute) run();
  }, 1000);

  const replaceBlocks = (next: StudyBlock[], importedAt: string, report: ImportReport | null): Promise<void> => {
    const sorted = [...next].sort(byStart).slice(0, MAX_BLOCKS);
    blocks = sorted;
    lastImport = report ? { at: importedAt, found: report.studyBlocks, skipped: report.skipped } : null;
    const records = report ? studyBlockRecords(sorted, importedAt, report) : [];
    const keep = new Set(records.map((r) => r.id));
    const write = enqueue(async () => {
      const existing = await deps.store.read(deps.profileId, STUDY_BLOCKS);
      for (const record of existing) {
        if (!keep.has(record.id)) await deps.store.remove(deps.profileId, STUDY_BLOCKS, record.id);
      }
      for (const record of records) await deps.store.put(deps.profileId, STUDY_BLOCKS, record);
    });
    run();
    return write;
  };

  const host: EnvironmentHost = {
    getState: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    run,
    pin(env) {
      commitResult(pinEnvironment(state, env, context()));
    },
    unpin() {
      commitResult(unpinEnvironment(state, context()));
    },
    undo(switchId) {
      if (!latest || latest.id !== switchId || state.current !== latest.to) return;
      const sw = latest;
      const next = undoSwitch(state, sw);
      if (next === state) return;
      state = next;
      latest = null;
      latestNoteId = null;
      reason = null;
      saveState();
      const changeId = wears.get(switchId);
      wears.delete(switchId);
      if (changeId !== undefined) lookHost.undo(changeId);
      rebuild();
    },
    setStudyBlocks: (next, importedAt, report) => replaceBlocks(next, importedAt, report),
    clearStudyBlocks: () => replaceBlocks([], "", null),
    refresh: rebuild,
    reload(records) {
      state = loadEnvironmentState(records.environment, deps.clock.now());
      loaded = loadStudyBlocks(records.studyBlocks);
      blocks = loaded.blocks;
      lastImport = loaded.lastImport;
      latest = null;
      latestNoteId = null;
      reason = null;
      wears.clear();
      learned.clear();
      rebuild();
    },
    stop() {
      stopped = true;
      stopTick();
      offLook();
      offUndo();
    },
    async settled() {
      let seen: Promise<void>;
      do {
        seen = writes;
        await seen;
      } while (seen !== writes);
    },
  };

  rebuild();
  run(true);
  return host;
}

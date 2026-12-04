import type { AppGenome } from "../../core/genome";
import type { DataStore, StoreRecord } from "../../core/store";
import type { Clock } from "../../core/time/clock";
import type { BirthClient } from "../../ai/birth-client";
import type { Translator } from "../../i18n/translate";
import type { BornAnswer, NotYetAnswer } from "../../pages/api/_birth/birth-answer";
import { appTitle } from "../desktop/app-identity";
import type { ShellNotification } from "../notifications/notifications";
import type { RequestEvent } from "../request-bar/RequestBar";
import {
  FORMING,
  birthWindowReducer,
  isFullyRevealed,
  type BirthWindowAction,
  type BirthWindowState,
} from "./birth-windows";

export const REVEAL_INTERVAL_MS = 120;
export const APPS_COLLECTION = "apps";
export const UNBORN_COLLECTION = "unborn";

/** What the Desktop draws inside a Birth_Window, plus the actions its buttons run. */
export interface BirthView {
  readonly state: BirthWindowState;
  /** Set while a model-written piece is growing for this request: the request, shown as the window title. */
  readonly growing?: string;
  /** Not-yet panel: send the Closest_Request as a `suggestion` Request_Event. */
  readonly onClosest?: () => void;
  /** Not-yet panel: remove the saved Unborn_Species. */
  readonly onUndoSaved?: () => void;
}

/** Repeats `fn` every `ms` until the returned function is called. Injected so tests control time. */
export interface Scheduler {
  every(fn: () => void, ms: number): () => void;
}

export interface InstalledBirth {
  readonly id: string;
  readonly species: string;
  readonly gen: number;
  readonly born: Date;
  readonly genome: AppGenome;
}

export interface BirthHandlerDeps {
  readonly client: BirthClient;
  readonly store: DataStore;
  readonly profileId: string;
  readonly clock: Clock;
  readonly scheduler: Scheduler;
  readonly t: Translator;
  /** Ids of the Installed_Apps now, read at request time. */
  readonly installedIds: () => readonly string[];
  readonly openWindow: (id: string) => void;
  readonly renameWindow: (from: string, to: string) => void;
  readonly closeWindow: (id: string) => void;
  /** Sets what a Birth_Window shows; null removes the view (the window shows the app, or is gone). */
  readonly setView: (windowId: string, view: BirthView | null) => void;
  readonly addApp: (app: InstalledBirth) => void;
  readonly removeApp: (id: string) => void;
  readonly notify: (notification: ShellNotification) => void;
  /**
   * Grows a model-written piece for a saved-shape Unborn_Species record (the "Try growing it" path).
   * Resolves to a failure reason key or null. Absent: a "not yet" answer shows its card straight away.
   */
  readonly grow?: (record: StoreRecord) => Promise<string | null>;
}

/** The Request_Handler the Desktop uses by default (Requirement 19.1). */
export function createBirthHandler(deps: BirthHandlerDeps): (event: RequestEvent) => void {
  const { t } = deps;
  let counter = 0;

  const failure = (reasonKey: string, titleKey: string, id: string): void => {
    deps.notify({ id, title: t(titleKey), reason: t(reasonKey) });
  };

  async function run(event: RequestEvent, handle: (event: RequestEvent) => void): Promise<void> {
    counter += 1;
    const n = counter;
    let windowId = `birth-${n}`;
    let state: BirthWindowState = FORMING;
    let view: BirthView = { state };

    const publish = (next: BirthView): void => {
      view = next;
      deps.setView(windowId, view);
    };
    const apply = (action: BirthWindowAction, extra: Omit<BirthView, "state"> = {}): void => {
      state = birthWindowReducer(state, action);
      publish({ ...extra, state });
    };
    const abort = (titleKey: string, reasonKey: string): void => {
      state = birthWindowReducer(state, { type: "close" });
      deps.setView(windowId, null);
      deps.closeWindow(windowId);
      failure(reasonKey, titleKey, `birth-${n}-error`);
    };

    deps.openWindow(windowId);
    publish(view);

    let answer;
    try {
      answer = await deps.client.requestBirth({
        text: event.text,
        source: event.source,
        profileId: deps.profileId,
        collections: deps.store.listCollections(deps.profileId),
        installedIds: deps.installedIds(),
      });
    } catch {
      answer = { kind: "failed" } as const;
    }

    if ("kind" in answer) {
      abort("error.failed-call.title", "error.failed-call.reason");
      return;
    }
    if ("code" in answer) {
      const key = `error.${answer.code.replaceAll("_", "-")}`;
      abort(`${key}.title`, `${key}.reason`);
      return;
    }
    if (answer.classification === "not yet") {
      await showNotYet(answer);
      return;
    }
    await showBorn(answer);

    async function showNotYet(not: NotYetAnswer): Promise<void> {
      const id = `unborn-${deps.clock.now().getTime()}-${n}`;
      const record: StoreRecord = {
        id,
        request: event.text,
        needs: not.needs,
        closest: not.closest,
        savedAt: deps.clock.now().toISOString(),
      };
      if (deps.grow && event.source === "typed") {
        // Grow a model-written piece right away; the not-yet card only shows if that fails.
        publish({ state, growing: event.text });
        let reasonKey: string | null;
        try {
          reasonKey = await deps.grow(record);
        } catch {
          reasonKey = "piece.grow.failed.offline";
        }
        if (reasonKey === null) {
          // growUnborn already closed this window and opened the new app.
          state = birthWindowReducer(state, { type: "close" });
          deps.setView(windowId, null);
          return;
        }
      }
      apply({ type: "not-yet", answer: not }, notYetActions(not));
      try {
        await deps.store.put(deps.profileId, UNBORN_COLLECTION, record);
      } catch {
        return;
      }
      if (state.phase !== "not-yet") return;
      apply({ type: "saved", id }, {
        ...notYetActions(not),
        onUndoSaved: () => {
          void deps.store.remove(deps.profileId, UNBORN_COLLECTION, id).catch(() => {});
          apply({ type: "unsaved" }, notYetActions(not));
        },
      });
    }

    function notYetActions(not: NotYetAnswer): Pick<BirthView, "onClosest"> {
      return {
        onClosest: () => handle({ text: not.closest, source: "suggestion", at: deps.clock.now() }),
      };
    }

    async function showBorn(born: BornAnswer): Promise<void> {
      const genome = born.genome;
      if (born.newCollection) {
        try {
          deps.store.defineCollection(deps.profileId, { ...born.newCollection, fields: [...born.newCollection.fields] });
        } catch {
          state = birthWindowReducer(state, { type: "close" });
          deps.setView(windowId, null);
          deps.closeWindow(windowId);
          deps.notify({
            id: `birth-${n}-error`,
            title: appTitle(genome.species),
            reason: t("genome.still-forming"),
          });
          return;
        }
      }

      deps.renameWindow(windowId, genome.id);
      deps.setView(windowId, null);
      windowId = genome.id;
      apply({ type: "born", genome });

      const finish = async (): Promise<void> => {
        const title = appTitle(genome.species);
        try {
          await deps.store.put(deps.profileId, APPS_COLLECTION, genome as unknown as StoreRecord);
        } catch {
          state = birthWindowReducer(state, { type: "close" });
          deps.setView(windowId, null);
          deps.closeWindow(windowId);
          failure("error.failed-call.reason", "error.failed-call.title", `birth-${n}-error`);
          return;
        }
        deps.addApp({
          id: genome.id,
          species: genome.species,
          gen: genome.gen,
          born: new Date(genome.born),
          genome,
        });
        deps.setView(windowId, null);
        const reason =
          born.missing !== undefined
            ? born.missing
            : born.origin === "fallback-template"
              ? t("genome.still-forming")
              : genome.purpose;
        deps.notify({
          id: `birth-${n}`,
          title: t("birth.installed.title", { title }),
          reason,
          undo: () => {
            deps.closeWindow(genome.id);
            deps.removeApp(genome.id);
            void deps.store.remove(deps.profileId, APPS_COLLECTION, genome.id).catch(() => {});
          },
        });
      };

      await new Promise<void>((resolve) => {
        let stop: (() => void) | null = null;
        let done = false;
        const tick = (): void => {
          if (done) return;
          apply({ type: "reveal" });
          if (view.state.phase === "born") deps.setView(windowId, view);
          if (isFullyRevealed(state)) {
            done = true;
            stop?.();
            void finish().then(resolve);
          }
        };
        tick();
        if (!done) stop = deps.scheduler.every(tick, REVEAL_INTERVAL_MS);
      });
    }
  }

  const handler = (event: RequestEvent): void => {
    void run(event, handler);
  };
  return handler;
}

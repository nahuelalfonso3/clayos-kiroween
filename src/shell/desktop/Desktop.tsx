import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { DEMO_PROFILE_ID, createInMemoryStore, createIndexedDbStore } from "../../core/store";
import type { CollectionSchema, DataStore, SystemSourceFeed } from "../../core/store";
import { parseAppGenome } from "../../core/genome";
import { createBirthClient } from "../../ai/birth-client";
import { BUNDLED_CACHE, BUNDLED_NEWS } from "../../ai/bundled-cache";
import { fetchNews } from "../../ai/news-client";
import { startNewsFeeder } from "../news/news-feeder";
import {
  APPS_COLLECTION,
  UNBORN_COLLECTION,
  createBirthHandler,
  type BirthView,
  type Scheduler,
} from "../birth/birth-handler";
import { revealedGenome } from "../birth/birth-windows";
import { BirthPanel } from "../birth/BirthPanel";
import { DEMO_GENOMES } from "../../demo/genomes";
import { EXPENSES_COLLECTION } from "../../demo/store-schema";
import { systemClock, type Clock } from "../../core/time/clock";
import { createRandom, type Random } from "../../core/time/random";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { KitEvent } from "../../kit/types";
import { Dock, type DockApp, type PlaceholderFeature } from "../dock/Dock";
import * as list from "../notifications/notifications";
import { NotificationCenter } from "../notifications/NotificationCenter";
import { RequestBar, type RequestBarHandle, type RequestEvent } from "../request-bar/RequestBar";
import { createIdbKeyvalBackend } from "../store/idb-keyval-backend";
import { DEFAULT_VISUAL_GENOME } from "../../core/visual";
import { applyTheme } from "../theme/theme-applier";
import { GenomeRenderer } from "../renderer/GenomeRenderer";
import { TopBar } from "../topbar/TopBar";
import { appTitle } from "./app-identity";
import { generationLabel } from "./generation-label";
import { WindowFrame } from "./WindowFrame";
import { WorkArea } from "./WorkArea";
import { useWindowManager } from "./useWindowManager";

/** Receives the events kit pieces emit. */
export type KitEventSink = (event: KitEvent) => void;
/** Delivers a Request_Event to whoever builds apps. A no-op until the birth spec. */
export type RequestHandler = (event: RequestEvent) => void;

/** An app in the Dock. `gen` and `born` feed the Generation_Label when both are known. */
export interface InstalledApp extends DockApp {
  readonly gen?: number;
  readonly born?: Date;
  /** The app's genome, parsed by the renderer. Invalid input draws the "still forming" line. */
  readonly genome?: unknown;
  /** One sentence on why this version survived; drawn in the window footer. */
  readonly survivalReason?: string;
}

export interface DesktopProps {
  readonly clock?: Clock;
  readonly random?: Random;
  readonly onRequest?: RequestHandler;
  readonly sink?: KitEventSink;
  readonly installedApps?: readonly InstalledApp[];
}

const t = createTranslator(en);
/** The demo apps installed by default, carrying genome, gen and born for the Generation_Label. */
const DEMO_APPS: readonly InstalledApp[] = DEMO_GENOMES.map((genome) => ({
  id: genome.id,
  species: genome.species,
  gen: genome.gen,
  born: new Date(genome.born),
  genome,
}));
const noop = (): void => {};
/** The Internal_Collections the shell keeps for itself (Requirement 19.13). */
const APPS_SCHEMA: CollectionSchema = {
  name: APPS_COLLECTION,
  fields: ["species", "gen", "born", "blocks"],
  systemSource: false,
};
const UNBORN_SCHEMA: CollectionSchema = {
  name: UNBORN_COLLECTION,
  fields: ["request", "needs", "closest", "savedAt"],
  systemSource: false,
};
const timerScheduler: Scheduler = {
  every(fn, ms) {
    const handle = globalThis.setInterval(fn, ms);
    return () => globalThis.clearInterval(handle);
  },
};

function defineShellCollections(store: DataStore): void {
  for (const schema of [EXPENSES_COLLECTION, APPS_SCHEMA, UNBORN_SCHEMA]) {
    store.defineCollection(DEMO_PROFILE_ID, { ...schema, fields: [...schema.fields] });
  }
}
const DB_NAME = "clayos";
const STORE_NAME = "records";

/** Draws a seed at the shell edge, the one place entropy enters. */
function drawSeed(): number {
  const buffer = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buffer);
  return buffer[0] ?? 0;
}

/**
 * The Desktop island: Top_Bar, Work_Area with windows and notifications,
 * Request_Bar and Dock. It opens the store, keeping only the app-facing face.
 */
export function Desktop({
  clock = systemClock,
  random: randomProp,
  onRequest,
  sink = noop,
  installedApps: initialApps = DEMO_APPS,
}: DesktopProps): ReactNode {
  const { state, dispatch, workAreaRef, startMove, startResize } = useWindowManager();
  const [notifications, setNotifications] = useState<readonly list.ShellNotification[]>([]);
  const [boot, setBoot] = useState<{ store: DataStore; feed: SystemSourceFeed } | null>(null);
  const store = boot?.store ?? null;
  const [installedApps, setInstalledApps] = useState<readonly InstalledApp[]>(initialApps);
  const installedRef = useRef(installedApps);
  installedRef.current = installedApps;
  const [views, setViews] = useState<ReadonlyMap<string, BirthView>>(() => new Map());
  const [startedAt] = useState<Date>(() => clock.now());
  const random = useMemo<Random>(() => randomProp ?? createRandom(drawSeed()), [randomProp]);
  const requestBar = useRef<RequestBarHandle>(null);

  useEffect(() => {
    applyTheme(document.documentElement, DEFAULT_VISUAL_GENOME);
  }, []);
  useEffect(() => {
    let cancelled = false;
    /** Adds saved genomes that pass the schema after the Demo_Genomes (Requirement 19.8). */
    const loadSavedApps = async (opened: DataStore): Promise<void> => {
      try {
        const records = await opened.read(DEMO_PROFILE_ID, APPS_COLLECTION);
        if (cancelled) return;
        const saved: InstalledApp[] = [];
        for (const record of records) {
          const parsed = parseAppGenome(record);
          if (!parsed.ok) continue;
          const g = parsed.value;
          saved.push({ id: g.id, species: g.species, gen: g.gen, born: new Date(g.born), genome: g });
        }
        saved.sort((a, b) => (a.born?.getTime() ?? 0) - (b.born?.getTime() ?? 0));
        setInstalledApps((current) => [
          ...current,
          ...saved.filter((app) => !current.some((c) => c.id === app.id)),
        ]);
      } catch {
        // Unreadable saved apps leave the demo apps as they are.
      }
    };
    void (async () => {
      try {
        const opened = await createIndexedDbStore(createIdbKeyvalBackend(DB_NAME, STORE_NAME));
        if (cancelled) return;
        defineShellCollections(opened.store);
        setBoot(opened);
        void loadSavedApps(opened.store);
      } catch {
        if (cancelled) return;
        const fallback = createInMemoryStore();
        defineShellCollections(fallback.store);
        setBoot(fallback);
        setNotifications((current) =>
          list.add(current, {
            id: "memory-only",
            title: t("notification.memory-only.title"),
            reason: t("notification.memory-only.reason"),
          }),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!boot) return;
    return startNewsFeeder({
      newsClient: () => fetchNews(),
      feed: boot.feed,
      store: boot.store,
      profileId: DEMO_PROFILE_ID,
      bundled: BUNDLED_NEWS,
    });
  }, [boot]);

  const birthHandler = useMemo(() => {
    if (!store) return null;
    const notify = (n: list.ShellNotification): void => setNotifications((c) => list.add(c, n));
    return createBirthHandler({
      client: createBirthClient({
        fetch: (...args) => globalThis.fetch(...args),
        clock,
        bundled: BUNDLED_CACHE,
      }),
      store,
      profileId: DEMO_PROFILE_ID,
      clock,
      scheduler: timerScheduler,
      t,
      installedIds: () => installedRef.current.map((a) => a.id),
      openWindow: (id) => dispatch({ type: "open", id, kind: "app" }),
      renameWindow: (from, to) => dispatch({ type: "rename", from, to }),
      closeWindow: (id) => dispatch({ type: "close", id }),
      setView: (windowId, view) =>
        setViews((current) => {
          const next = new Map(current);
          if (view) next.set(windowId, view);
          else next.delete(windowId);
          return next;
        }),
      addApp: (app) =>
        setInstalledApps((current) => (current.some((c) => c.id === app.id) ? current : [...current, app])),
      removeApp: (id) => setInstalledApps((current) => current.filter((a) => a.id !== id)),
      notify,
    });
  }, [store, clock, dispatch]);

  const handleRequest = useCallback(
    (event: RequestEvent) => (onRequest ?? birthHandler ?? noop)(event),
    [onRequest, birthHandler],
  );

  const openApp = useCallback(
    (id: string) => dispatch({ type: "open", id, kind: "app" }),
    [dispatch],
  );
  const openPlaceholder = useCallback(
    (feature: PlaceholderFeature) => dispatch({ type: "open", id: feature, kind: "placeholder" }),
    [dispatch],
  );
  const openAppIds = useMemo(
    () => new Set(state.windows.filter((w) => w.kind === "app").map((w) => w.id)),
    [state.windows],
  );
  const now = clock.now();

  return (
    <div
      data-profile={DEMO_PROFILE_ID}
      data-store-ready={store ? "true" : "false"}
      data-sink={sink === noop ? "none" : "set"}
      data-seeded={random ? "true" : "false"}
      className="flex h-dvh flex-col overflow-hidden bg-ground font-ui text-ink"
    >
      <TopBar clock={clock} t={t} startedAt={startedAt} />
      <WorkArea areaRef={workAreaRef} t={t}>
        {state.windows.map((win) => {
          const app = installedApps.find((a) => a.id === win.id);
          const view = views.get(win.id);
          const isApp = win.kind === "app";
          const bornInput = view?.state.phase === "born" ? revealedGenome(view.state.genome, view.state.revealed) : undefined;
          const genomeInput = view ? bornInput : app?.genome;
          const title = view
            ? view.state.phase === "born"
              ? appTitle(view.state.genome.species)
              : t("birth.forming.title")
            : isApp
              ? appTitle(app?.species ?? win.id)
              : t(`placeholder.${win.id}.title`);
          const label =
            !view && isApp && app?.gen !== undefined && app.born
              ? generationLabel({ gen: app.gen, born: app.born, now, t })
              : undefined;
          return (
            <WindowFrame
              key={win.id}
              window={win}
              title={title}
              generationLabel={label}
              survivalReason={isApp && !view ? app?.survivalReason : undefined}
              focused={state.focusedId === win.id}
              t={t}
              onFocus={() => dispatch({ type: "focus", id: win.id })}
              onClose={() => dispatch({ type: "close", id: win.id })}
              onMoveStart={(event) => startMove(win.id, event)}
              onResizeStart={(event) => startResize(win.id, event)}
            >
              {!isApp ? (
                <p className="p-6 text-[15px] text-muted">{t("placeholder.body")}</p>
              ) : view && genomeInput === undefined ? (
                <BirthPanel view={view} t={t} />
              ) : genomeInput !== undefined && store ? (
                <GenomeRenderer
                  input={genomeInput}
                  store={store}
                  profileId={DEMO_PROFILE_ID}
                  clock={clock}
                  random={random}
                  sink={sink}
                />
              ) : null}
            </WindowFrame>
          );
        })}
        <NotificationCenter
          notifications={notifications}
          onDismiss={(id) => setNotifications((current) => list.dismiss(current, id))}
          onUndo={(id) => setNotifications((current) => list.undo(current, id))}
        />
      </WorkArea>
      <div className="shrink-0 pb-24">
        <RequestBar ref={requestBar} clock={clock} onRequest={handleRequest} />
      </div>
      <Dock
        apps={installedApps}
        openAppIds={openAppIds}
        t={t}
        onOpenApp={openApp}
        onNewApp={() => requestBar.current?.focus()}
        onOpenPlaceholder={openPlaceholder}
      />
    </div>
  );
}

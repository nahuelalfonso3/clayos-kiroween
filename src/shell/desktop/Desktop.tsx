import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { DEMO_PROFILE_ID, createInMemoryStore, createIndexedDbStore } from "../../core/store";
import type { CollectionSchema, DataStore } from "../../core/store";
import { DEMO_GENOMES } from "../../demo/genomes";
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
/** The collection Spending reads and writes; `news` comes from the store bootstrap. */
const EXPENSES_COLLECTION: CollectionSchema = {
  name: "expenses",
  fields: ["entry", "label", "amount", "at"],
  systemSource: false,
};
const noop = (): void => {};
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
  onRequest = noop,
  sink = noop,
  installedApps = DEMO_APPS,
}: DesktopProps): ReactNode {
  const { state, dispatch, workAreaRef, startMove, startResize } = useWindowManager();
  const [notifications, setNotifications] = useState<readonly list.ShellNotification[]>([]);
  const [store, setStore] = useState<DataStore | null>(null);
  const [startedAt] = useState<Date>(() => clock.now());
  const random = useMemo<Random>(() => randomProp ?? createRandom(drawSeed()), [randomProp]);
  const requestBar = useRef<RequestBarHandle>(null);

  useEffect(() => {
    applyTheme(document.documentElement, DEFAULT_VISUAL_GENOME);
  }, []);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const opened = await createIndexedDbStore(createIdbKeyvalBackend(DB_NAME, STORE_NAME));
        if (cancelled) return;
        opened.store.defineCollection(DEMO_PROFILE_ID, { ...EXPENSES_COLLECTION });
        setStore(opened.store);
      } catch {
        if (cancelled) return;
        const fallback = createInMemoryStore().store;
        fallback.defineCollection(DEMO_PROFILE_ID, { ...EXPENSES_COLLECTION });
        setStore(fallback);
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
          const isApp = win.kind === "app";
          const title = isApp ? appTitle(app?.species ?? win.id) : t(`placeholder.${win.id}.title`);
          const label =
            isApp && app?.gen !== undefined && app.born
              ? generationLabel({ gen: app.gen, born: app.born, now, t })
              : undefined;
          return (
            <WindowFrame
              key={win.id}
              window={win}
              title={title}
              generationLabel={label}
              survivalReason={isApp ? app?.survivalReason : undefined}
              focused={state.focusedId === win.id}
              t={t}
              onFocus={() => dispatch({ type: "focus", id: win.id })}
              onClose={() => dispatch({ type: "close", id: win.id })}
              onMoveStart={(event) => startMove(win.id, event)}
              onResizeStart={(event) => startResize(win.id, event)}
            >
              {!isApp ? (
                <p className="p-6 text-[15px] text-muted">{t("placeholder.body")}</p>
              ) : app?.genome !== undefined && store ? (
                <GenomeRenderer
                  input={app.genome}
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
        <RequestBar ref={requestBar} clock={clock} onRequest={onRequest} />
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

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { CollectionSchema, DataStore, StoreRecord, SystemSourceFeed } from "../../core/store";
import { genomeAccent, INTERNAL_COLLECTIONS, parseAppGenome } from "../../core/genome";
import { loadUses } from "../../core/environments";
import { DEFAULT_SETTINGS, effectiveMode, type Settings } from "../../core/evolution/mode";
import type { MemoryOptions } from "../../core/memory";
import { FITNESS_CONFIG } from "../../core/evolution/fitness-config";
import { createEvolutionState } from "../../core/evolution/engine";
import { fromRecords } from "../../core/evolution/records";
import { incumbentOf, runningTrial, turnOf } from "../../core/evolution/trials";
import type { EngineContext, EvolutionState } from "../../core/evolution/types";
import { createMutationClient } from "../../ai/mutation-client";
import { createBirthClient } from "../../ai/birth-client";
import { createPieceClient } from "../../ai/piece-client";
import { growUnborn } from "../pieces/grow-piece";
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
import type { Clock } from "../../core/time/clock";
import type { Random } from "../../core/time/random";
import type { Translator } from "../../i18n/translate";
import { useI18n } from "../i18n/I18nProvider";
import type { KitEvent } from "../../kit/types";
import { Dock, type DockApp, type PlaceholderFeature } from "../dock/Dock";
import { EarlyResultCard } from "../evolution/EarlyResultCard";
import { LiveTrialBanner } from "../evolution/LiveTrialBanner";
import { MitosisOverlay } from "../evolution/MitosisOverlay";
import { MutateNowButton, type MutateNowAvailability } from "../evolution/MutateNowButton";
import { TrialMeter } from "../evolution/TrialMeter";
import {
  createEvolutionEffects,
  type EarlyResultView,
  type EvolutionEffectsHandler,
  type EvolutionEffectsHost,
} from "../evolution/evolution-effects";
import { createFitnessRecorder, type FitnessRecorder } from "../evolution/fitness-recorder";
import { createDesktopMutationSource } from "../evolution/mutation-source";
import { animateExtinction, animateMitosis, currentMotionDurationMs } from "../motion/motion";
import * as list from "../notifications/notifications";
import { NotificationCenter } from "../notifications/NotificationCenter";
import type { RequestEvent } from "../request-bar/RequestBar";
import { Launcher } from "../launcher/Launcher";
import { LookSignalSchema, loadLineage, type LookSignal } from "../../core/visual";
import { createVisualClient } from "../../ai/visual-client";
import { createChatClient } from "../../ai/chat-client";
import { BUNDLED_VISUALS } from "../../ai/bundled-cache";
import { createLookHost, type LookHost } from "../visual-dna/look-host";
import { SHIPPED_GENERATIONS } from "../visual-dna/shipped-generations";
import { VisualDnaWindow } from "../visual-dna/VisualDnaWindow";
import { applyTheme } from "../theme/theme-applier";
import { GenomeRenderer, type SinkEvent } from "../renderer/GenomeRenderer";
import { TopBar } from "../topbar/TopBar";
import { formatTimeRecovered, weekStart } from "../topbar/time-recovered";
import { timeRecovered } from "../../core/evolution/time-recovered";
import { EvolutionLab } from "../evolution-lab/EvolutionLab";
import type { HybridRecordLike } from "../evolution-lab/lab-model";
import { bornHybrid, HYBRIDS_COLLECTION, type HybridHandle } from "../hybrids/hybrid-birth";
import type { HybridProposal } from "../../core/evolution/crossover";
import { createEnvironmentHost, type EnvironmentHost, type EnvironmentView } from "../environments/environment-host";
import { MemoryWindow } from "../memory/MemoryWindow";
import { createMemoryActions } from "../memory/memory-actions";
import { defineShellCollections } from "../profile/shell-collections";
import { installedAppsFor } from "../profile/profile-switch";
import { JudgeTourCard } from "../judge-tour/JudgeTourCard";
import { mutateReadyApp } from "../judge-tour/mutate-ready";
import type { TourAction } from "../judge-tour/tour-state";
import { BUNDLED_MUTATIONS } from "../../ai/bundled-cache";
import { SettingsWindow } from "../settings/SettingsWindow";
import { createSettingsHost, type SettingsHost } from "../settings/settings-host";
import { ShareWindow } from "../share/ShareWindow";
import { DEMO_PROFILE_ID, isOwnProfileId } from "../../core/store";
import type { DeviceRecordStore } from "../profile/device-record";
import { createJournaledStore } from "../sync/journaled-store";
import { createPairingHost } from "../sync/pairing-host";
import { JoinConfirmation } from "../sync/PairPanel";
import type { MergeChange } from "../../core/sync/snapshot";
import type { ParsedSimulatedWeek } from "../../core/simulation/week-schema";
import { BUNDLED_WEEK } from "../week/bundled-week";
import { DemoWeekContext, seedFrom, type DemoWeekValue } from "../week/demo-week-context";
import { demoWeekActive, isSimulatedSpecimen } from "../week/simulated-label";
import { DEMO_WEEK_COLLECTION, loadWeekIntoProfile } from "../week/week-seed";
import { appTitle } from "./app-identity";
import { orderDockTiles } from "./dock-order";
import { generationLabel } from "./generation-label";
import { WindowFrame } from "./WindowFrame";
import { WindowMenu } from "./WindowMenu";
import { WorkArea } from "./WorkArea";
import { DesktopIcons, type DesktopIconInfo } from "./DesktopIcons";
import { useIconLayout } from "./useIconLayout";
import { useWindowManager } from "./useWindowManager";
import type { WindowState } from "./window-manager";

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

export interface ProfileDesktopProps {
  readonly profileId: string;
  /** The opened Profile store and its system feed; null while the root is still opening them. */
  readonly boot: { store: DataStore; feed: SystemSourceFeed } | null;
  /** True when the store could not be opened and the session is in memory only. */
  readonly memoryOnly?: boolean;
  /** True when this device has an Own_Profile. */
  readonly hasOwnProfile: boolean;
  /** True when the Device_Record could not be written. */
  readonly unsaved?: boolean;
  /** One-shot: this Profile was just born. */
  readonly welcome?: boolean;
  readonly onWelcomed?: () => void;
  readonly onStartOwn: () => void;
  readonly onBackToDemo: () => void;
  readonly onOpenOwn: () => void;
  readonly clock: Clock;
  readonly random: Random;
  readonly onRequest?: RequestHandler;
  readonly sink?: KitEventSink;
  /** Replaces the starting app list (tests); the Profile decides it otherwise. */
  readonly installedApps?: readonly InstalledApp[];
  /** The Simulated_Week the demo Profile loads; `null` skips it. Defaults to the bundled week. */
  readonly week?: ParsedSimulatedWeek | null;
  /** The Judge_Tour: whether the card shows, and where its actions go. Absent: no tour. */
  readonly tour?: { readonly visible: boolean; readonly dispatch: (action: TourAction) => void };
  /** The Device_Record store; with it the Live_Phone pairing is wired. Absent: no sync. */
  readonly device?: DeviceRecordStore;
  /** A valid `#pair=` value waiting for the user's answer (Requirement 13.3). */
  readonly pairRequest?: { readonly roomId: string; readonly key: string } | null;
  readonly onPairRequestDone?: () => void;
  /** The joined Profile's first snapshot is in; the root switches to it. */
  readonly onAdopted?: (profileId: string) => void;
  /** The Pairing was removed; the root switches to the restored Own_Profile, if any. */
  readonly onUnpaired?: (restoredProfileId: string | null) => void;
  /** A merge changed an Internal_Collection: the root remounts this desktop (Spec 6 remount). */
  readonly onRemount?: (carry: RemountCarry) => void;
  /** What the previous mount carried over: windows to reopen and notifications to keep. */
  readonly carry?: RemountCarry | null;
}

/** The windows that were open and the notifications on screen when a sync merge remounted the desktop. */
export interface RemountCarry {
  readonly windows: readonly {
    readonly id: string;
    readonly kind: "app" | "placeholder";
    readonly width: number;
    readonly fullHeight: boolean;
    /** Window_State at remount; absent means normal. */
    readonly state?: WindowState;
    /** A minimized window that was maximized before: it comes back maximized. */
    readonly restoreRect?: boolean;
  }[];
  readonly notifications: readonly list.ShellNotification[];
}

/** How long the Early_Result_Card stays before it dismisses itself. */
const EARLY_RESULT_SECONDS = 10;
const noop = (): void => {};
const ARRIVED_PREFIX = "sync-arrived-";
const timerScheduler: Scheduler = {
  every(fn, ms) {
    const handle = globalThis.setInterval(fn, ms);
    return () => globalThis.clearInterval(handle);
  },
};
const NO_SPECIES: readonly string[] = [];
/** Draws a seed at the shell edge, the one place entropy enters. */
function drawEdgeSeed(): number {
  const buffer = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buffer);
  return buffer[0] ?? 0;
}
const noUnsubscribe = (): void => {};
/** Stands in for the LookHost while it is still being built. */
const NO_LOOK_HOST: Pick<LookHost, "ask"> = { ask: () => Promise.resolve({ kind: "error", code: "failed" }) };
/** The Environment_Host's view, or null while the host is still being built. */
function useEnvironmentView(host: EnvironmentHost | null): EnvironmentView | null {
  const subscribe = useCallback(
    (listener: () => void) => (host ? host.subscribe(listener) : noUnsubscribe),
    [host],
  );
  const snapshot = useCallback(() => (host ? host.getState() : null), [host]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
/** The Settings_Host's settings, or the defaults while the host is still being built. */
function useSettings(host: SettingsHost | null): Settings {
  const subscribe = useCallback(
    (listener: () => void) => (host ? host.subscribe(listener) : noUnsubscribe),
    [host],
  );
  const snapshot = useCallback(() => (host ? host.get() : DEFAULT_SETTINGS), [host]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
const WINDOW_WIDTHS = { settings: 520, memory: 640, share: 560 } as const;
type SystemWindow = keyof typeof WINDOW_WIDTHS;
const isSystemWindow = (id: string): id is SystemWindow => id in WINDOW_WIDTHS;

/**
 * One Profile's desktop: Top_Bar, Work_Area with windows and notifications,
 * Request_Bar and Dock. The root mounts it with `key={profileId}`, so every host
 * here is built from that Profile's records and dropped with it.
 */
export function ProfileDesktop({
  profileId,
  boot: rawBoot,
  memoryOnly = false,
  hasOwnProfile,
  unsaved = false,
  welcome = false,
  onWelcomed,
  onStartOwn,
  onBackToDemo,
  onOpenOwn,
  clock,
  random,
  onRequest,
  sink = noop,
  installedApps: initialAppsProp,
  week = BUNDLED_WEEK,
  tour,
  device,
  pairRequest = null,
  onPairRequestDone,
  onAdopted,
  onUnpaired,
  onRemount,
  carry = null,
}: ProfileDesktopProps): ReactNode {
  const { t, locale } = useI18n();
  // Long-lived hosts read the current language through this stable function, so a
  // switch reaches the next thing they post while posted text keeps its language.
  const tRef = useRef(t);
  tRef.current = t;
  const tLive = useCallback<Translator>((key, values) => tRef.current(key, values), []);
  const { state, dispatch, workAreaRef, startMove, startResize, minimize } = useWindowManager();
  // Undo for an app that arrived from the phone; a remount rebinds carried Undos to this mount.
  const undoArrivedRef = useRef<(appId: string) => void>(noop);
  const [notifications, setNotifications] = useState<readonly list.ShellNotification[]>(() =>
    (carry?.notifications ?? []).map((n) =>
      n.id.startsWith(ARRIVED_PREFIX) && n.undo ? { ...n, undo: () => undoArrivedRef.current(n.id.slice(ARRIVED_PREFIX.length)) } : n,
    ),
  );
  // The week loads before any host reads its records; an Own_Profile skips it.
  const needsWeek = week !== null && profileId === DEMO_PROFILE_ID;
  const [weekReady, setWeekReady] = useState(!needsWeek);
  const [weekRecords, setWeekRecords] = useState<readonly unknown[]>([]);
  // Every Own_Profile's writes go through the journal, so a later pairing has the change history.
  const journaled = useMemo(
    () => (rawBoot && isOwnProfileId(profileId) ? createJournaledStore(rawBoot.store, clock, profileId) : null),
    [rawBoot, profileId, clock],
  );
  const boot = useMemo(
    () => (weekReady && rawBoot ? (journaled ? { ...rawBoot, store: journaled } : rawBoot) : null),
    [weekReady, rawBoot, journaled],
  );
  const store = boot?.store ?? null;
  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const [installedApps, setInstalledApps] = useState<readonly InstalledApp[]>(() =>
    initialAppsProp ?? (needsWeek && rawBoot ? [] : installedAppsFor(profileId, [])),
  );
  const installedRef = useRef(installedApps);
  installedRef.current = installedApps;
  const [views, setViews] = useState<ReadonlyMap<string, BirthView>>(() => new Map());
  const [startedAt] = useState<Date>(() => clock.now());
  const [launcherOpen, setLauncherOpen] = useState(false);
  /** Opens the Launcher; when it is already open, focuses its field. */
  const openLauncher = useCallback((): void => {
    setLauncherOpen(true);
    document.querySelector<HTMLInputElement>('[role="dialog"][aria-modal="true"] input')?.focus();
  }, []);
  const closeLauncher = useCallback((): void => setLauncherOpen(false), []);
  const [evo, setEvo] = useState<EvolutionState>(() => createEvolutionState());
  const [recorder, setRecorder] = useState<FitnessRecorder | null>(null);
  const recorderRef = useRef<FitnessRecorder | null>(null);
  const evoRef = useRef(evo);
  evoRef.current = evo;
  const [banner, setBanner] = useState<string | null>(null);
  const [earlyResult, setEarlyResult] = useState<EarlyResultView | null>(null);
  /** The last dismissed result: its survivor's window keeps an Undo in the footer. */
  const [dismissedResult, setDismissedResult] = useState<EarlyResultView | null>(null);
  const dismissEarlyResult = useCallback(() => {
    setEarlyResult((current) => {
      if (current) setDismissedResult(current);
      return null;
    });
  }, []);
  // Opening the Evolution lab, Visual DNA or Settings dismisses the card (it would cover them).
  const systemWindowsKey = state.windows
    .filter((w) => w.id === "evolution-lab" || w.id === "visual-dna" || w.id === "settings")
    .map((w) => w.id)
    .join(",");
  useEffect(() => {
    if (systemWindowsKey !== "") dismissEarlyResult();
  }, [systemWindowsKey, dismissEarlyResult]);
  useEffect(() => {
    if (earlyResult === null) return;
    setDismissedResult(null);
    const timer = setTimeout(dismissEarlyResult, EARLY_RESULT_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [earlyResult, dismissEarlyResult]);
  const [mitosis, setMitosis] = useState<{
    rect: { left: number; top: number; width: number; height: number };
    resolve: () => void;
  } | null>(null);
  const overlayRef = useRef<SVGSVGElement>(null);
  const effectsRef = useRef<EvolutionEffectsHandler | null>(null);
  const windowStateRef = useRef(state);
  windowStateRef.current = state;
  const openedSpecies = useRef<Map<string, string>>(new Map());
  const [labSpecies, setLabSpecies] = useState("");
  const [labScroll, setLabScroll] = useState<{ nonce: number; to: "fossils" | "unborn" } | null>(null);
  const [settingsHost, setSettingsHost] = useState<SettingsHost | null>(null);
  const settingsHostRef = useRef<SettingsHost | null>(null);
  settingsHostRef.current = settingsHost;
  const [envHost, setEnvHost] = useState<EnvironmentHost | null>(null);
  const envHostRef = useRef<EnvironmentHost | null>(null);
  envHostRef.current = envHost;
  const [workWidth, setWorkWidth] = useState(Number.POSITIVE_INFINITY);

  useEffect(() => {
    const el = workAreaRef.current;
    if (!el) return;
    const measure = (w: number): void => setWorkWidth(w > 0 ? w : Number.POSITIVE_INFINITY);
    measure(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) measure(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [workAreaRef]);

  const weekSpecimenIdsRef = useRef<readonly string[]>([]);
  const [lookHost, setLookHost] = useState<LookHost | null>(null);
  const lookHostRef = useRef<LookHost | null>(null);
  lookHostRef.current = lookHost;

  // The Week_Seed: loads the Simulated_Week into the demo Profile, then lets every host read its records.
  useEffect(() => {
    if (!needsWeek || week === null || !rawBoot || weekReady) return;
    let cancelled = false;
    void (async () => {
      let seedRecords: readonly unknown[] = [];
      let incumbents: InstalledApp[] | null = null;
      try {
        await loadWeekIntoProfile({ store: rawBoot.store, profileId, week, now: clock.now() });
        seedRecords = await rawBoot.store.read(profileId, DEMO_WEEK_COLLECTION);
        if (seedFrom(seedRecords)) {
          const seeded = fromRecords({ specimens: await rawBoot.store.read(profileId, "specimens") });
          // Fossils included: ids taken by the week stay taken before the recorder exists.
          weekSpecimenIdsRef.current = seeded.specimens.map((s) => s.id);
          const apps: InstalledApp[] = [];
          for (const species of new Set(seeded.specimens.map((s) => s.species))) {
            const inc = incumbentOf(seeded, species);
            if (inc) {
              apps.push({ id: inc.id, species, gen: inc.genome.gen, born: new Date(inc.genome.born), genome: inc.genome });
            }
          }
          incumbents = apps;
        }
      } catch {
        // An unreadable week leaves the demo Profile with the Demo_Genomes.
      }
      if (cancelled) return;
      if (!initialAppsProp) setInstalledApps(incumbents ?? installedAppsFor(profileId, []));
      setWeekRecords(seedRecords);
      setWeekReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [needsWeek, rawBoot, weekReady, profileId, week, clock, initialAppsProp]);

  const demoWeek = useMemo<DemoWeekValue>(
    () => ({
      active: week !== null && demoWeekActive(profileId, weekRecords, week.id),
      seed: seedFrom(weekRecords),
      records: weekRecords,
    }),
    [profileId, week, weekRecords],
  );

  // Schemas are structure, so defining them again for a known Profile is a no-op. Declared first: effects run in order.
  useEffect(() => {
    if (boot) defineShellCollections(boot.store, profileId);
  }, [boot, profileId]);

  // The LookHost: reads the saved look, applies it without a tween, and keeps it saved.
  useEffect(() => {
    if (!boot) return;
    let cancelled = false;
    void (async () => {
      const read = async (name: string): Promise<readonly unknown[]> => {
        try {
          return await boot.store.read(profileId, name);
        } catch {
          return [];
        }
      };
      const [records, rawSignals] = await Promise.all([read("visuals"), read("look-signals")]);
      if (cancelled) return;
      const signals: LookSignal[] = [];
      for (const raw of rawSignals) {
        const parsed = LookSignalSchema.safeParse(raw);
        if (parsed.success) signals.push(parsed.data);
      }
      const loaded = loadLineage(SHIPPED_GENERATIONS, [...records]);
      const notify = (n: list.ShellNotification): void => setNotifications((c) => list.add(c, n));
      const reducedMotion = (): boolean =>
        typeof globalThis.matchMedia === "function" && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const host = createLookHost({
        store: boot.store,
        profileId,
        clock,
        random,
        t: tLive,
        root: document.documentElement,
        reducedMotion,
        timeZone,
        shipped: SHIPPED_GENERATIONS,
        client: createVisualClient({
          fetch: (...args) => globalThis.fetch(...args),
          bundled: { visuals: BUNDLED_VISUALS },
          takenIds: () => new Set((lookHostRef.current?.getState().generations ?? []).map((g) => g.genome.id)),
        }),
        recorder: {
          recordLookSignal: (signal) => recorderRef.current?.recordLookSignal(signal),
          forgetLookSignal: (id) => recorderRef.current?.forgetLookSignal(id),
        },
        initial: { records: [...records], signals },
        notify,
      });
      const lineage = host.getState();
      const current = lineage.generations.find((g) => g.genome.id === lineage.currentId)?.genome;
      if (current) applyTheme(document.documentElement, current, { animate: false });
      if (loaded.unreadable) {
        notify({
          id: "visual-unreadable",
          title: t("visual.unreadable.title"),
          reason: t("visual.unreadable.reason"),
        });
      }
      setLookHost(host);
    })();
    return () => {
      cancelled = true;
      setLookHost(null);
    };
  }, [boot, profileId, clock, random, timeZone]);

  // The Environment_Host comes after the LookHost, so its first switch has a look to wear.
  useEffect(() => {
    if (!boot || !lookHost) return;
    let cancelled = false;
    let host: EnvironmentHost | null = null;
    void (async () => {
      const read = async (name: string): Promise<readonly unknown[]> => {
        try {
          return await boot.store.read(profileId, name);
        } catch {
          return [];
        }
      };
      const [environment, studyBlocks] = await Promise.all([read("environment"), read("study-blocks")]);
      if (cancelled) return;
      host = createEnvironmentHost({
        store: boot.store,
        profileId,
        clock,
        random,
        timeZone,
        t: tLive,
        scheduler: timerScheduler,
        lookHost,
        initial: { environment, studyBlocks },
        notify: (n) => setNotifications((c) => list.add(c, n)),
        dismiss: (id) => setNotifications((c) => list.dismiss(c, id)),
        uses: () => recorderRef.current?.getEnvironmentUse() ?? [],
        installed: () =>
          installedRef.current.map((app) => {
            const parsed = parseAppGenome(app.genome);
            return { species: app.species, environments: parsed.ok ? parsed.value.environments : [] };
          }),
      });
      setEnvHost(host);
    })();
    return () => {
      cancelled = true;
      host?.stop();
      setEnvHost(null);
    };
  }, [boot, profileId, lookHost, clock, random, timeZone]);

  useEffect(() => {
    let cancelled = false;
    /** Adds saved genomes that pass the schema after the Demo_Genomes (Requirement 19.8). */
    if (!boot) return;
    void (async () => {
      try {
        const records = await boot.store.read(profileId, APPS_COLLECTION);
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
        // Unreadable saved apps leave the starting apps as they are.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [boot, profileId]);

  // The root's notices: memory-only storage, an unsaved Profile choice, and a newborn Profile.
  useEffect(() => {
    if (!memoryOnly) return;
    setNotifications((current) =>
      list.add(current, {
        id: "memory-only",
        title: t("notification.memory-only.title"),
        reason: t("notification.memory-only.reason"),
      }),
    );
  }, [memoryOnly]);
  useEffect(() => {
    if (!unsaved) return;
    setNotifications((current) =>
      list.add(current, {
        id: "profile-unsaved",
        title: t("profile.unsaved.title"),
        reason: t("profile.unsaved.reason"),
      }),
    );
  }, [unsaved]);
  useEffect(() => {
    if (!welcome || !boot) return;
    setNotifications((current) =>
      list.add(current, {
        id: "profile-born",
        title: t("profile.born.title"),
        reason: t("profile.born.reason"),
      }),
    );
    openLauncher();
    onWelcomed?.();
  }, [welcome, boot, onWelcomed, openLauncher]);

  /** The latest engine state: the recorder's when it exists, else what was rendered. */
  const currentEvo = useCallback((): EvolutionState => recorderRef.current?.getState() ?? evoRef.current, []);

  /** Adds a First draft Specimen for every Installed_App that has none and passes the schema. */
  const addMissingNewborns = useCallback(
    (rec: FitnessRecorder): void => {
      for (const app of installedRef.current) {
        if (rec.getState().specimens.some((s) => s.id === app.id)) continue;
        const parsed = parseAppGenome(app.genome);
        if (!parsed.ok) continue;
        rec.dispatch({
          kind: "addNewborn",
          genome: parsed.value,
          nickname: t("evolution.first-nickname"),
          at: clock.now(),
        });
      }
    },
    [clock],
  );

  useEffect(() => {
    if (!boot) return;
    let cancelled = false;
    let stopTick: () => void = noop;
    let unsubscribe: () => void = noop;
    void (async () => {
      const read = async (name: string): Promise<readonly unknown[]> => {
        try {
          return await boot.store.read(profileId, name);
        } catch {
          return [];
        }
      };
      const [specimens, tasks, selections, useRecords, settingsRecords] = await Promise.all([
        read("specimens"),
        read("tasks"),
        read("selections"),
        read("environment-use"),
        read("settings"),
      ]);
      if (cancelled) return;
      // The Settings_Host: the System_Mode and the per-app overrides of this Profile.
      const settingsHost = createSettingsHost({ store: boot.store, profileId, initial: settingsRecords });
      settingsHostRef.current = settingsHost;
      setSettingsHost(settingsHost);
      const schema = (): CollectionSchema[] =>
        boot.store.listCollections(profileId).filter((c) => !INTERNAL_COLLECTIONS.includes(c.name));
      const ctx: EngineContext = {
        clock,
        random,
        config: FITNESS_CONFIG,
        runMode: "interactive",
        fitnessMode: settingsHost.get().systemMode,
        modeOf: (species) => effectiveMode(settingsHostRef.current?.get() ?? DEFAULT_SETTINGS, species),
        get schema() {
          return schema();
        },
        t: tLive,
      };
      const source = createDesktopMutationSource(
        createMutationClient({ fetch: (...args) => globalThis.fetch(...args), clock, bundled: BUNDLED_CACHE }),
        { profileId, schema: schema() },
      );
      const rec = createFitnessRecorder({
        store: boot.store,
        profileId,
        ctx,
        source,
        initial: fromRecords({ specimens, tasks, selections }),
        currentEnvironment: () => envHostRef.current?.getState().state.current ?? "everyday",
        timeZone,
        initialUses: loadUses(useRecords),
        onEffects: (effects, step) => {
          void effectsRef.current?.(effects, step)?.catch(() => {});
        },
      });
      unsubscribe = rec.subscribe(setEvo);
      recorderRef.current = rec;
      setEvo(rec.getState());
      addMissingNewborns(rec);
      rec.dispatch({ kind: "tick", at: clock.now() });
      let lastMinute = Math.floor(clock.now().getTime() / 60_000);
      stopTick = timerScheduler.every(() => {
        const minute = Math.floor(clock.now().getTime() / 60_000);
        if (minute === lastMinute) return;
        lastMinute = minute;
        rec.dispatch({ kind: "tick", at: clock.now() });
      }, 1000);
      setRecorder(rec);
    })();
    return () => {
      cancelled = true;
      stopTick();
      unsubscribe();
      recorderRef.current = null;
      setRecorder(null);
      setSettingsHost(null);
    };
  }, [boot, profileId, clock, random, timeZone, addMissingNewborns]);

  // Apps that arrive after boot (saved apps, births) get their First draft Specimen.
  useEffect(() => {
    if (recorder) addMissingNewborns(recorder);
  }, [recorder, installedApps, addMissingNewborns]);

  // The Featured_Apps follow the uses and the installed apps.
  useEffect(() => {
    envHost?.refresh();
  }, [envHost, recorder, installedApps, evo.openTasks]);

  // App_Window_Events: a window of a known species opened or closed.
  useEffect(() => {
    if (!recorder) return;
    const current = new Map<string, string>();
    for (const win of state.windows) {
      if (win.kind !== "app") continue;
      const species =
        recorder.getState().specimens.find((s) => s.id === win.id)?.species ??
        installedApps.find((a) => a.id === win.id)?.species;
      if (species) current.set(win.id, species);
    }
    const previous = openedSpecies.current;
    openedSpecies.current = current;
    for (const [id, species] of current) {
      if (!previous.has(id)) recorder.recordWindow({ action: "opened", genomeId: id, species, at: clock.now() });
    }
    for (const [id, species] of previous) {
      if (!current.has(id)) recorder.recordWindow({ action: "closed", genomeId: id, species, at: clock.now() });
    }
  }, [state.windows, recorder, installedApps, clock]);

  // Mitosis: the overlay is on screen once `mitosis` is set; play it, then release the effect.
  useEffect(() => {
    if (!mitosis) return;
    const overlay = overlayRef.current;
    const finish = (): void => {
      mitosis.resolve();
      setMitosis(null);
    };
    if (!overlay) {
      finish();
      return;
    }
    void animateMitosis(overlay, { durationMs: currentMotionDurationMs() }).then(finish, finish);
  }, [mitosis]);

  const evolutionHost = useMemo<EvolutionEffectsHost>(
    () => ({
      t: tLive,
      now: () => clock.now(),
      dispatchWindow: dispatch,
      dispatchEvolution: (input) => recorderRef.current?.dispatch(input),
      notify: (n) => setNotifications((c) => list.add(c, n)),
      playMitosis: (incumbentId) =>
        new Promise<void>((resolve) => {
          const win = windowStateRef.current.windows.find((w) => w.id === incumbentId);
          if (!win) {
            resolve();
            return;
          }
          setMitosis({ rect: { left: win.x, top: win.y, width: win.width, height: win.height }, resolve });
        }),
      playExtinction: (windowId) => {
        const escaped = windowId.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
        const el = workAreaRef.current?.querySelector<HTMLElement>(`[data-window-id="${escaped}"]`) ?? null;
        if (!el) return Promise.resolve();
        const target = globalThis.document?.querySelector<HTMLElement>("[data-fossil-record-tile]") ?? null;
        return animateExtinction(el, target);
      },
      showBanner: (hypothesis) => {
        setBanner(hypothesis);
        if (hypothesis !== null) setEarlyResult(null);
      },
      showEarlyResult: setEarlyResult,
    }),
    [clock, dispatch, workAreaRef],
  );
  const effectsHandler = useMemo(() => createEvolutionEffects(evolutionHost), [evolutionHost]);
  effectsRef.current = effectsHandler;

  useEffect(() => {
    if (!boot) return;
    return startNewsFeeder({
      newsClient: () => fetchNews(),
      feed: boot.feed,
      store: boot.store,
      profileId,
      bundled: BUNDLED_NEWS,
    });
  }, [boot]);

  // Live_Phone: a merge that brings new apps adds their Dock tiles; one that changes an
  // Internal_Collection remounts the desktop with the same windows (Requirements 16.1 to 16.3).
  const windowsRef = useRef(state.windows);
  windowsRef.current = state.windows;
  const notificationsRef = useRef(notifications);
  notificationsRef.current = notifications;
  const remountingRef = useRef(false);
  undoArrivedRef.current = (appId) => {
    setInstalledApps((current) => current.filter((a) => a.id !== appId));
    void store?.remove(profileId, APPS_COLLECTION, appId).catch(() => {});
  };
  const handleMerged = useCallback(
    (changes: readonly MergeChange[]): void => {
      if (remountingRef.current) return;
      const arrived: list.ShellNotification[] = [];
      for (const change of changes) {
        if (change.collection !== APPS_COLLECTION || change.op !== "put" || !change.record) continue;
        if (installedRef.current.some((a) => a.id === change.id)) continue;
        const parsed = parseAppGenome(change.record);
        if (!parsed.ok) continue;
        const g = parsed.value;
        const app: InstalledApp = { id: g.id, species: g.species, gen: g.gen, born: new Date(g.born), genome: g };
        setInstalledApps((current) => (current.some((c) => c.id === app.id) ? current : [...current, app]));
        arrived.push({
          id: `${ARRIVED_PREFIX}${g.id}`,
          title: t("sync.app-arrived.title", { title: appTitle(g.species) }),
          reason: t("sync.app-arrived.reason"),
          undo: () => undoArrivedRef.current(g.id),
        });
      }
      const nextNotifications = arrived.reduce((acc, n) => list.add(acc, n), notificationsRef.current);
      if (arrived.length > 0) setNotifications(nextNotifications);
      if (onRemount && changes.some((c) => INTERNAL_COLLECTIONS.includes(c.collection))) {
        remountingRef.current = true;
        onRemount({
          windows: windowsRef.current.map((w) => ({
            id: w.id,
            kind: w.kind,
            width: w.width,
            fullHeight: w.id === "settings" || w.id === "visual-dna" || w.id === "evolution-lab",
            state: w.state,
            restoreRect: w.restoreRect !== null,
          })),
          notifications: nextNotifications,
        });
      }
    },
    [t, store, profileId, onRemount],
  );
  const mergedRef = useRef(handleMerged);
  mergedRef.current = handleMerged;
  const adoptedRef = useRef(onAdopted);
  adoptedRef.current = onAdopted;
  const unpairedRef = useRef(onUnpaired);
  unpairedRef.current = onUnpaired;
  const pairingHost = useMemo(
    () =>
      device && rawBoot
        ? createPairingHost({
            device,
            store: rawBoot.store,
            journaled,
            profileId,
            clock,
            onMerged: (changes) => mergedRef.current(changes),
            onAdopted: (id) => adoptedRef.current?.(id),
            onUnpaired: (id) => unpairedRef.current?.(id),
          })
        : null,
    [device, rawBoot, journaled, profileId, clock],
  );
  useEffect(() => {
    if (!pairingHost || !weekReady) return;
    void pairingHost.resume();
    return () => pairingHost.stop();
  }, [pairingHost, weekReady]);
  // The windows of the previous mount come back once, after the hosts exist.
  useEffect(() => {
    if (!carry) return;
    for (const w of carry.windows) {
      dispatch({ type: "open", id: w.id, kind: w.kind, width: w.width, fullHeight: w.fullHeight });
      const wasState = w.state ?? "normal";
      if (wasState === "maximized" || (wasState === "minimized" && w.restoreRect)) {
        dispatch({ type: "toggleMaximize", id: w.id });
      }
      if (wasState === "minimized") dispatch({ type: "minimize", id: w.id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const growRef = useRef<(record: StoreRecord) => Promise<string | null>>(async () => "piece.grow.failed.offline");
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
      profileId,
      clock,
      scheduler: timerScheduler,
      t: tLive,
      installedIds: () => [
        ...new Set([
          ...weekSpecimenIdsRef.current,
          ...currentEvo().specimens.map((s) => s.id),
          ...installedRef.current.map((a) => a.id),
        ]),
      ],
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
      addApp: (app) => {
        setInstalledApps((current) => (current.some((c) => c.id === app.id) ? current : [...current, app]));
        recorderRef.current?.dispatch({
          kind: "addNewborn",
          genome: app.genome,
          nickname: t("evolution.first-nickname"),
          at: clock.now(),
        });
      },
      removeApp: (id) => {
        setInstalledApps((current) => current.filter((a) => a.id !== id));
        recorderRef.current?.dispatch({ kind: "removeNewborn", genomeId: id });
      },
      notify,
      grow: (record) => growRef.current(record),
    });
  }, [store, profileId, clock, dispatch, currentEvo]);

  const handleRequest = useCallback(
    (event: RequestEvent) => (onRequest ?? birthHandler ?? noop)(event),
    [onRequest, birthHandler],
  );

  const openApp = useCallback(
    (id: string) => dispatch({ type: "open", id, kind: "app" }),
    [dispatch],
  );
  const openPlaceholder = useCallback(
    (feature: PlaceholderFeature) => {
      // Both tiles open the one lab window; the Fossil_Record_Tile scrolls to the fossils.
      const apps = installedRef.current;
      const focused = windowStateRef.current.focusedId;
      const focusedSpecies =
        evoRef.current.specimens.find((s) => s.id === focused)?.species ??
        apps.find((a) => a.id === focused)?.species;
      if (feature === "visual-dna") {
        dispatch({ type: "open", id: "visual-dna", kind: "placeholder", width: 880, fullHeight: true });
        return;
      }
      if (feature === "settings") {
        dispatch({ type: "open", id: "settings", kind: "placeholder", width: WINDOW_WIDTHS.settings, fullHeight: true });
        return;
      }
      setLabSpecies(focusedSpecies ?? apps[0]?.species ?? "");
      setLabScroll(feature === "fossil-record" ? { nonce: Date.now(), to: "fossils" } : null);
      dispatch({ type: "open", id: "evolution-lab", kind: "placeholder", width: 880, fullHeight: true });
    },
    [dispatch],
  );
  /** Opens the Evolution lab scrolled to the unborn species. */
  const openUnborn = useCallback((): void => {
    const apps = installedRef.current;
    const focused = windowStateRef.current.focusedId;
    const focusedSpecies =
      evoRef.current.specimens.find((s) => s.id === focused)?.species ?? apps.find((a) => a.id === focused)?.species;
    setLabSpecies(focusedSpecies ?? apps[0]?.species ?? "");
    setLabScroll({ nonce: Date.now(), to: "unborn" });
    dispatch({ type: "open", id: "evolution-lab", kind: "placeholder", width: 880, fullHeight: true });
  }, [dispatch]);
  /** Opens, or focuses, one of the three system windows. */
  const openSystemWindow = useCallback(
    (id: SystemWindow): void =>
      dispatch({ type: "open", id, kind: "placeholder", width: WINDOW_WIDTHS[id], fullHeight: id === "settings" }),
    [dispatch],
  );
  const labDispatch = useCallback(
    (input: Parameters<FitnessRecorder["dispatch"]>[0]): void => {
      recorderRef.current?.dispatch(input);
    },
    [],
  );
  const [hybridRecords, setHybridRecords] = useState<readonly HybridRecordLike[]>([]);
  useEffect(() => {
    if (!store) return;
    let live = true;
    const load = (): void => {
      store
        .read(profileId, HYBRIDS_COLLECTION)
        .then((records) => {
          if (live) setHybridRecords(records as unknown as readonly HybridRecordLike[]);
        })
        .catch(() => {});
    };
    load();
    const off = store.subscribe(profileId, HYBRIDS_COLLECTION, load);
    return () => {
      live = false;
      off();
    };
  }, [store, profileId]);
  const hybridHandles = useRef<{ notificationId: string; handle: HybridHandle }[]>([]);
  const onBornHybrid = useCallback(
    (proposal: HybridProposal): void => {
      if (!store) return;
      const notificationId = `hybrid-${proposal.hybrid.id}`;
      void bornHybrid(proposal, {
        store,
        profileId,
        clock,
        evolve: (input) => recorderRef.current?.dispatch(input),
        // `bornHybrid` feeds the engine itself, so these only touch the Dock.
        addApp: (app) => setInstalledApps((current) => (current.some((c) => c.id === app.id) ? current : [...current, app])),
        removeApp: (id) => setInstalledApps((current) => current.filter((a) => a.id !== id)),
        openWindow: (id) => dispatch({ type: "open", id, kind: "app" }),
        closeWindow: (id) => dispatch({ type: "close", id }),
        notify: (n) => setNotifications((c) => list.add(c, n)),
        t: tLive,
        specimenCount: (species) => currentEvo().specimens.filter((s) => s.species === species).length,
      }).then((handle) => {
        hybridHandles.current.push({ notificationId, handle });
      });
    },
    [store, profileId, clock, dispatch, currentEvo],
  );
  const chatClient = useMemo(() => createChatClient({ fetch: (...args) => globalThis.fetch(...args) }), []);
  const pieceClient = useMemo(
    () => createPieceClient({ fetch: (...args) => globalThis.fetch(...args), bundled: BUNDLED_CACHE }),
    [],
  );
  const onGrow = useCallback(
    async (record: StoreRecord): Promise<string | null> => {
      if (!store) return "piece.grow.failed.offline";
      const result = await growUnborn(record, {
        store,
        profileId,
        clock,
        client: pieceClient,
        specimens: () => currentEvo().specimens,
        evolve: (input) => recorderRef.current?.dispatch(input),
        addApp: (app) => setInstalledApps((current) => (current.some((c) => c.id === app.id) ? current : [...current, app])),
        removeApp: (id) => setInstalledApps((current) => current.filter((a) => a.id !== id)),
        openWindow: (id) => dispatch({ type: "open", id, kind: "app" }),
        closeWindow: (id) => dispatch({ type: "close", id }),
        notify: (n) => setNotifications((c) => list.add(c, n)),
        t: tLive,
      });
      return result.ok ? null : result.reasonKey;
    },
    [store, profileId, clock, pieceClient, currentEvo, dispatch],
  );
  growRef.current = onGrow;
  // The Undo of a Hybrid is withdrawn once it can no longer be taken back whole.
  useEffect(() => {
    const spent = hybridHandles.current.filter((h) => !h.handle.canUndo());
    if (spent.length === 0) return;
    hybridHandles.current = hybridHandles.current.filter((h) => h.handle.canUndo());
    const ids = new Set(spent.map((h) => h.notificationId));
    setNotifications((c) =>
      c.map((n) => {
        if (!ids.has(n.id) || !n.undo) return n;
        const { undo: _undo, ...rest } = n;
        return rest;
      }),
    );
  }, [evo]);
  const onLock = useCallback(
    (genomeId: string, path: string): void => {
      // The recorder persists the changed Incumbent through its diff.
      labDispatch({ kind: "lockGene", genomeId, path });
      setNotifications((c) =>
        list.add(c, {
          id: `lock-${genomeId}-${path}`,
          title: t("evolution.lock.title"),
          reason: t("evolution.lock.reason", { path }),
          undo: () => labDispatch({ kind: "unlockGene", genomeId, path }),
        }),
      );
    },
    [labDispatch],
  );
  const [tourNeedsApp, setTourNeedsApp] = useState(false);
  const [mutateFocus, setMutateFocus] = useState<string | null>(null);
  const tourAsk = useCallback((): void => {
    tour?.dispatch("stepPressed");
    openLauncher();
  }, [tour, openLauncher]);
  const tourMutate = useCallback((): void => {
    tour?.dispatch("stepPressed");
    const current = currentEvo();
    const schema = store
      ? store.listCollections(profileId).filter((c) => !INTERNAL_COLLECTIONS.includes(c.name))
      : [];
    const target = mutateReadyApp(installedRef.current, current, BUNDLED_MUTATIONS, { schema, now: clock.now() });
    const app = target === null ? undefined : installedRef.current.find((a) => a.id === target);
    const windowId = app ? (incumbentOf(current, app.species)?.id ?? app.id) : null;
    if (windowId === null) {
      setTourNeedsApp(true);
      openLauncher();
      return;
    }
    setTourNeedsApp(false);
    dispatch({ type: "open", id: windowId, kind: "app" });
    setMutateFocus(windowId);
  }, [tour, currentEvo, store, profileId, clock, dispatch, openLauncher]);
  const tourVisual = useCallback((): void => {
    tour?.dispatch("stepPressed");
    openPlaceholder("visual-dna");
  }, [tour, openPlaceholder]);
  // Moves focus to the target window's "Mutate now" control once it is on screen.
  useEffect(() => {
    if (mutateFocus === null) return;
    const escaped = mutateFocus.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
    const area = workAreaRef.current;
    if (!area) return;
    const selector = `[data-window-id="${escaped}"] [data-testid="mutate-now"]`;
    const tryFocus = (): boolean => {
      const button = area.querySelector<HTMLElement>(selector);
      if (!button) return false;
      button.focus();
      setMutateFocus(null);
      return true;
    };
    if (tryFocus()) return;
    // The window's content can arrive after the window: wait for the control to appear.
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => {
      if (tryFocus()) observer.disconnect();
    });
    observer.observe(area, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [mutateFocus, workAreaRef]);
  const installedOrder = useMemo(() => [...new Set(installedApps.map((a) => a.species))], [installedApps]);
  const weekRecovered = formatTimeRecovered(
    timeRecovered(evo, { since: weekStart(clock.now()) }),
    workWidth < 640,
    t,
  );
  /** A tile opens the Turn window of a background Trial, both versions of a Live_Trial, or the Incumbent. */
  const openTile = useCallback(
    (id: string) => {
      const current = currentEvo();
      const specimen = current.specimens.find((s) => s.id === id);
      const trial = specimen ? runningTrial(current, specimen.species) : undefined;
      if (trial?.mode === "live") {
        openApp(trial.incumbentId);
        openApp(trial.candidateId);
        dispatch({ type: "sideBySide", a: trial.incumbentId, b: trial.candidateId });
        return;
      }
      if (trial && specimen) {
        openApp(turnOf(current, specimen.species) ?? id);
        return;
      }
      openApp(id);
    },
    [currentEvo, openApp, dispatch],
  );
  const environmentView = useEnvironmentView(envHost);
  const rawDockApps = useMemo<DockApp[]>(() => {
    const seen = new Set<string>();
    const tiles: DockApp[] = [];
    for (const app of installedApps) {
      if (seen.has(app.species)) continue;
      seen.add(app.species);
      if (!evo.specimens.some((s) => s.species === app.species)) {
        tiles.push({ id: app.id, species: app.species, accent: genomeAccent(app.genome) });
        continue;
      }
      const incumbent = incumbentOf(evo, app.species);
      if (incumbent) {
        const genome = installedApps.find((a) => a.id === incumbent.id)?.genome ?? app.genome;
        tiles.push({ id: incumbent.id, species: incumbent.species, accent: genomeAccent(genome) });
      }
    }
    return tiles;
  }, [installedApps, evo]);
  const featuredSpecies = environmentView?.featured ?? NO_SPECIES;
  const settings = useSettings(settingsHost);
  const dockApps = useMemo(() => orderDockTiles(rawDockApps, featuredSpecies), [rawDockApps, featuredSpecies]);
  // Desktop_Icons: one per Dock user app, in Dock_Order (no system tiles).
  const iconSpecies = useMemo(() => dockApps.map((tile) => tile.species), [dockApps]);
  const iconLayout = useIconLayout({
    store,
    profileId,
    species: iconSpecies,
    work: state.work,
    ready: store !== null && recorder !== null,
  });
  const desktopIcons = useMemo<DesktopIconInfo[]>(
    () =>
      dockApps.map((tile) => ({
        species: tile.species,
        title: appTitle(tile.species),
        ...(tile.accent ? { accent: tile.accent } : {}),
        ...(featuredSpecies.includes(tile.species) ? { featured: true } : {}),
      })),
    [dockApps, featuredSpecies],
  );
  const openIcon = useCallback(
    (species: string) => {
      const tile = dockApps.find((a) => a.species === species);
      if (tile) openTile(tile.id);
    },
    [dockApps, openTile],
  );
  const launcherApps = useMemo(
    () => dockApps.map((tile) => ({ id: tile.id, species: tile.species, title: appTitle(tile.species) })),
    [dockApps],
  );
  const [launcherUnborn, setLauncherUnborn] = useState<readonly { id: string; request: string }[]>([]);
  useEffect(() => {
    if (!store) return;
    let live = true;
    const load = (): void => {
      store
        .read(profileId, UNBORN_COLLECTION)
        .then((records) => {
          if (!live) return;
          setLauncherUnborn(
            records.flatMap((r) => (typeof r["request"] === "string" ? [{ id: r.id, request: r["request"] }] : [])),
          );
        })
        .catch(() => {});
    };
    load();
    const off = store.subscribe(profileId, UNBORN_COLLECTION, load);
    return () => {
      live = false;
      off();
    };
  }, [store, profileId]);
  // Cmd+K / Ctrl+K opens the Launcher; pressed again while open it focuses the field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openLauncher();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openLauncher]);
  /** The options the core memory planners read, fresh for each load. */
  const memoryOptions = useCallback(
    (): MemoryOptions => ({ now: clock.now(), timeZone, shipped: SHIPPED_GENERATIONS, t: tLive }),
    [clock, timeZone],
  );
  const memoryActions = useMemo(
    () =>
      store && recorder && lookHost && envHost
        ? createMemoryActions({
            store,
            profileId,
            recorder,
            lookHost,
            envHost,
            options: memoryOptions,
            t: tLive,
            notify: (n) => setNotifications((c) => list.add(c, n)),
          })
        : null,
    [store, profileId, recorder, lookHost, envHost, memoryOptions],
  );
  const openAppIds = useMemo(() => {
    const ids = new Set<string>();
    for (const w of state.windows) {
      if (w.kind !== "app") continue;
      ids.add(w.id);
      const trial = evo.specimens.find((s) => s.id === w.id)?.trial;
      if (trial) ids.add(trial.incumbentId);
    }
    return ids;
  }, [state.windows, evo.specimens]);
  // An app is minimized when its window is; the Dock tile's data-app-tile-id is the same window id.
  const minimizedAppIds = useMemo(() => {
    const ids = new Set<string>();
    for (const w of state.windows) {
      if (w.kind === "app" && w.state === "minimized") ids.add(w.id);
    }
    return ids;
  }, [state.windows]);
  const recordingSink = useCallback(
    (event: SinkEvent): void => {
      recorderRef.current?.recordSink(event);
      sink(event);
    },
    [sink],
  );
  const now = clock.now();

  return (
    <DemoWeekContext.Provider value={demoWeek}>
    <div
      data-demo-week={demoWeek.active ? "true" : "false"}
      data-profile={profileId}
      data-store-ready={store ? "true" : "false"}
      data-sink={sink === noop ? "none" : "set"}
      data-seeded={random ? "true" : "false"}
      className="flex h-dvh flex-col overflow-hidden clay-wallpaper font-ui text-ink"
    >
      <TopBar
        clock={clock}
        t={t}
        startedAt={startedAt}
        timeZone={timeZone}
        locale={locale("clock")}
        timeRecovered={weekRecovered}
        onSearch={openLauncher}
        {...(environmentView ? { environment: environmentView } : {})}
        onPin={(env) => envHost?.pin(env)}
        onUnpin={() => envHost?.unpin()}
      />
      <WorkArea
        areaRef={workAreaRef}
        t={t}
        onPointerDown={(event) => {
          // A press on the empty Work_Area clears the icon selection.
          const target = event.target as HTMLElement;
          if (target.closest("[data-icon-species]")) return;
          if (target === event.currentTarget || target.closest("[data-desktop-icons]")) iconLayout.select(null);
        }}
      >
        <DesktopIcons
          icons={desktopIcons}
          displayed={iconLayout.displayed}
          grid={iconLayout.grid}
          selected={iconLayout.selected}
          t={t}
          onSelect={iconLayout.select}
          onOpen={openIcon}
          onDrop={iconLayout.drop}
        />
        {state.windows.map((win) => {
          const installed = installedApps.find((a) => a.id === win.id);
          const specimen = evo.specimens.find((s) => s.id === win.id);
          const specimenGenome = specimen?.genome;
          const app: InstalledApp | undefined =
            installed || specimen
              ? {
                  id: win.id,
                  species: installed?.species ?? specimen?.species ?? win.id,
                  gen: installed?.gen ?? specimenGenome?.gen,
                  born: installed?.born ?? (specimenGenome ? new Date(specimenGenome.born) : undefined),
                  genome: specimenGenome ?? installed?.genome,
                  survivalReason: installed?.survivalReason,
                }
              : undefined;
          const view = views.get(win.id);
          const isApp = win.kind === "app";
          const trial = specimen ? runningTrial(evo, specimen.species) : undefined;
          const liveTrial = trial?.mode === "live" && specimen ? trial : undefined;
          const isTurn = liveTrial ? turnOf(evo, specimen!.species) === win.id : true;
          const availability: MutateNowAvailability = evo.pendingAsk[specimen?.species ?? ""]
            ? "pending"
            : trial
              ? "trial"
              : "ready";
          const latestSurvived = specimen
            ? [...evo.selections].reverse().find((s) => s.survivorId === win.id)
            : undefined;
          const bornInput = view?.state.phase === "born" ? revealedGenome(view.state.genome, view.state.revealed) : undefined;
          const genomeInput = view ? bornInput : app?.genome;
          const title = view
            ? view.state.phase === "born"
              ? appTitle(view.state.genome.species)
              : (view.growing ?? t("birth.forming.title"))
            : isApp
              ? appTitle(app?.species ?? win.id)
              : win.id === "visual-dna"
                ? t("visual.title")
                : isSystemWindow(win.id)
                  ? t(`${win.id}.title`)
                  : t(`placeholder.${win.id}.title`);
          const species = specimen?.species ?? app?.species;
          const label =
            !view && isApp && app?.gen !== undefined && app.born
              ? generationLabel({
                  gen: app.gen,
                  born: app.born,
                  now,
                  t,
                  locale: locale(),
                  simulated: demoWeek.active && isSimulatedSpecimen(demoWeek.seed, win.id),
                })
              : undefined;
          return (
            <WindowFrame
              key={win.id}
              window={win}
              title={title}
              generationLabel={label}
              accent={isApp && !view ? genomeAccent(genomeInput) : undefined}
              survivalReason={isApp && !view ? (latestSurvived?.sentence ?? app?.survivalReason) : undefined}
              footerUndo={
                dismissedResult && earlyResult === null && win.id === dismissedResult.selection.survivorId
                  ? () => {
                      const undo = dismissedResult.onUndo;
                      setDismissedResult(null);
                      undo();
                    }
                  : undefined
              }
              titleActions={
                isApp && !view && species ? (
                  <>
                    {specimen && recorder && (specimen.status === "alive" || specimen.status === "on trial") ? (
                      <MutateNowButton
                        t={t}
                        availability={availability}
                        onPress={() => recorder.dispatch({ kind: "requestMutation", species: specimen.species, mode: "live" })}
                      />
                    ) : null}
                    {settingsHost ? (
                      <WindowMenu
                        title={title}
                        species={species}
                        override={settings.appModes[species] ?? null}
                        t={t}
                        onPick={settingsHost.setAppMode}
                        windowState={win.state}
                        onToggleMaximize={() => dispatch({ type: "toggleMaximize", id: win.id })}
                      />
                    ) : null}
                  </>
                ) : undefined
              }
              trialLine={
                liveTrial ? (
                  <>
                    <TrialMeter t={t} locale={locale()} state={evo} trial={liveTrial} genomeId={win.id} />
                    {isTurn ? null : <p className="font-ui text-[0.8125rem] text-muted">{t("evolution.live.next-turn")}</p>}
                  </>
                ) : undefined
              }
              inertContent={!isTurn}
              focused={state.focusedId === win.id}
              t={t}
              onFocus={() => dispatch({ type: "focus", id: win.id })}
              onClose={() => dispatch({ type: "close", id: win.id })}
              windowState={win.state}
              onMinimize={() => void minimize(win.id)}
              onToggleMaximize={() => dispatch({ type: "toggleMaximize", id: win.id })}
              onMoveStart={(event) => startMove(win.id, event)}
              onResizeStart={(event) => startResize(win.id, event)}
            >
              {!isApp && win.id === "evolution-lab" && store ? (
                <EvolutionLab
                  key={labScroll?.nonce ?? 0}
                  t={t}
                  locale={locale()}
                  state={evo}
                  species={labSpecies}
                  installedOrder={installedOrder}
                  now={() => clock.now()}
                  store={store}
                  profileId={profileId}
                  {...(labScroll ? { scrollTo: labScroll.to } : {})}
                  onRevive={(genomeId) => labDispatch({ kind: "revive", genomeId, at: clock.now() })}
                  onRevert={(species) => labDispatch({ kind: "revert", species, at: clock.now() })}
                  onLock={onLock}
                  onStop={(species) => labDispatch({ kind: "stopTrial", species, at: clock.now() })}
                  onRequest={handleRequest}
                  onOpenVisualDna={() => openPlaceholder("visual-dna")}
                  hybrids={hybridRecords}
                  schemas={store ? store.listCollections(profileId).filter((c) => !INTERNAL_COLLECTIONS.includes(c.name)) : []}
                  drawSeed={drawEdgeSeed}
                  onBornHybrid={onBornHybrid}
                  onGrow={onGrow}
                />
              ) : !isApp && win.id === "visual-dna" && lookHost ? (
                <VisualDnaWindow host={lookHost} t={t} locale={locale()} narrow={workWidth < 640} />
              ) : !isApp && win.id === "settings" && settingsHost && envHost ? (
                <SettingsWindow
                  t={t}
                  locale={locale()}
                  timeZone={timeZone}
                  settingsHost={settingsHost}
                  environmentHost={envHost}
                  calendar={{
                    clock,
                    timeZone,
                    t,
                    notify: (n) => setNotifications((c) => list.add(c, n)),
                  }}
                  profileId={profileId}
                  hasOwnProfile={hasOwnProfile}
                  onStartOwn={onStartOwn}
                  onBackToDemo={onBackToDemo}
                  onOpenOwn={onOpenOwn}
                  onOpenMemory={() => openSystemWindow("memory")}
                  onOpenShare={() => openSystemWindow("share")}
                  {...(tour ? { onShowTour: () => tour.dispatch("reopened") } : {})}
                  {...(pairingHost ? { pairingHost } : {})}
                />
              ) : !isApp && win.id === "memory" && store && memoryActions && lookHost ? (
                <MemoryWindow
                  t={t}
                  locale={locale()}
                  store={store}
                  profileId={profileId}
                  actions={memoryActions}
                  options={memoryOptions}
                  appTitle={appTitle}
                  lookHost={lookHost}
                  timeZone={timeZone}
                />
              ) : !isApp && win.id === "share" && store ? (
                <ShareWindow
                  t={t}
                  locale={locale()}
                  state={evo}
                  store={store}
                  profileId={profileId}
                  now={() => clock.now()}
                  timeZone={timeZone}
                />
              ) : !isApp ? (
                <p className="p-6 text-[0.9375rem] text-muted">{t("placeholder.body")}</p>
              ) : view && genomeInput === undefined ? (
                <BirthPanel view={view} t={t} />
              ) : genomeInput !== undefined && store ? (
                <GenomeRenderer
                  input={genomeInput}
                  store={store}
                  profileId={profileId}
                  clock={clock}
                  random={random}
                  mode={effectiveMode(settings, species ?? win.id)}
                  visible={win.state !== "minimized"}
                  sink={recordingSink}
                  notify={(n) => setNotifications((c) => list.add(c, n))}
                />
              ) : null}
            </WindowFrame>
          );
        })}
        {mitosis ? (
          <div
            className="pointer-events-none absolute"
            style={{ ...mitosis.rect, zIndex: 100_000 }}
          >
            <MitosisOverlay ref={overlayRef} />
          </div>
        ) : null}
        {banner !== null || earlyResult !== null ? (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col items-center gap-3 px-3"
            style={{ zIndex: 100_000 }}
          >
            {banner !== null ? (
              <div className="pointer-events-auto w-full max-w-md">
                <LiveTrialBanner t={t} hypothesis={banner} />
              </div>
            ) : null}
            {earlyResult !== null ? (
              <div className="pointer-events-auto w-full max-w-md">
                <EarlyResultCard
                  t={t}
                  locale={locale()}
                  selection={earlyResult.selection}
                  versions={earlyResult.versions}
                  onUndo={earlyResult.onUndo}
                  onClose={dismissEarlyResult}
                />
              </div>
            ) : null}
          </div>
        ) : null}
        {pairRequest && pairingHost ? (
          <JoinConfirmation
            t={t}
            onConfirm={() => {
              void pairingHost.join(pairRequest).finally(() => onPairRequestDone?.());
            }}
            onDismiss={() => onPairRequestDone?.()}
          />
        ) : null}
        {tour?.visible ? (
          <JudgeTourCard
            onAsk={tourAsk}
            onMutate={tourMutate}
            onVisual={tourVisual}
            onDismiss={() => tour.dispatch("dismissed")}
            needsApp={tourNeedsApp}
          />
        ) : null}
        <NotificationCenter
          notifications={notifications}
          onDismiss={(id) => setNotifications((current) => list.dismiss(current, id))}
          onUndo={(id) => setNotifications((current) => list.undo(current, id))}
        />
      </WorkArea>
      <div aria-hidden="true" className="h-(--clay-dock-reserve) shrink-0" />
      {launcherOpen ? (
        <Launcher
          clock={clock}
          apps={launcherApps}
          unborn={launcherUnborn}
          openApp={openTile}
          openUnborn={openUnborn}
          onRequest={handleRequest}
          lookHost={lookHost ?? NO_LOOK_HOST}
          chat={{ client: chatClient, profileId }}
          onClose={closeLauncher}
        />
      ) : null}
      <Dock
        apps={dockApps}
        openAppIds={openAppIds}
        minimizedAppIds={minimizedAppIds}
        t={t}
        onOpenApp={openTile}
        onNewApp={openLauncher}
        onOpenPlaceholder={openPlaceholder}
      />
    </div>
    </DemoWeekContext.Provider>
  );
}

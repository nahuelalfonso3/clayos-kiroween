import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { DEMO_PROFILE_ID, createInMemoryStore, createIndexedDbStore } from "../../core/store";
import type { CollectionSchema, DataStore, SystemSourceFeed } from "../../core/store";
import { INTERNAL_COLLECTIONS, parseAppGenome } from "../../core/genome";
import { FITNESS_CONFIG } from "../../core/evolution/fitness-config";
import { createEvolutionState } from "../../core/evolution/engine";
import { fromRecords } from "../../core/evolution/records";
import { incumbentOf, runningTrial, turnOf } from "../../core/evolution/trials";
import type { EngineContext, EvolutionState } from "../../core/evolution/types";
import { createMutationClient } from "../../ai/mutation-client";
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
import { RequestBar, type RequestBarHandle, type RequestEvent } from "../request-bar/RequestBar";
import { createIdbKeyvalBackend } from "../store/idb-keyval-backend";
import { LookSignalSchema, loadLineage, type LookSignal } from "../../core/visual";
import { createVisualClient } from "../../ai/visual-client";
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
/** How long the Early_Result_Card stays before it dismisses itself. */
const EARLY_RESULT_SECONDS = 10;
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
const SPECIMENS_SCHEMA: CollectionSchema = {
  name: "specimens",
  fields: ["kind", "species", "genome", "status", "number", "version", "nickname", "enteredAt", "incumbentSince", "askFrom", "askAfter", "trial", "cause", "diedAt", "pilotMode", "nextSpecimenNumber"],
  systemSource: false,
};
const TASKS_SCHEMA: CollectionSchema = {
  name: "tasks",
  fields: ["genomeId", "species", "startedAt", "durationMs", "steps", "outcome", "undos", "reopened", "searched", "trialId"],
  systemSource: false,
};
const SELECTIONS_SCHEMA: CollectionSchema = {
  name: "selections",
  fields: ["species", "mode", "at", "incumbentId", "candidateId", "survivorId", "fossilId", "incumbentSummary", "candidateSummary", "fitnessMode", "reason", "sentence"],
  systemSource: false,
};
const VISUALS_SCHEMA: CollectionSchema = {
  name: "visuals",
  fields: ["kind", "genome", "genomeId", "origin", "status", "enteredAt", "replacedAt", "cause", "locked", "pattern", "at"],
  systemSource: false,
};
const LOOK_SIGNALS_SCHEMA: CollectionSchema = {
  name: "look-signals",
  fields: ["at", "groundLuminanceDelta", "scaleDelta"],
  systemSource: false,
};
const timerScheduler: Scheduler = {
  every(fn, ms) {
    const handle = globalThis.setInterval(fn, ms);
    return () => globalThis.clearInterval(handle);
  },
};

function defineShellCollections(store: DataStore): void {
  for (const schema of [EXPENSES_COLLECTION, APPS_SCHEMA, UNBORN_SCHEMA, SPECIMENS_SCHEMA, TASKS_SCHEMA, SELECTIONS_SCHEMA, VISUALS_SCHEMA, LOOK_SIGNALS_SCHEMA]) {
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
  const [labScroll, setLabScroll] = useState<{ nonce: number } | null>(null);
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

  const [lookHost, setLookHost] = useState<LookHost | null>(null);
  const lookHostRef = useRef<LookHost | null>(null);
  lookHostRef.current = lookHost;

  // The LookHost: reads the saved look, applies it without a tween, and keeps it saved.
  useEffect(() => {
    if (!boot) return;
    let cancelled = false;
    void (async () => {
      const read = async (name: string): Promise<readonly unknown[]> => {
        try {
          return await boot.store.read(DEMO_PROFILE_ID, name);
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
        profileId: DEMO_PROFILE_ID,
        clock,
        random,
        t,
        root: document.documentElement,
        reducedMotion,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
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
    };
  }, [boot, clock, random]);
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
          return await boot.store.read(DEMO_PROFILE_ID, name);
        } catch {
          return [];
        }
      };
      const [specimens, tasks, selections] = await Promise.all([read("specimens"), read("tasks"), read("selections")]);
      if (cancelled) return;
      const schema = (): CollectionSchema[] =>
        boot.store.listCollections(DEMO_PROFILE_ID).filter((c) => !INTERNAL_COLLECTIONS.includes(c.name));
      const ctx: EngineContext = {
        clock,
        random,
        config: FITNESS_CONFIG,
        runMode: "interactive",
        fitnessMode: "focused",
        get schema() {
          return schema();
        },
        t,
      };
      const source = createDesktopMutationSource(
        createMutationClient({ fetch: (...args) => globalThis.fetch(...args), clock, bundled: BUNDLED_CACHE }),
        { profileId: DEMO_PROFILE_ID, schema: schema() },
      );
      const rec = createFitnessRecorder({
        store: boot.store,
        profileId: DEMO_PROFILE_ID,
        ctx,
        source,
        initial: fromRecords({ specimens, tasks, selections }),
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
    };
  }, [boot, clock, random, addMissingNewborns]);

  // Apps that arrive after boot (saved apps, births) get their First draft Specimen.
  useEffect(() => {
    if (recorder) addMissingNewborns(recorder);
  }, [recorder, installedApps, addMissingNewborns]);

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
      t,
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
      setLabSpecies(focusedSpecies ?? apps[0]?.species ?? "");
      setLabScroll(feature === "fossil-record" ? { nonce: Date.now() } : null);
      dispatch({ type: "open", id: "evolution-lab", kind: "placeholder", width: 880 });
    },
    [dispatch],
  );
  const labDispatch = useCallback(
    (input: Parameters<FitnessRecorder["dispatch"]>[0]): void => {
      recorderRef.current?.dispatch(input);
    },
    [],
  );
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
  const dockApps = useMemo<DockApp[]>(() => {
    const seen = new Set<string>();
    const tiles: DockApp[] = [];
    for (const app of installedApps) {
      if (seen.has(app.species)) continue;
      seen.add(app.species);
      if (!evo.specimens.some((s) => s.species === app.species)) {
        tiles.push({ id: app.id, species: app.species });
        continue;
      }
      const incumbent = incumbentOf(evo, app.species);
      if (incumbent) tiles.push({ id: incumbent.id, species: incumbent.species });
    }
    return tiles;
  }, [installedApps, evo]);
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
  const recordingSink = useCallback(
    (event: SinkEvent): void => {
      recorderRef.current?.recordSink(event);
      sink(event);
    },
    [sink],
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
      <TopBar clock={clock} t={t} startedAt={startedAt} timeRecovered={weekRecovered} />
      <WorkArea areaRef={workAreaRef} t={t}>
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
              : t("birth.forming.title")
            : isApp
              ? appTitle(app?.species ?? win.id)
              : win.id === "visual-dna"
                ? t("visual.title")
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
                specimen && !view && recorder && (specimen.status === "alive" || specimen.status === "on trial") ? (
                  <MutateNowButton
                    t={t}
                    availability={availability}
                    onPress={() => recorder.dispatch({ kind: "requestMutation", species: specimen.species, mode: "live" })}
                  />
                ) : undefined
              }
              trialLine={
                liveTrial ? (
                  <>
                    <TrialMeter t={t} state={evo} trial={liveTrial} genomeId={win.id} />
                    {isTurn ? null : <p className="font-ui text-[13px] text-muted">{t("evolution.live.next-turn")}</p>}
                  </>
                ) : undefined
              }
              inertContent={!isTurn}
              focused={state.focusedId === win.id}
              t={t}
              onFocus={() => dispatch({ type: "focus", id: win.id })}
              onClose={() => dispatch({ type: "close", id: win.id })}
              onMoveStart={(event) => startMove(win.id, event)}
              onResizeStart={(event) => startResize(win.id, event)}
            >
              {!isApp && win.id === "evolution-lab" && store ? (
                <EvolutionLab
                  key={labScroll?.nonce ?? 0}
                  t={t}
                  state={evo}
                  species={labSpecies}
                  installedOrder={installedOrder}
                  now={() => clock.now()}
                  store={store}
                  profileId={DEMO_PROFILE_ID}
                  {...(labScroll ? { scrollTo: "fossils" as const } : {})}
                  onRevive={(genomeId) => labDispatch({ kind: "revive", genomeId, at: clock.now() })}
                  onRevert={(species) => labDispatch({ kind: "revert", species, at: clock.now() })}
                  onLock={onLock}
                  onStop={(species) => labDispatch({ kind: "stopTrial", species, at: clock.now() })}
                  onRequest={handleRequest}
                  onOpenVisualDna={() => openPlaceholder("visual-dna")}
                />
              ) : !isApp && win.id === "visual-dna" && lookHost ? (
                <VisualDnaWindow host={lookHost} t={t} locale="en" narrow={workWidth < 640} />
              ) : !isApp ? (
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
                  sink={recordingSink}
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
                  selection={earlyResult.selection}
                  versions={earlyResult.versions}
                  onUndo={earlyResult.onUndo}
                  onClose={dismissEarlyResult}
                />
              </div>
            ) : null}
          </div>
        ) : null}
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
        apps={dockApps}
        openAppIds={openAppIds}
        t={t}
        onOpenApp={openTile}
        onNewApp={() => requestBar.current?.focus()}
        onOpenPlaceholder={openPlaceholder}
      />
    </div>
  );
}

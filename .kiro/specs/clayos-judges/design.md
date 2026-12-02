# Design Document

## Overview

This spec (Spec 7) finishes ClayOS for judges. It adds the Landing_Page at `/`, the Judge_Tour the first opening of `/os` shows, the installable full-screen PWA (Web_Manifest, ClayOS_Icons, a Service_Worker that caches the App_Shell), the pure Simulation in `src/core/` with the `npm run simulate-week` script that runs the real engines headless and writes the Simulated_Week, the loading of that week into the demo Profile, the Time_Slider that plays it back, and a polish pass of `/`, `/os` and `/os/kit`. Nothing of the demo history is written by hand: the Simulation drives the Spec 4 Evolution_Engine in Compressed_Mode, the Spec 5 Look_Detector and Visual_Lineage, and the Spec 6 Environment_Engine with one Simulated_User's use, and every Selection, Fossil, Extinction, Visual_Generation and Environment_Switch is what those engines decided.

Everything stands on Specs 1 to 6 and reuses their code unchanged:

- **Spec 1 (`clayos-foundation`):** `Clock` (`systemClock`, `fixedClock`, `scriptedClock`), `Random` (`createRandom`); `DataStore`, `createInMemoryStore`, `DEMO_PROFILE_ID`, `createProfile`; `parseAppGenome`/`AppGenomeSchema`, `parseVisualGenome`/`VisualGenomeSchema`, `checkAa`; `toCssVariables`, `cssVariablesToRootRule`, `DEFAULT_VISUAL_GENOME`; `VALIDATION_REGISTRY`/`routeFile` in `scripts/validation-registry.ts`; the core boundary and determinism scans and the custom-cursor scan in `scripts/scans.ts`; the boot-page readers `src/pages/os/_boot-page-html.ts` and the build test `src/pages/os/_index.build.test.ts`.
- **Spec 2 (`clayos-desktop`):** the `Desktop` island, the Work_Area, the `windowReducer`/`useWindowManager`, `Dock` and its `PlaceholderFeature` tiles, `TopBar`, the `NotificationCenter`, `GenomeRenderer`, `createTranslator` over `src/i18n/en.json`, `appTitle`, `generationLabel`, `motion.ts` (GSAP wrappers, the shared reduced-motion `matchMedia`), `applyTheme`.
- **Spec 3 (`clayos-birth`):** the `AiProvider` seam and `FakeAiProvider`, the `Anthropic_Adapter`, `readServerEnv`, the Bundled_Cache (`BUNDLED_CACHE`, `BUNDLED_MUTATIONS`), `DEMO_STORE_SCHEMA`, the Birth_Client with its collision-dedupe (`installedIds`), `scripts/record-cache.ts` and its `--only` groups.
- **Spec 4 (`clayos-evolution`):** the pure engine (`createEvolutionState`, `evolve`, `createEvolutionLoop` with `runScript`), `FITNESS_CONFIG` with its Compressed_Mode, the `MutationSource` interface, `genomeContentKey`, `applyMutation`, `lookupMutationCache`/`MutationCacheEntrySchema`, `toRecords`/`fromRecords`, `lineageGraph`, `latinName`, `DEMO_GENOMES`, the Evolution_Lab (`buildLabModel`, `FamilyTree`, `SpecimenCard`), the extinction motion `animateExtinction`.
- **Spec 5 (`clayos-visual-dna`):** `lookReducer`, `VisualLineage`, `detectLook`, `lookSignalFor`, `VISUAL_EVOLUTION_CONFIG`, `applyGeneChanges`, `acceptVisual`, `stampVisual`, `loadLineage`/`toVisualRecords`, `SHIPPED_GENERATIONS`, `generationsInOrder`.
- **Spec 6 (`clayos-adapt`):** the `Environment_Engine` (`stepEnvironment`, `lookFor`, `learnLook`, `undoSwitch`), `ENVIRONMENT_CONFIG`, `EnvironmentState`/`EnvironmentSwitch`, the `LookHost.wear`, the `Settings_Window`, the `Share_Window` (`weekSummary`, `shareText`, `shareJson`), the `Memory_Window` (`listFacts`), `Device_Record` (`createDeviceRecordStore`, `resolveActiveProfile`), the `Own_Profile` machinery, `ProfileDesktop`, `SHELL_COLLECTIONS`/`INTERNAL_COLLECTIONS`. Spec 6 is still being implemented in another session, so this spec relies on those documented interfaces, not on their code being complete.

Six commitments shape the design:

1. **The simulation is pure and replayable.** Every Simulation module lives in `src/core/` and reads time only from the injected `scriptedClock`, randomness only from the seeded `Random`, and proposals only through a `Simulation_Mutation_Source` that answers from the Mutation_Cache. No DOM, no `fetch`, no browser storage, so the Spec 1 scans keep it framework-free and Node runs it with no browser globals. The same seed, config, genomes and cache always write the same bytes (Property 1).
2. **No outcome is written by hand.** The Simulation_Config describes only what the Simulated_User does. The engines decide every Selection, Fossil, Extinction, Visual_Generation and Environment_Switch, and the Simulate_Week_Script fails rather than editing a week that misses the Week_Minimums.
3. **The demo path never needs the network.** The Service_Worker caches the App_Shell and the `/os` JavaScript carries the Bundled_Cache and the Simulated_Week, so the three wow moments work from the device alone. The Week_Incumbents join the Demo_Path_Genomes so "Mutate now" works on them too.
4. **The tour is a pure function with device-level memory.** A small reducer on the Tour_Record and a Tour_Action decides whether the Judge_Tour_Card is visible, so dismissal survives reloads and profile switches and only a `reopened` action brings it back (Property 2).
5. **Everything from the simulated week is labeled.** Every surface that shows the demo history carries the Simulated_Label while the demo Profile is active, in the words of `voice.md`.
6. **The PWA uses platform features and one tiny library.** The Web_Manifest and icon links are build-time endpoints and static artwork; the Phone_QR is drawn with a zero-dependency QR encoder (`uqr`); the Service_Worker is a hand-written file with a precache list generated by a small Astro integration. No heavy PWA plugin.

### Research summary and decisions

Checked against the installed packages, the current code and current docs while writing this design (`tech.md`).

- **PWA installability and full-screen.** A Web_Manifest with `display: "fullscreen"` and `display_override: ["fullscreen", "standalone"]` opens an installed PWA with no browser chrome; iOS ignores the manifest `display` and needs the `apple-mobile-web-app-capable` (and `-status-bar-style`) meta tags and an `apple-touch-icon` link to launch chrome-free from the home screen. Chromium's install criteria need a manifest with a name/`short_name`, a 192px and a 512px icon, a `start_url` inside `scope`, a `display` other than `browser`, and a registered service worker with a fetch handler. ([web.dev: Add a web app manifest](https://web.dev/articles/add-manifest), [MDN: Making PWAs installable](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)) Content was rephrased for compliance with licensing restrictions.
- **`beforeinstallprompt`.** Chromium fires `beforeinstallprompt` on a page that meets the criteria; the handler calls `preventDefault`, keeps the event, and later calls `event.prompt()` from a user gesture. Safari and Firefox never fire it, so the Install_Control falls back to written Install_Instructions. The `appinstalled` event and the `(display-mode: standalone)` / `fullscreen` media queries report an installed or launched app. ([MDN: beforeinstallprompt](https://developer.mozilla.org/en-US/docs/Web/API/BeforeInstallPromptEvent)) Content was rephrased for compliance with licensing restrictions.
- **Service worker scope and precaching.** A service worker served from the site root controls the whole origin (`scope: "/"`). The App_Shell list must name the hashed asset files the build emits, which are known only after the build. A small Astro integration runs on `astro:build:done`, walks the emitted output directory, and writes the file list and a build-derived cache name into `sw.js` before the Vercel adapter copies the output to `.vercel/output/static/`. The adapter's own copy integration runs its `astro:build:done` after the user integrations, so writing into `config.outDir` reaches `.vercel/output/static/sw.js`. ([MDN: Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)) Content was rephrased for compliance with licensing restrictions.
- **QR at build time, no network.** `uqr` (`unjs/uqr`, zero dependency, ES module) encodes a string to a 2D boolean grid and renders inline SVG with `renderSVG`; it runs in Node at build time, so the Phone_QR is inlined into the Landing_Page with no request at build time or in the browser. We draw our own SVG from `encode(...)` so the modules use CSS variables for color and we control the quiet zone. ([uqr README](https://github.com/unjs/uqr/blob/main/README.md))
- **The manifest and icon links as static endpoints.** `src/pages/manifest.webmanifest.ts` with `prerender = true` returns the manifest JSON built from `DEFAULT_VISUAL_GENOME`, so the Vercel build emits `manifest.webmanifest` at the root and the build test can read it. The icons are the project's own SVG in `public/` plus PNGs generated by a committed script; `public/` files are copied to the build output automatically.
- **The build already targets Vercel with `output: "static"`.** The `/` and `/os` pages prerender to HTML, `/api/*` stay on-demand, and the existing build test reads pages from `.vercel/output/static/`. This spec extends that test rather than adding a second build.
- **Determinism of the week.** `Intl.DateTimeFormat` with an explicit `timeZone` is deterministic, which `detectLook` and `local-time.ts` already rely on. The Simulation runs from a fixed Monday 00:00 start instant in a fixed Simulation_Time_Zone and never reads the wall clock, so two runs on different days write the same bytes (Requirement 10.6).

Decisions taken where the inputs leave a gap (open to change on review). These restate the requirements' introduction decisions as design choices:

- **One Simulated_User per run.** The Simulation_Config holds one script of behavior; the seed and that script fully determine the week. A different seed is a different simulated user.
- **Durations come from the genome.** The Simulated_User's time and steps for a Task are computed from the blocks of the genome in use and the seeded `Random`, so two versions of an app really differ in fitness and the engine decides which survives (Requirement 8.6).
- **Proposals come only from recorded output.** The Simulation_Mutation_Source answers an Incumbent from the Mutation_Cache by Genome_Content_Key, and with no proposal otherwise. A normal run makes no network call. The Record_Flag asks the real model once per Incumbent that has no entry, writes the entry, and answers with it.
- **The Week_Shift keeps the week fresh.** Loading the Simulated_Week moves every instant by a whole number of days so the week ends within the 24 hours before the Clock's current instant, in the Simulation_Time_Zone's local times of day, so nothing goes extinct on load for being old.
- **The Time_Slider is read-only.** It computes its view with one pure function and never touches the live Desktop, the store or the Evolution_State.

## Architecture

### Module map (structure.md boundaries)

```
src/
  core/                               pure: no DOM, React or fetch; time and randomness injected
    time/
      week-shift.ts                   weekShift(endInstant, now): whole days to add; shiftInstant
    simulation/                       the Simulation (Requirement 8); imports only zod and other src/core
      config.ts                       SIMULATION_CONFIG: the one file with the Simulated_User script, seed,
                                      time zone, start instant, length, Week_Minimums (Req 8, 9.3)
      types.ts                        SimulationConfig, SimulatedWeek, WeekEvent, SimulationResult, SimulationDeps
      mutation-source.ts             createSimulationMutationSource(cache): the Simulation_Mutation_Source (8.8)
      user.ts                         taskShape(genome, random): duration + steps from the blocks (8.6)
      script.ts                       buildScript(config, random): the ordered Simulated_Use + Look_Changes + ticks
      run.ts                          runSimulation(deps): drives the three engines; returns SimulationResult (8)
      week.ts                         buildSimulatedWeek(result): records + Week_Events + id; weekMinimumsMet (9)
      week-schema.ts                  SimulatedWeekSchema, WeekEventSchema (9.1, 9.5); simulatedWeekId (hash)
      slider.ts                       sliderView(week, instant): the pure Slider_View (13.9)
      index.ts
  pages/
    index.astro                       the Landing_Page (Req 1, 2, 3); inline QR, inline :root, SW + install scripts
    manifest.webmanifest.ts           prerender endpoint: the Web_Manifest from DEFAULT_VISUAL_GENOME (Req 4)
    os/index.astro                    (edited) adds manifest/theme-color/apple meta links + SW registration (4.5, 5.1)
    os/kit.astro                      (edited) polish only
    _landing/                         landing-page building blocks (astro components + pure helpers)
      site-url.ts                     SITE_URL, osUrl(siteUrl), isHttpsUrl, QR_READY (Req 3.1, 3.4)
      qr.ts                           qrSvg(text, { quietZone }): inline SVG from uqr encode (Req 3.2, 3.5)
      InstallControl.astro / install.ts   beforeinstallprompt, appinstalled, display-mode (Req 2)
  shell/
    judge-tour/
      tour-state.ts                   TourAction, TourState, tourReducer(record, action) (Req 7.6, 7.7; Property 2)
      tour-record.ts                  TourRecordStore over the Device_Record db (Req 7.2, 7.3)
      JudgeTourCard.tsx               the "Try these 3 things" card (Req 6)
      mutate-ready.ts                 mutateReadyApp(installed, evo, cache, ctx): the Mutate_Ready_App (Req 6.4)
    time-slider/
      TimeSlider.tsx                  the "Simulated week" playback (Req 13)
      slider-model.ts                 view-model glue over core slider.ts + GSAP playback
      LookSwatch.tsx                  the Look_Swatch (Req 13.8)
    week/
      week-seed.ts                    loadWeekIntoProfile(deps): Week_Shift + record replace + Week_Seed (Req 12)
      simulated-label.ts             isSimulatedProfile(view), SIMULATED_LABEL keys (Req 14)
    desktop/ProfileDesktop.tsx        (edited) Judge_Tour_Card, Week_Seed on the demo Profile, Birth collision over
                                      the whole Population, Time_Slider, Simulated_Labels, Birth_Client ids (Req 6,12,14)
    settings/SettingsWindow.tsx       (edited) "Show the judge tour" control after "Share my week" (Req 7.4, 7.5)
    evolution-lab/EvolutionLab.tsx    (edited) renders the Time_Slider and the Simulated_Label (Req 13, 14.1)
  demo/
    week/simulated-week.json          the Simulated_Week the script writes (Req 9, 10.1)
  i18n/en.json                        (edited) landing, install, QR, tour, time-slider, simulated-label strings
  sw.ts                               the Service_Worker source compiled to public-root sw.js (Req 5)
public/
  icon.svg                            the ClayOS_Icons source (Req 4.4)
  icon-192.png icon-512.png icon-maskable-512.png apple-touch-icon-180.png   generated PNGs
scripts/
  simulate-week.ts                    npm run simulate-week (Req 10, 11)
  make-icons.ts                       renders the PNG icons from icon.svg (committed, run by hand)
  pwa-integration.ts                  the Astro integration that writes the SW precache list (Req 5.2)
  validation-registry.ts              (edited) adds src/demo/week/** → SimulatedWeekSchema (Req 9.5)
astro.config.mjs                      (edited) adds the clayosPwa() integration
.kiro/agents/demo-keeper.md           (edited) check 4 counts the Week_Incumbents (Req 11.7)
.kiro/specs/clayos-judges/polish-report.md        the Polish_Report (Req 15.9)
.kiro/specs/clayos-judges/demo-keeper-report.md   the Demo_Keeper_Report (Req 18)
README.md                             (edited) Site_URL, simulate-week, install steps (Req 17)
```

Dependency rule, enforced by the existing scans with no scan change: `src/core/simulation/` and `src/core/time/week-shift.ts` import only `zod`, `src/core/time/`, `src/core/evolution/`, `src/core/visual/`, `src/core/environments/`, `src/core/genome/`, `src/core/store` types and their own modules; they are covered by `findCoreBoundaryViolations` and `findDeterminismViolations` with no change. `scripts/simulate-week.ts` may import `src/core/`, the Anthropic_Adapter and the mutation pipeline. `src/shell/**` imports the core and the schema modules. `sw.ts` imports nothing. The custom-cursor scan already covers `src/` and gains `public/` (Requirement 15.8).

### How the simulation produces a week

```mermaid
flowchart TD
  CFG[SIMULATION_CONFIG + seed] --> SCRIPT[buildScript: ordered Simulated_Use, Look_Changes, ticks]
  SCRIPT --> RUN[runSimulation]
  RUN -->|Kit + window events via useShape| LOOP[createEvolutionLoop runScript, Compressed_Mode]
  LOOP -->|askMutation| MS[Simulation_Mutation_Source]
  MS -->|Mutation_Cache by Genome_Content_Key| CACHE[(Mutation_Cache)]
  MS -->|no entry| NONE[no proposal]
  LOOP --> EVO[Evolution_State: specimens, selections, fossils]
  RUN -->|each Look_Change| DET[detectLook + lookReducer]
  DET --> VIS[Visual_Lineage]
  RUN -->|each minute tick| ENV[stepEnvironment + lookFor + wear]
  ENV --> VIS
  EVO & VIS & ENV --> BUILD[buildSimulatedWeek]
  BUILD --> MIN{Week_Minimums met?}
  MIN -->|yes| FILE[(src/demo/week/simulated-week.json)]
  MIN -->|no| FAIL[script: name each missing minimum, exit non-zero, file unchanged]
```

`runSimulation` is one deterministic pass. It builds the ordered script from the config and the seeded `Random`, then replays it: Kit and window events go through `createEvolutionLoop.runScript` (which awaits each `askMutation` before the next input, so the whole run is deterministic); Look_Changes go through `detectLook` and `lookReducer`; minute ticks go through `stepEnvironment` and, on a switch, `lookFor` + the wear through `acceptVisual`. The three reducers share one scripted `Clock` whose instants are the script's instants in order, and one seeded `Random`. The result holds the final Evolution_State, Visual_Lineage and Environment_State, the Environment_Use, and the ordered list of engine outcomes, which `buildSimulatedWeek` turns into records and Week_Events.

### How the week loads into the demo profile

```mermaid
flowchart TD
  OPEN[ProfileDesktop opens the demo Profile] --> SEEN{demo-week holds a Week_Seed with the bundled id?}
  SEEN -->|yes| SKIP[load state from the stored records as today]
  SEEN -->|no| SHIFT[Week_Shift = whole days so the end is within 24h before now]
  SHIFT --> REPLACE[replace specimens, tasks, selections, visuals, look-signals, environment, environment-use with the shifted records]
  REPLACE --> WRITE[write the Week_Seed into demo-week]
  WRITE --> LOAD[hosts load Evolution_State, Visual_Lineage, Environment_State; post no Notification]
```

The Week_Seed runs once per device and Simulated_Week_Id. It is written only in the demo Profile; an Own_Profile never receives a Simulated_Week record (Requirement 12.6). After the seed, the existing Spec 4/5/6 host loaders read the Profile's records as they do for any returning user, so the family tree, fossils, memory and time slider have a week to show.

### The tour as a reducer with device memory

```mermaid
flowchart LR
  REC[(Tour_Record on the device)] --> RD[tourReducer]
  ACT[Tour_Action: osOpened / profileSwitched / stepPressed / dismissed / reopened] --> RD
  RD --> ST[Tour_State: cardVisible, dismissed]
  ST -->|cardVisible| CARD[JudgeTourCard in the Work_Area]
  CARD -->|dismiss| WRITE[write Tour_Record dismissed]
  SET[Settings: Show the judge tour] -->|reopened| RD
```

`tourReducer` is pure: given the stored Tour_Record (dismissed or not) and a Tour_Action it returns the next Tour_State, with no storage of its own. The `JudgeTourCard` is shown exactly when the state's `cardVisible` is true. Dismissal writes the Tour_Record; `osOpened` and `profileSwitched` read it; `reopened` is the only action that shows the card after a dismissal (Property 2).

## Components and Interfaces

### Week shift (`core/time/week-shift.ts`)

```ts
export function weekShift(weekEnd: Date, now: Date): number;      // whole days ≥ 0
export function shiftInstant(iso: string, days: number): string;  // adds days×86_400_000 ms, ISO out
```

`weekShift` returns the smallest whole number of days `d ≥ 0` such that `weekEnd + d days ≤ now`, i.e. `max(0, ceil((now − weekEnd) / 86_400_000 days))` clamped at 0 when the week already ends in the future. Adding whole days keeps every local time of day in the Simulation_Time_Zone and never crosses a minute boundary oddly, so a week ending Sunday 22:30 local still ends at 22:30 local after the shift (Requirement 12.4). It reads no clock; `now` is injected.

### Simulation config (`core/simulation/config.ts`)

```ts
export const SIMULATION_CONFIG = {
  defaultSeed: 7,
  timeZone: "America/Argentina/Buenos_Aires",   // the Simulation_Time_Zone (Req 8.5, 10.6)
  start: "2026-11-23T00:00:00.000Z",             // a Monday at 00:00 local; fixed (Req 10.6)
  days: 7,
  user: {
    // One Simulated_User's week: which app, when (local minute of day), how often,
    // which look edits at night, when an app falls out of use. Behavior only (Req 8).
    sessions: [ /* per day: [{ species, atLocalMinute, intent: true }] */ ],
    nightDimEdits: [ /* { day, atLocalMinute } hand edits that pass Visual_Acceptance */ ],
    dropAfterDay: { "<species>": 4 },            // the user stops opening this app → an Extinction
  },
  minimums: {                                    // the Week_Minimums (Req 9.3, 10.3)
    selections: 2, candidateWins: 1, fossilsWithCause: 1, extinctions: 1,
    evolvedVisualGenerations: 1, morningSwitches: 1, nightSwitches: 1,
  },
} as const;
export type SimulationConfig = typeof SIMULATION_CONFIG;
```

This is the only file that holds the Simulated_User's behavior. The script, not the config, says what happens: the config never names a Selection winner, a Fossil or a look generation. The `start` is a Monday 00:00 in `timeZone`, so the Compressed_Mode day limits line up with local days.

### Task shape and script (`core/simulation/user.ts`, `script.ts`)

```ts
export function taskShape(genome: AppGenome, random: Random): { durationMs: number; steps: number; regret: RegretDraw };
export interface RegretDraw { undo: boolean; search: boolean; reopen: boolean }
export function buildScript(config: SimulationConfig, random: Random): ScriptItem[];  // Spec 4 loop ScriptItem[]
```

`taskShape` computes a Task's duration and steps from the genome's blocks: each block type contributes a base cost (a `form` costs more steps than a `text`, a `list` grows with where it sits), the block order matters (information the user needs placed later costs extra steps and a chance of a `search` or `reopen`), and the seeded `Random` adds spread. So a mutation that moves the total above the list, or adds a helpful intro, really lowers the numbers, and a mutation that hides a needed block really raises regret. The engine, not the config, then decides the Selection (Requirement 8.6). `buildScript` interleaves, in instant order on the scripted Clock: a minute `tick` on each simulated minute change the Environment_Engine needs, `window opened`/`taskStarted`/`step`×n/`taskFinished`(or `abandoned`)/`window closed` for each session, the night `editGene` Look_Changes, and the days with no session for a dropped species so its Extinction_Window elapses.

### Simulation mutation source (`core/simulation/mutation-source.ts`)

```ts
export function createSimulationMutationSource(
  cache: MutationCache,
  opts?: { onAsk?: (incumbent: AppGenome) => void },
): MutationSource;
```

It implements the Spec 4 `MutationSource`. For each ask it runs `lookupMutationCache(cache, incumbent, { schema, version: nextVersion, now })`: a hit whose proposal `applyMutation` accepts answers `{ proposal, origin: "cache" }`; otherwise it answers `{ proposal: null, why: "none" }`, and the loop queues `mutationAnswered` with no proposal, so the engine waits exactly as Spec 4 Requirement 10.9 says (Requirement 8.8). `onAsk` lets the Record_Flag notice an Incumbent with no entry. The source makes no network call.

### Running the simulation (`core/simulation/run.ts`)

```ts
export interface SimulationDeps {
  config?: SimulationConfig;          // SIMULATION_CONFIG
  seed: number;
  demoGenomes: readonly AppGenome[];  // DEMO_GENOMES
  source: MutationSource;             // the Simulation_Mutation_Source
  shipped: readonly VisualGenome[];   // SHIPPED_GENERATIONS
  t: Translate;
}
export interface SimulationResult {
  evolution: EvolutionState;
  visual: VisualLineage;
  environment: EnvironmentState;
  uses: readonly EnvironmentUse[];
  outcomes: readonly Outcome[];       // mutations, selections, extinctions, visuals, environment switches, in order
  config: SimulationConfig; seed: number;
  start: string; end: string;
}
export async function runSimulation(deps: SimulationDeps): Promise<SimulationResult>;
```

`runSimulation` builds the `Random` from the seed and the scripted `Clock` from the script's instants. It creates the evolution loop in Compressed_Mode (`runMode: "compressed"`) with the Simulation_Mutation_Source, seeds the Population with the three Demo_Genomes as `addNewborn`, and runs the script. A thin "look/environment driver" sits beside the loop: on each `editGene` item it runs `detectLook` then `lookReducer`; on each `tick` it runs `stepEnvironment` and, on a switch, builds the wear candidate with `applyGeneChanges`+`acceptVisual` and applies a `wear`/`born` action to the Visual_Lineage, recording an Environment_Switch outcome (Requirements 8.4, 8.5). It collects an `Outcome` for each accepted mutation, Selection, Extinction, Visual_Generation added and Environment_Switch, in the order the engines produced them. It ends after the last script item with no running Trial (the script closes every window and lets idle Tasks end), satisfying Requirement 8.9. It reads no wall clock and draws nothing outside the seeded `Random`, so Property 1 holds.

### The simulated week (`core/simulation/week.ts`, `week-schema.ts`)

```ts
export interface WeekEvent {
  at: string;
  kind: "mutation" | "selection" | "extinction" | "visual" | "environment";
  ids: string[];                 // genome ids / generation ids / species the event concerns
  key: string;                   // I18n_Catalog key of its Week_Sentence
  values: Record<string, string | number>;
}
export interface SimulatedWeek {
  id: string;                    // Simulated_Week_Id: a hash of the content
  seed: number; timeZone: string; start: string; end: string;
  records: {                     // the final demo-Profile records the Simulation produced
    specimens: StoreRecord[]; tasks: StoreRecord[]; selections: StoreRecord[];
    visuals: StoreRecord[]; lookSignals: StoreRecord[];
    environment: StoreRecord; environmentUse: StoreRecord[];
  };
  events: WeekEvent[];           // time order
}
export function buildSimulatedWeek(result: SimulationResult): SimulatedWeek;
export function weekMinimumsMet(week: SimulatedWeek, min: SimulationConfig["minimums"]): string[];  // names of missing minimums
export const SimulatedWeekSchema: z.ZodType<SimulatedWeek>;
export function simulatedWeekId(week: Omit<SimulatedWeek, "id">): string;  // FNV-1a over canonical JSON
```

`buildSimulatedWeek` serializes the final state with the existing `toRecords`/`toVisualRecords`/`toEnvironmentRecord` helpers, so the records match exactly what a live Profile stores. It turns each outcome into a Week_Event with its I18n_Catalog key and values: `mutation` → the "vN is dividing into vM" title key and the Hypothesis; `selection` → the Survival_Sentence key and numbers; `extinction` → the extinction title and Cause_Of_Death; `visual` → the Look_Proposal title/reason of Spec 5 Requirement 13.4 or the hand-edit reason; `environment` → the Switch_Title and Switch_Reason of Spec 6 (Requirement 9.2). The id is a FNV-1a hash (the Genome_Content_Key style, pure arithmetic) over the canonical JSON of everything but the id, so it is stable and content-addressed. `weekMinimumsMet` returns the list of unmet Week_Minimums, empty when the week is good.

`SimulatedWeekSchema` is a strict Zod object that validates every genome with `AppGenomeSchema`, every Visual_Genome with `VisualGenomeSchema` (and, in the Validate_Script, `checkAa`), every Selection/Task/Look_Signal record with its Spec 4/5 schema, every Mutation_Proposal record, and every Week_Event `key` against the keys of `en.json` (Requirement 9.5).

### Slider view (`core/simulation/slider.ts`)

```ts
export interface SliderView {
  events: WeekEvent[];                         // up to the instant, newest first
  tree: LineageGraph;                          // the shown Family, nodes that entered by the instant
  statuses: Record<string, SpecimenStatus>;    // status each node held at the instant
  extinctAt: string[];                         // node ids whose extinction event the instant just crossed
  generationId: string;                        // Visual_Generation current at the instant
  environment: EnvironmentId;                  // Environment current at the instant
}
export function sliderView(week: SimulatedWeek, instant: Date, species: string): SliderView;
```

`sliderView` is pure and lives in `src/core/`. It reads only the `week` and the `instant`: it filters the Week_Events at or before the instant, reconstructs the Population and each node's status as of the instant by replaying the specimen/selection/extinction events, builds the `lineageGraph` of the shown Family over the nodes that had entered, picks the Visual_Generation and Environment current then, and names any extinction event the instant just crossed so the Time_Slider can play the extinction motion (Requirements 13.5–13.9). It never touches the store or the live state.

### Site URL and QR (`pages/_landing/site-url.ts`, `qr.ts`)

```ts
export const SITE_URL = (import.meta.env.PUBLIC_SITE_URL ?? "").replace(/\/+$/, "");   // the one config value
export function isHttpsUrl(url: string): boolean;            // parses and requires the https scheme
export function osUrl(siteUrl: string): string;             // `${siteUrl}/os`
export const QR_READY = SITE_URL !== "" && isHttpsUrl(SITE_URL);
export function qrSvg(text: string, opts?: { quietZone?: number }): string;   // inline SVG, default quiet zone 4
```

`SITE_URL` is the single place the Landing_Page, the Web_Manifest and the README read; it comes from the `PUBLIC_SITE_URL` build-time env var and is empty until the address is known (Requirement 3.1). `qrSvg` calls `uqr`'s `encode(text, { ecc: "M" })`, draws one `<rect>` path for the dark modules with `fill="var(--clay-color-ink)"` on a `var(--clay-color-surface)` background, and leaves a quiet zone of at least 4 modules (Requirement 3.5). It runs at build time inside `index.astro`, so no request is made at build time or in the browser (Requirement 3.3). When `QR_READY` is false the page draws the QR_Placeholder instead and the build prints one warning line naming `PUBLIC_SITE_URL` and finishes successfully (Requirement 3.4).

### Install control (`pages/_landing/install.ts`, `InstallControl.astro`)

```ts
// install.ts runs in the browser on the Landing_Page only.
export function wireInstall(root: HTMLElement, strings: InstallStrings): void;
```

`wireInstall` keeps the `beforeinstallprompt` event (`preventDefault`, store it) and shows the Install button; a click calls `prompt()` on the stored event (Requirements 2.1, 2.2). On `appinstalled`, or while `matchMedia("(display-mode: fullscreen)")` or `("(display-mode: standalone)")` matches, it shows the "ClayOS is installed" line (Requirements 2.3, 2.5). With no `beforeinstallprompt` it shows the Install_Instructions: the iOS "Share, then Add to Home Screen" steps when the UA is iOS Safari, the browser-menu steps otherwise (Requirement 2.4). The button has an accessible name, a visible focus ring and a 44×44px target (Requirement 2.6). It is the only client script on the Landing_Page besides the Service_Worker registration (Requirement 1.10).

### Judge tour (`shell/judge-tour/`)

```ts
// tour-state.ts
export type TourAction = "osOpened" | "profileSwitched" | "stepPressed" | "dismissed" | "reopened";
export interface TourRecord { dismissed: boolean }
export interface TourState { cardVisible: boolean; dismissed: boolean }
export function tourReducer(record: TourRecord, action: TourAction): TourState;
export function initialTourState(record: TourRecord | null): TourState;   // card visible iff not dismissed

// tour-record.ts — on the Device_Record database, outside every Profile (Req 7.2)
export interface TourRecordStore { read(): Promise<TourRecord>; write(r: TourRecord): Promise<void> }
export function createTourRecordStore(): TourRecordStore;   // idb-keyval db "clayos-device", key "tour"; memory fallback

// mutate-ready.ts
export function mutateReadyApp(
  installed: readonly InstalledApp[], evo: EvolutionState, cache: MutationCache,
  ctx: { schema: readonly CollectionSchema[]; now: Date },
): string | null;   // the first Installed_App whose Incumbent has an accepted Mutation_Cache_Entry
```

`tourReducer` keeps the whole tour visibility rule in one pure function: from a `dismissed` record the card stays hidden for `osOpened`, `profileSwitched` and `stepPressed`, and only `reopened` sets `cardVisible: true` (and leaves `dismissed` true); `dismissed` sets both to hidden/true; from a non-dismissed record `osOpened`/`profileSwitched` keep it visible and `stepPressed` keeps it visible too (Requirement 6.8). This is what Property 2 quantifies over. `createTourRecordStore` uses the same `clayos-device` IndexedDB database as the Device_Record under a different key, so a dismissal holds for every Profile on the device (Requirement 7.2) and survives a failed write by keeping the memory copy (Requirement 7.3). `mutateReadyApp` picks the Mutate_Step's target: the first Installed_App, in Dock order, whose Incumbent's Genome_Content_Key has a Mutation_Cache_Entry whose proposal `applyMutation` accepts on that Incumbent (Requirement 6.4).

`JudgeTourCard.tsx` is a non-modal card in the Work_Area, above every Window and below the Notifications, with the title "Try these 3 things", the Ask_Step, Mutate_Step and Visual_Step (one catalog line each), and a dismiss control with an accessible name (Requirements 6.1, 6.2). Pressing a step runs its action and leaves the card up (Requirement 6.8); the card never blocks the rest of the Desktop (Requirement 6.7). Below 640px of Viewport width it spans the Work_Area minus 16px each side and stays clear of the Request_Bar and the Dock (Requirement 6.9).

### Time slider (`shell/time-slider/`)

```ts
// slider-model.ts
export interface SliderController {
  instant(): Date;
  setInstant(at: Date): void;                 // drag / arrow keys (Req 13.3)
  play(onFrame: (at: Date) => void): void;    // 30 s GSAP sweep to the end (Req 13.4)
  pause(): void;
  dayTicks(): { label: string; at: Date }[];  // "Day 1".."Day 7" (Req 13.2)
}
export function createSliderController(week: SimulatedWeek, opts: { reducedMotion: boolean }): SliderController;
```

`TimeSlider.tsx` renders inside the Evolution_Lab while the Active_Profile is the demo Profile and holds a Week_Seed, titled with the Simulated_Label and the line "Simulated week: the real engine, run on simulated use." (Requirement 13.1). It shows a range control from the week start to the end with one tick per simulated day, a play/pause control, and the Slider_Instant as its day and its time in the Simulation_Time_Zone (Requirement 13.2). Dragging or arrow keys call `setInstant` and render the `sliderView` within 100ms (Requirement 13.3); play sweeps the instant to the end over 30s with GSAP and stops (Requirement 13.4). The Slider_View lists the Week_Events newest first with a drawn icon per kind and the Week_Sentence as plain text (Requirement 13.5), draws the Family_Tree with only the nodes present by the instant and their status then (Requirement 13.6), plays the Spec 4 extinction motion (or a fade under Reduced_Motion) when the instant crosses an `extinction` event (Requirement 13.7), and shows the `LookSwatch` of the current Visual_Generation and the current Environment name (Requirement 13.8). The slider changes nothing live and emits no Kit_Event (Requirement 13.10), gives the range control an accessible name, value text, arrow/Home/End keys and a ≥44px-tall target (Requirement 13.11), uses fades only under Reduced_Motion (Requirement 13.12), and starts at the end of the week (Requirement 13.13).

`LookSwatch.tsx` previews the Visual_Generation current at the instant by scoping its CSS variables to the swatch element (the Spec 5 Live_Preview technique), so it never re-themes the page.

### Week seed (`shell/week/week-seed.ts`)

```ts
export async function loadWeekIntoProfile(deps: {
  store: DataStore; profileId: string; week: SimulatedWeek; now: Date;
}): Promise<{ loaded: boolean; shiftDays: number }>;
export function isWeekSeeded(seedRecords: readonly unknown[], weekId: string): boolean;
export const DEMO_WEEK_COLLECTION = "demo-week";
```

`loadWeekIntoProfile` reads the `demo-week` Collection; if a Week_Seed for the bundled Simulated_Week_Id is already there it does nothing (Requirement 12.3). Otherwise it computes `shiftDays = weekShift(new Date(week.end), now)`, rewrites every instant of the week's records with `shiftInstant`, replaces the demo Profile's `specimens`, `tasks`, `selections`, `visuals`, `look-signals`, `environment` and `environment-use` records with the shifted records, and writes the Week_Seed record (`{ id: "week-seed", weekId, loadedAt, shiftDays, genomeIds }`) into `demo-week` (Requirement 12.3). It is called only for the demo Profile and never for an Own_Profile (Requirement 12.6).

### Simulated-week labels (`shell/week/simulated-label.ts`)

```ts
export function demoWeekActive(profileId: string, seedRecords: readonly unknown[], weekId: string): boolean;
export function isSimulatedSpecimen(seed: WeekSeed | null, genomeId: string): boolean;
```

`demoWeekActive` is true while the Active_Profile is the demo Profile and holds a Week_Seed for the bundled week; the surfaces of Requirement 14 (Evolution_Lab, Specimen_Card, App_Window Generation_Label, Time_Recovered_Counter, Memory_Window, Share_Window) read it to add the Simulated_Label. `isSimulatedSpecimen` is true for a genome id the Week_Seed listed, which the Specimen_Card and the App_Window use (Requirements 14.2, 14.3).

### Service worker (`sw.ts`) and the PWA integration (`scripts/pwa-integration.ts`)

```ts
// sw.ts — compiled to the site root as sw.js; imports nothing.
const SHELL_CACHE = "__CLAYOS_SHELL_CACHE__";          // replaced at build with the build-named cache
const APP_SHELL: string[] = [/* __CLAYOS_APP_SHELL__ */];  // replaced at build with the emitted file list
// install → cache.addAll(APP_SHELL); activate → delete other clayos caches;
// fetch → /api/ passes through; navigations to / and /os fall back to the cached page;
// App_Shell requests are cache-first then network; no cross-origin request.
```

```ts
// scripts/pwa-integration.ts
export function clayosPwa(): AstroIntegration;   // writes the precache list and cache name into sw.js on astro:build:done
```

`sw.ts` is hand-written and holds two placeholders. `clayosPwa()` runs on `astro:build:done`, walks `config.outDir` for every emitted file except `.map` files and `sw.js` itself, hashes the sorted list into a build-named `SHELL_CACHE`, and rewrites the two placeholders in the emitted `sw.js`. The Vercel adapter's copy integration runs its own `astro:build:done` after the user integrations, so the finished `sw.js` is copied into `.vercel/output/static/` with the rest of the App_Shell. On `install` the worker stores every App_Shell file in the Shell_Cache (Requirement 5.2); on `activate` it deletes every other ClayOS cache (Requirement 5.3); a failed navigation to `/` or `/os` is answered from the cache (Requirement 5.4); an App_Shell request is answered cache-first with a network fallback (Requirement 5.5); `/api/` requests pass through unstored (Requirement 5.6); no request goes to another origin (Requirement 5.8). The `/os` page already bundles the Bundled_Cache and the Simulated_Week into its JavaScript, so once the shell is cached the whole demo path works offline (Requirement 5.7).

### The simulate-week script (`scripts/simulate-week.ts`)

```ts
export interface SimulateWeekDeps {
  seed?: number; record?: boolean;             // from the Seed_Flag and the Record_Flag
  ai?: AiProvider;                             // the Anthropic_Adapter in record mode; a FakeAiProvider in tests
  demoGenomes?: readonly AppGenome[];          // DEMO_GENOMES
  cache?: MutationCache;                        // read from src/demo/cache/mutate/ with fs (not the Vite glob)
  outFile?: string;                             // src/demo/week/simulated-week.json
  mutateOutDir?: string;                        // src/demo/cache/mutate/
  env?: NodeJS.ProcessEnv; print?: (line: string) => void; argv?: readonly string[];
}
export async function main(deps: SimulateWeekDeps): Promise<number>;   // exit code
```

The script parses `--seed=<n>` and `--record`. An invalid seed prints the accepted form and exits non-zero before running anything (Requirement 10.2). With `--record` and an empty `ANTHROPIC_API_KEY` it prints that recording needs the key and exits non-zero before running anything (Requirement 11.5). It reads the Mutation_Cache from `src/demo/cache/mutate/` with `fs` (never the Vite glob), builds the Simulation_Mutation_Source, and runs `runSimulation` with the seed.

- **Normal run.** No network call, `ANTHROPIC_API_KEY` unread (Requirement 10.5). `buildSimulatedWeek`, then `weekMinimumsMet`: if any minimum is missing it leaves the existing file unchanged, names each missing minimum, and exits non-zero (Requirement 10.3). Otherwise it writes `simulated-week.json` and prints the report (Requirement 10.1, 10.4).
- **Record run (`--record`).** The Simulation_Mutation_Source's `onAsk` and a post-run pass collect every Incumbent and Week_Incumbent with no Mutation_Cache_Entry. For each, the script sends it once to the Spec 4 `runMutation` in-process with the Anthropic_Adapter, a Fitness_Summary of the Incumbent's Task_Records and the Demo_Store_Schema, skipping the Rate_Limiter, the caps and the Demo_Daily_Ceiling (Requirements 11.2, 11.3). A `model` or `fallback-model` answer is written to `src/demo/cache/mutate/<genomeId>.json` as a `MutationCacheEntry` with `recordedWith` and `recordedAt` (Requirement 11.4), then the run is repeated with the enlarged cache so the week is built from entries alone. This is the one widening of Spec 4 Requirement 9.9: the Simulate_Week_Script in record mode may also write Mutation_Cache_Entries.
- **Report** (Requirement 10.4): the seed; the counts of Selections, Fossils, Extinctions, Visual_Generations and Environment_Switches; each Week_Incumbent with whether a Mutation_Cache_Entry answers it; and whether the file was written.

The script uses the fixed `SIMULATION_CONFIG.start`, so two runs on different days with the same seed write the same bytes (Requirement 10.6).

### Demo profile and Birth collision (edits to `ProfileDesktop.tsx`)

- **`demo-week` Collection.** `defineShellCollections` gains `demo-week` with the Week_Seed fields, and `INTERNAL_COLLECTIONS` gains `demo-week`, so no genome binds to it and no client sends it (Requirements 12.1, 12.2). `SHELL_COLLECTIONS` grows by the same entry.
- **Week_Seed.** When the demo Profile opens, before the Spec 4/5/6 hosts read their records, `ProfileDesktop` calls `loadWeekIntoProfile` with the bundled Simulated_Week and `clock.now()`. The hosts then load the Evolution_State, Visual_Lineage and Environment_State from the (now week-seeded) records and post no Notification for the week's events, because the loaders build state from records without emitting effects (Requirement 12.5). An Own_Profile skips this entirely (Requirement 12.6).
- **Birth collision over the whole Population.** The Birth_Client's `installedIds` is widened from the Installed_App ids to every genome `id` in the Population, Fossils included, taken from the Evolution_State's specimens, so a born app never takes the `id` of a Fossil such as `7-minute-workout-v1` (Requirement 12.7, widening Spec 3 Requirement 19.6).
- **Memory.** After the Week_Seed, the Memory_Window lists the Learned_Facts the Spec 6 `listFacts` computes from the loaded records, each with its Fact_Source (Requirement 12.8). No new code is needed beyond the labels of Requirement 14.5.
- **Judge_Tour wiring.** `ProfileDesktop` reads the Tour_Record at the root level (it is device-wide, so the root owns it and passes the initial state down), renders the `JudgeTourCard` when `tourReducer` says visible, dispatches `osOpened` on mount and `profileSwitched` on a profile change, `stepPressed` on a step, and `dismissed`/`reopened` from the card and the Settings control (Requirement 6, 7). The Mutate_Step uses `mutateReadyApp`; when none exists it focuses the Request_Bar and shows the "grow an app first" line (Requirement 6.5).
- **Simulated_Labels.** The Evolution_Lab title, the Specimen_Card, the App_Window Generation_Label, the Time_Recovered_Counter, the Memory_Window and the Share_Window read `demoWeekActive`/`isSimulatedSpecimen` and add the Simulated_Label and the voice line (Requirement 14).

### Landing page (`pages/index.astro`)

The Landing_Page is a static page at `/` (Requirement 1.1). It inlines the `:root` rule from `cssVariablesToRootRule(toCssVariables(DEFAULT_VISUAL_GENOME))` and loads Instrument Serif, Geist and Geist Mono exactly as `os/index.astro` does (Requirement 1.8), takes every string and the page title/description from `en.json` (Requirement 1.9), and renders with no client JavaScript beyond the Install_Control and the Service_Worker registration (Requirement 1.10). It shows: the Tagline as the display-serif heading with the Pitch below (Requirement 1.2); the Open_Link "Open ClayOS" going to `/os` with no account, login or form (Requirement 1.3); the three moments, one line each (Requirement 1.4); the "what ClayOS is today" line, never claiming a kernel or a full OS (Requirement 1.5); the "the demo opens with a simulated week" line (Requirement 1.6); the Repo_URL link and the MIT license (Requirement 1.7); the Install_Control (Requirement 2); and the Phone_QR or QR_Placeholder with the OS_URL as text beside it (Requirement 3). It registers the Service_Worker with scope `/` where supported (Requirement 5.1), and links the Web_Manifest, a `theme-color` meta, the SVG icon, the Apple touch icon and the iOS home-screen meta tags (Requirement 4.5). The `/os` page gains the same manifest/theme/apple links and SW registration.

## Data Models

### Store records

| Collection | Record id | Fields |
|---|---|---|
| `demo-week` | `week-seed` | `kind: "seed"`, `weekId`, `loadedAt` (ISO), `shiftDays` (int ≥ 0), `genomeIds` (string[]) |

`demo-week` is an Internal_Collection, so no genome binds to it and no client sends it. The week's own records (`specimens`, `tasks`, `selections`, `visuals`, `look-signals`, `environment`, `environment-use`) use the existing Spec 4/5/6 schemas unchanged; the Week_Seed only replaces their contents with the shifted week (Requirement 9.6). The Device_Record database `clayos-device` gains the `tour` key holding `{ dismissed: boolean }`.

### Simulated_Week file (`src/demo/week/simulated-week.json`)

One JSON file validated by `SimulatedWeekSchema` and routed by the Validation_Registry entry `{ pattern: "src/demo/week/**", schemaName: "simulated-week", schema: SimulatedWeekSchema }`, appended after the existing entries so no existing path changes its schema (Requirement 9.5). It holds the id, seed, time zone, start and end instants, the final demo-Profile records, and the Week_Events in time order (Requirement 9.1). It is the only file in `src/demo/` that holds Specimens, Task_Records, Selections, Look_Signals, Look_Proposals or Environment_Switches of the demo Profile (Requirement 9.6); the hand-made `src/demo/genomes/` stay as birth seeds only.

### Web_Manifest (`pages/manifest.webmanifest.ts`)

A `prerender = true` endpoint returning JSON with `name: "ClayOS"`, a `short_name`, `description` = the Tagline, `start_url: "/os"`, `scope: "/"`, `display: "fullscreen"`, `display_override: ["fullscreen", "standalone"]`, `theme_color` and `background_color` from the `ground` color of `DEFAULT_VISUAL_GENOME`, and an `icons` array listing the 192px, 512px and maskable 512px PNGs with their sizes, types and `purpose` (Requirements 4.1–4.3, 4.6). The icons are the project's own SVG drawing in `public/` with no third-party mark (Requirement 4.4).

### I18n catalog growth (`src/i18n/en.json`)

New keys follow the flat dotted convention `en.test.ts` checks. Every string is in the voice of `voice.md`: a title of a few words and at most one sentence of reason, no streaks, no guilt, no badges (Requirement 16.2).

| Key | English |
|---|---|
| `landing.title` / `.description` | ClayOS — an operating system made of clay / An operating system made of clay: it molds itself to you. |
| `landing.tagline` | An operating system made of clay: it molds itself to you. |
| `landing.pitch` | Every operating system gives everyone the same apps. ClayOS grows its own for you, and keeps evolving them, and itself. |
| `landing.open` | Open ClayOS |
| `landing.moment.birth` / `.mutate` / `.visual` | Ask for an app and it's born in seconds. / Press "Mutate now" and watch one version survive. / Change the Visual DNA and the whole system re-themes. |
| `landing.today` | ClayOS is the OS layer, running today as an installable web app. |
| `landing.simulated` | The demo opens with a simulated week: the real engine, run on simulated use. |
| `landing.repo` / `.license` | Source on GitHub / MIT licensed |
| `install.button` / `.installed` | Install ClayOS / ClayOS is installed. |
| `install.ios` / `.other` | On iPhone: tap Share, then "Add to Home Screen". / Open your browser menu and choose "Install" or "Add to Home Screen". |
| `qr.alt` / `.caption` / `.placeholder` | Scan to open ClayOS at {url} / Open on your phone / The QR code appears once the site URL is set. |
| `tour.title` | Try these 3 things |
| `tour.ask` / `.mutate` / `.visual` | Ask for an app / Press Mutate now / Change the Visual DNA |
| `tour.dismiss` | Dismiss the tour |
| `tour.needs-app` | Grow an app first, then press "Mutate now". |
| `settings.show-tour` | Show the judge tour |
| `slider.title` | Simulated week |
| `slider.subtitle` | Simulated week: the real engine, run on simulated use. |
| `slider.day` / `.play` / `.pause` / `.value` | Day {n} / Play the week / Pause / Day {day}, {time} |
| `simulated.label` | Simulated week |
| `simulated.memory` | These facts come from the simulated week. |
| `simulated.share` | These numbers come from the simulated week; pilot testers use "Start your own ClayOS". |

The Week_Sentence of each Week_Event reuses the existing Spec 4/5/6 keys (`evolution.dividing.*`, `evolution.survived.*`, `evolution.extinct.*`, `visual.evolved.*`, `environment.switched.*`, `environment.reason.*`), so the slider and the simulate-week report render the same sentences the live Desktop does (Requirement 9.2).

## Prework note

PBT applies to this spec only where the requirements fix it: the Simulation's determinism (Requirement 8.7) and the Tour_State's visibility rule (Requirement 7.6). The acceptance-criteria prework classifies every other criterion as an EXAMPLE, EDGE_CASE, INTEGRATION or review item, so the Correctness Properties section holds exactly the two properties below. The Simulated_Week is verified by example tests over a fixture week, never by reading the recorded `src/demo/week/` or `src/demo/cache/` files, and never by calling the Anthropic API.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

This spec has exactly two property-shaped acceptance criteria, fixed by the requirements at 8.7 and 7.6. Every other criterion is a fixed-shape page or endpoint behavior, a wiring step, a UI state, a boundary or a review item, covered by example tests or review.

### Property 1: The simulation is deterministic for a seed

*For any* seed (a whole number from 0 to 4 294 967 295), running the Simulation twice with that seed, the same Simulation_Config, the same Demo_Genomes and the same Mutation_Cache produces the same Simulated_Week: the same Lineage_Graph, the same Fossils with the same Causes_Of_Death, the same Visual_Generations and the same Environment_Switches, serialized to the same bytes.

**Validates: Requirements 8.7**

### Property 2: A dismissed tour reappears only when reopened

*For any* sequence of Tour_Actions that holds a `dismissed` action, the Tour_State makes the Judge_Tour_Card visible after that `dismissed` action only through a later `reopened` action; no `osOpened`, `profileSwitched` or `stepPressed` action makes it visible again.

**Validates: Requirements 7.6, 7.7**

## Error Handling

- **Empty or invalid Site_URL.** The Landing_Page shows the QR_Placeholder and the build prints one warning line naming `PUBLIC_SITE_URL` and finishes successfully (Requirement 3.4). It never shows a QR code for a made-up address.
- **No install prompt.** The Install_Control falls back to the written Install_Instructions and never hides the way to install (Requirement 2.4).
- **Service worker unsupported or registration fails.** Registration is guarded by `"serviceWorker" in navigator` and wrapped so a rejection is swallowed; the page still works online (Requirement 5.1). A failed App_Shell fetch falls back to the network (Requirement 5.5).
- **Tour_Record write fails.** The card stays hidden for the session with the memory copy, so a dismissal is never lost mid-session (Requirement 7.3).
- **A corrupt Simulated_Week record.** The Spec 4/5/6 loaders already skip a record that fails its schema, so one bad record never blocks the Desktop; the Validate_Script catches a malformed `simulated-week.json` at build (Requirement 9.5).
- **A week missing a minimum.** The Simulate_Week_Script leaves the existing file unchanged, names each missing minimum and exits non-zero, so a thin week is never shipped (Requirement 10.3).
- **Record mode without a key.** The script exits non-zero before touching the network or any file (Requirement 11.5).
- **A Week_Incumbent with no cached mutation.** The Demo_Keeper's check 4 reports it and names `npm run simulate-week -- --record` as the fix (Requirement 11.7).

## Testing Strategy

PBT is appropriate for the two pure properties above and nowhere else in this spec: the Landing_Page and the PWA are static rendering and configuration, the Service_Worker is a browser integration, the Time_Slider and the Judge_Tour_Card are UI, and the Week_Seed and the Simulate_Week_Script are side-effecting glue. Those are covered by example, integration and build tests. Every test uses fakes: the Fake_AiProvider of Spec 3, an in-memory `DataStore`, a scripted `Clock`, a seeded `Random`, fixture Mutation_Cache_Entries and a small fixture Simulated_Week. No test calls the Anthropic API, and no test reads the recorded files in `src/demo/cache/` or `src/demo/week/`.

### Property-based tests (fast-check, ≥ 100 runs each)

Each property is one fast-check test, tagged with a comment `Feature: clayos-judges, Property N: <text>`.

- **Property 1** (`core/simulation/run.prop.test.ts`): generate a seed with `fc.integer({ min: 0, max: 4_294_967_295 })`, run `runSimulation` twice with the same deps and a fixture Mutation_Cache, build both Simulated_Weeks and assert `JSON.stringify(a) === JSON.stringify(b)` (same lineage, fossils, causes, visual generations and environment switches, byte for byte).
- **Property 2** (`shell/judge-tour/tour-state.prop.test.ts`): generate an array of Tour_Actions with `fc.array(fc.constantFrom("osOpened","profileSwitched","stepPressed","dismissed","reopened"))`, fold `tourReducer` over them from a fresh record, and assert that after the last `dismissed` index the card is visible at a step only if a `reopened` occurred at or after it and no bare action turned it on.

### Example, edge-case and integration tests (a few per surface)

- **Landing_Page** (`pages/_landing/*.test.ts`, container render): the Tagline heading and Pitch, the Open_Link href `/os` with no form, the three moment lines, the "today" and "simulated" lines, the Repo_URL and MIT license, the inline `:root` rule equal to the `/os` page's, and no client script besides install and SW.
- **QR** (`qr.test.ts`): `qrSvg` encodes the OS_URL, the decoded modules round-trip the text, the quiet zone is ≥ 4, colors are CSS variables; `QR_READY` is false for an empty or non-https URL and the placeholder renders.
- **Install control** (`install.test.ts`, jsdom): keeps `beforeinstallprompt`, shows/prompts, swaps to the installed line on `appinstalled` and in display-mode fullscreen, shows the iOS vs other instructions.
- **Manifest** (`manifest.test.ts`): the endpoint JSON has the required fields, `theme_color`/`background_color` from `ground`, the three icons and the maskable one, `display`/`display_override`, and passes the Chromium installability fields.
- **Judge tour** (`JudgeTourCard.test.tsx`, `mutate-ready.test.ts`): the card shows the title and three steps; each step focuses the Request_Bar / opens the Mutate_Ready_App's "Mutate now" / opens the Visual_DNA_Window; the card stays up after a press; the no-app Mutate_Step shows the line; `mutateReadyApp` picks the first app with an accepted cached mutation.
- **Tour record** (`tour-record.test.ts`): read/write round-trip on a fake idb, memory fallback, device-wide across profiles.
- **Week shift and seed** (`week-shift.test.ts`, `week-seed.test.ts`): `weekShift` lands the end within 24h before `now` by whole days; `loadWeekIntoProfile` replaces the seven Collections, writes the Week_Seed once, is a no-op on the second open, skips an Own_Profile, and shifts every instant equally.
- **Simulation and week** (`run.test.ts`, `week.test.ts`, `slider.test.ts`): a fixture run meets the Week_Minimums; `buildSimulatedWeek` emits one Week_Event per outcome with a catalog key that exists; `weekMinimumsMet` names a missing minimum; `sliderView` lists events up to an instant, reconstructs statuses, marks a crossed extinction, and picks the right generation and environment; it changes nothing live.
- **Simulate-week script** (`simulate-week.test.ts`): with a Fake_AiProvider and temp dirs, a normal run writes the file and makes no provider call; an invalid seed and record-without-key exit non-zero before writing; a thin week leaves the file and exits non-zero; record mode writes a Mutation_Cache_Entry for an uncached Week_Incumbent; the report lists each Week_Incumbent.
- **Time slider** (`TimeSlider.test.tsx`): day ticks, the value text, arrow/Home/End keys, start at the end, reduced-motion fades, no Kit_Event emitted.
- **Simulated labels** (`simulated-label.test.ts` and surface tests): `demoWeekActive` and `isSimulatedSpecimen`; the Evolution_Lab, Specimen_Card, Generation_Label, Time_Recovered_Counter, Memory_Window and Share_Window show the label only in the seeded demo Profile.
- **Service worker** (`sw.test.ts`, jsdom with a fake Cache/fetch): install caches the list, activate deletes other caches, a failed navigation serves the cached page, an App_Shell miss hits the network, `/api/` passes through unstored, no cross-origin request. The PWA integration (`pwa-integration.test.ts`) writes the precache list and a build-named cache into a sample `sw.js`.
- **Build** (`pages/os/_index.build.test.ts`, extended): one real Vercel build emits `index.html`, `manifest.webmanifest`, `sw.js` with a non-empty precache list, the icons, and the `/os` page's manifest/apple links.
- **Validate and demo keeper**: the Validation_Registry test routes `src/demo/week/**` to `SimulatedWeekSchema`; the polish pass records the Polish_Report; the Demo_Keeper_Run records the Demo_Keeper_Report with PASS for every check before completion (Requirement 18).

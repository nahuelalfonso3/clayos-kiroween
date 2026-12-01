# Design Document

## Overview

This spec (Spec 6) makes ClayOS adapt to the moment and gets it ready for real people. Four Environments (Everyday, Morning, Study, Night) are decided by a pure Environment_Engine from the clock and from Study_Blocks imported from an `.ics` file; each switch posts a Notification with a one-sentence Switch_Reason and an Undo, puts the right apps first in the Dock and in a First_Up_Row, and asks the Spec 5 LookHost to wear the Environment's look through Visual_Acceptance. The Memory_Window lists every Learned_Fact with its source and date, and edits or deletes it together with everything derived from it. The Focused / Free switch becomes a real system setting with a per-app override. "Start your own ClayOS" creates an empty Own_Profile in Pilot_Mode, "Share my week" turns the week into a few anonymous numbers the user copies by hand, `docs/PILOT.md` tells testers how to try it, and the README gets the deploy steps for a working Vercel build.

Everything stands on Specs 1 to 5 and reuses their code:

- **Spec 1 (`clayos-foundation`):** the `DataStore` (`read`, `put`, `remove`, `defineCollection`, `listCollections`), `createInMemoryStore`, `createIndexedDbStore`, `DEMO_PROFILE_ID`, `createProfile(random)`; `Clock` (`systemClock`, `fixedClock`, `scriptedClock`) and `Random` (`createRandom`); `parseVisualGenome`, `checkAa`; the Validate_Script with its core boundary and determinism scans in `scripts/scans.ts`; the build test `src/pages/os/_index.build.test.ts`.
- **Spec 2 (`clayos-desktop`):** the `Desktop` island, `windowReducer` and its `open` action with `kind: "placeholder"`; `Dock`, `AppTile`, `PlaceholderFeature`; `TopBar`, `EnvironmentChip`, `formatTime`/`formatDate` in `clock-format.ts`; `notifications.ts` (`ShellNotification` with `undo` and `explanation`, `add`, `dismiss`, `undo`) and `NotificationCenter`; `WorkArea`, `WindowFrame`, `TitleBar` (its `actions` slot); `GenomeRenderer` and its End_Condition handling; `createTranslator` over `src/i18n/en.json`; `appTitle`/`appMonogram`.
- **Spec 3 (`clayos-birth`):** `INTERNAL_COLLECTIONS` in `src/core/genome/bindable.ts`; the `ProfileId` rule (`own-` and 16 hex characters) and the daily caps of the Spend_Guard; the clients in `src/ai/`, which already take a `profileId`; `UNBORN_COLLECTION` records with `savedAt`; the Health_Endpoint.
- **Spec 4 (`clayos-evolution`):** `EngineContext.fitnessMode`, `select` in `selection.ts`, `summarize` and `fitnessScore(…, mode)` in `fitness.ts`; `fromRecords`/`toRecords`/`diffRecords` and `SelectionRecordSchema` in `records.ts`; the meta record `evolution-meta` with `pilotMode`; `timeRecovered(state, { since })`; the `FitnessRecorder` (its write queue, `recordSink`, `settled`); `formatTimeRecovered` and `weekStart` in `src/shell/topbar/time-recovered.ts`; `Translate` in `core/evolution/types.ts`; `oneSentence` in `text-rules.ts`.
- **Spec 5 (`clayos-visual-dna`):** `applyGeneChanges`, `acceptVisual`, `GENE_PATHS`, `geneValue`, `isLockedGene`, `GENE_TILES`; `lookReducer`, `VisualLineage`, `LookChange` and its `Former` mechanism; `loadLineage`, `toVisualRecords`, `diffVisualRecords`, `VisualRecordSchema`; `detectLook`, `LookProposal`, `VISUAL_EVOLUTION_CONFIG.nightWindow`; the `LookHost` (`commit`, `undo` with its too-late line, `settled`); `SHIPPED_GENERATIONS`; `applyTheme`.

Six commitments shape the design:

1. **The moment is decided by pure functions.** `decideEnvironment`, `stepEnvironment`, `undoSwitch`, `featuredApps` and `parseIcs` live in `src/core/environments/`, read time only from the instant they receive and local time only from the time zone they receive, and draw no randomness. A later `simulate-week` can replay a week of environments headless, and Property 1 drives real sequences of ticks, pins, unpins and Undos.
2. **Every wear goes through the Spec 5 gate.** The LookHost gains one method, `wear(targetId)`, that builds the Wear_Candidate with `applyGeneChanges`, judges it with `acceptVisual`, and only then Restores the target with a new `wear` action of `lookReducer`. No other path changes the look for an Environment, so a wear can never change a Locked_Gene or ship a look that fails AA.
3. **Facts are computed, never stored.** `listFacts` derives every Learned_Fact from the stored records each time, and `planDeletion` / `planEdit` return the exact records to remove and rewrite. Deletion is one pure plan applied once, so Property 2 can check on any Profile that nothing of the fact's Evidence or Derived_Items survives.
4. **One function resolves Focused / Free.** `effectiveMode(settings, species)` in `src/core/evolution/mode.ts` is read by the Selection (through a new `EngineContext.modeOf`) at the instant it is decided and by the GenomeRenderer each time it draws, so the per-app override has exactly one meaning (Property 3).
5. **A Profile is a remount.** The Desktop becomes a thin root that owns the store, the Device_Record and the Active_Profile id, and renders today's Desktop body as `ProfileDesktop` with `key={profileId}`. Switching profiles closes every window and rebuilds every host from that Profile's records, and no module keeps a hard-coded `DEMO_PROFILE_ID` (Property 5).
6. **What leaves the device is counted, not copied.** `weekSummary` takes records and returns only numbers; `shareText` and `shareJson` take only that summary. No text field of any record can reach the Share_Text or the Share_JSON (Property 4).

### Research summary and decisions

Checked against the installed packages, the current code and current docs while writing this design.

- **Local time without browser globals.** `Intl.DateTimeFormat` with an explicit `timeZone` and `hourCycle: "h23"` is deterministic for a given instant and zone and is allowed by the Spec 1 determinism scan, which forbids only `Date.now()`, argument-less `new Date()` and `Math.random()` outside `src/core/time/`. Spec 5's `detectLook` already uses it. This spec adds `src/core/time/local-time.ts` with the helpers the engine, the ICS_Parser and the Week_Summary share, and leaves `look-detector.ts` unchanged.
- **Wall time in a named zone to an instant.** There is no built-in inverse of `Intl` formatting. `zonedToInstant` uses the usual two-pass offset correction: guess the instant as if the wall time were UTC, read the zone's offset at the guess, subtract it, and repeat once so a guess that lands across a DST change settles. A wall time that does not exist (inside a spring-forward gap) comes out one gap later, which matches how calendar apps show it. A `TZID` is valid when `new Intl.DateTimeFormat("en-US", { timeZone })` does not throw `RangeError`.
- **The `.ics` subset.** The ICS_Parser follows the RFC 5545 grammar for content lines, line folding (a CRLF or LF followed by one space or tab), parameter quoting, text escaping (`\\`, `\;`, `\,`, `\n`, `\N`), `DATE` versus `DATE-TIME` values, `DURATION`, and the recurrence rule semantics: `COUNT` counts occurrences from `DTSTART` and is applied before `EXDATE` removes any, `UNTIL` is inclusive, and the week starts on Monday when `WKST` is absent ([RFC 5545](https://www.rfc-editor.org/rfc/rfc5545), sections 3.1, 3.3.10 and 3.8.5.3). Content was rephrased for compliance with licensing restrictions.
- **Clipboard.** `navigator.clipboard.writeText` needs a secure context and usually a user gesture, and it rejects when the document is not focused or permission is refused ([MDN: Clipboard.writeText](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText)). The Share_Window calls it inside the button's click handler and falls back to a selected read-only field on any rejection or when the API is missing.
- **Node version on Vercel.** Vercel offers only major Node versions and reads the `engines.node` range of `package.json`, which overrides the project setting; a range such as `>=22.23.4` resolves to the newest supported major and the build log notes the resolved version ([Vercel: Supported Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)). The Deploy_Guide tells the reader to leave the setting to `package.json` and check the resolved version in the build log. `package.json` is not changed.
- **The build already targets Vercel.** `astro.config.mjs` uses `output: "static"` with `@astrojs/vercel` (`maxDuration: 60`), and every route in `src/pages/api/` sets `prerender = false`. The adapter writes `.vercel/output/config.json` with one `_render` route per endpoint and the prerendered `/os` and `/os/kit` pages under `.vercel/output/static/`. The existing build test runs one real build in a child process; this spec extends its assertions instead of adding a second build.

Decisions the requirements leave to the design:

- **Only the latest switch can be undone.** When the Environment_Host posts a switch Notification it dismisses the previous switch's Notification, so exactly one Undo is ever on screen for environments. `undoSwitch` also checks that the switch is still the latest one and does nothing otherwise, so a stale closure cannot rewind two switches.
- **An unpin also ends a Hold.** Picking a Pin clears the Hold (Requirement 5.4). Picking unpin clears it too, so an explicit unpin always hands the decision back to the clock and the calendar, as its Switch_Reason says.
- **The switch carries its own Undo data.** An Environment_Switch holds the previous Environment, the previous start instant and the previous Pin. `undoSwitch` needs nothing else, so the Undo is data that Property 1 can apply, not only a closure.
- **Times in reasons are formatted in the core.** `switchReason(sw, t, timeZone)` formats instants with `localTimeLabel` (24-hour clock, no leading zero, the Top_Bar's form) so the property test renders real sentences through the real catalog.
- **Environment_Use is counted by the Fitness_Recorder.** A Task starts exactly when an engine step adds an OpenTask for a genome id the previous state did not have. The recorder compares the two states in its existing step listener, so it counts what the engine counts and needs no new engine input.
- **A Look_Proposal remembers what it came from.** `detectLook` adds `signalIds` to its `LookProposal`; the LookHost stamps the genome before recording the proposal, so the `proposed` action and the `proposal` record carry `signalIds` and, when accepted, `generationId` (Requirement 10.9). Both fields are optional in the schema, so Spec 5 records still load.
- **A Forgotten_Selection is a separate record shape.** `SelectionRecordSchema` becomes a union of today's decided shape and a forgotten shape with `forgotten: true`, no Fitness_Summaries, and a `reason` with only its `metric`. `timeRecovered` skips forgotten Selections; the Specimen_Card and the Early_Result_Card show the forgotten line for them.
- **Reloads after a deletion keep the windows.** The Memory_Window waits for every host's write queue, reads the Profile's records, applies the plan, and calls `reload` on the Fitness_Recorder, the LookHost and the Environment_Host. Remounting would close the Memory_Window under the user's hand.
- **The Device_Record has its own database.** It lives in IndexedDB database `clayos-device` (store `device`, key `device`) through idb-keyval, apart from the Profile store's key space, and falls back to memory where IndexedDB is missing.
- **Genome `environments` lists count only by name.** The third group of Featured_Apps takes genomes that list the Environment's id (`"morning"`, `"study"`, `"night"`). The value `"any"` features an app nowhere, because an app that belongs everywhere comes first nowhere.
- **`WKST` is accepted and only sets the week start.** Requirements 2.6 and 2.14 accept `WKST`, so a rule that carries it (Apple Calendar often writes `WKST=SU`) is read, not skipped. The parser stores it as the rule's `wkst` weekday (Monday when absent) and uses it for one thing only: the start of each counted week when a `WEEKLY` rule has `BYDAY` and an `INTERVAL` greater than 1, as RFC 5545 section 3.3.10 defines. `DAILY` rules and every other step ignore it.

## Architecture

### Module map (structure.md boundaries)

```
src/
  core/                                   pure: no DOM, React or fetch; time and randomness injected
    time/local-time.ts                    localParts, localDateKey, localMinutes, localTimeLabel, mondayOf,
                                          addLocalDays, zonedToInstant, isValidTimeZone
    environments/
      config.ts                           ENVIRONMENT_CONFIG: the only file with the Morning_Window, Study_Words,
                                          App_Habit thresholds, import limits, Default_Looks, First_Up limit
      types.ts                            EnvironmentId, SwitchCause, StudyBlock, Hold, EnvironmentInput,
                                          EnvironmentDecision, EnvironmentState, EnvironmentSwitch, AppRule, LookChoice
      decide.ts                           ruleDecision, decideEnvironment                    (Req 3)
      switch.ts                           stepEnvironment, pinEnvironment, unpinEnvironment, undoSwitch   (Req 4, 5; Prop 1)
      reasons.ts                          switchTitle, switchReason, isOneSentence           (Req 4.3, 4.4; Prop 1)
      featured.ts                         appHabits, featuredApps                            (Req 6)
      looks.ts                            lookFor(state, environment), learnLook             (Req 7.1, 7.10 to 7.12)
      ics.ts                              parseIcs, ACCEPTED_RRULE_PARTS                     (Req 2.4 to 2.8, 2.14)
      records.ts                          EnvironmentRecordSchema, EnvironmentUseRecordSchema,
                                          StudyBlockRecordSchema, CalendarImportRecordSchema, load/save helpers
      index.ts
    memory/
      types.ts                            FactKind, FactSource, RecordRef, DerivedItem, LearnedFact,
                                          MemoryCollection, ProfileRecords, RecordPlan
      facts.ts                            listFacts(records, opts)                           (Req 8.5, 8.6)
      delete.ts                           planDeletion(records, factId, opts)                (Req 10, 11; Prop 2)
      edit.ts                             planEdit(records, factId, edit, opts)              (Req 9)
      plan.ts                             applyPlan, holdsRef, mergePlans
      index.ts
    evolution/
      mode.ts                             SettingsRecordSchema, DEFAULT_SETTINGS, effectiveMode, setAppMode (Req 12, 13; Prop 3)
      week-summary.ts                     weekSummary, shareText, shareJson, ShareJsonSchema (Req 16, 17; Prop 4)
      types.ts                            (edited) ForgottenSelection, SelectionEntry, EngineContext.modeOf
      selection.ts                        (edited) select() uses ctx.modeOf(species) when given
      records.ts                          (edited) SelectionRecordSchema = decided | forgotten
      time-recovered.ts                   (edited) skips forgotten Selections
    visual/
      lineage.ts                          (edited) "wear" action and LookChange kind; "proposed" carries provenance
      visual-records.ts                   (edited) proposal record gains optional signalIds, generationId
      look-detector.ts                    (edited) LookProposal gains signalIds
    store/profiles.ts                     (edited) isOwnProfileId
    genome/bindable.ts                    (edited) INTERNAL_COLLECTIONS gains four names
  shell/
    desktop/
      Desktop.tsx                         (edited) root: store boot, Device_Record, Active_Profile, <ProfileDesktop key>
      ProfileDesktop.tsx                  today's Desktop body, with `profileId` in place of DEMO_PROFILE_ID
      WindowMenu.tsx                      per-app Focused / Free menu in the Title_Bar        (Req 13)
      dock-order.ts                       orderDockTiles(tiles, featuredSpecies)              (Req 6.2, 6.3)
    environments/
      environment-host.ts                 createEnvironmentHost: state, ticks, switches, wears, habits, reload
      useEnvironmentHost.ts               React subscription
      EnvironmentMenu.tsx                 the menu under the Environment_Chip                (Req 5.3 to 5.6)
      FirstUpRow.tsx                      up to three launch tiles in the empty Work_Area     (Req 6.4, 6.5)
      calendar-import.ts                  importCalendarFile(file, deps), removeCalendar(deps) (Req 2)
    memory/
      MemoryWindow.tsx                    "What I know about you"                            (Req 8 to 10)
      memory-model.ts                     pure view model: groups, sentences, sources, dates, confirmations
      memory-actions.ts                   deleteFact / editFact: settle, read, plan, apply, reload
    settings/
      settings-host.ts                    createSettingsHost: System_Mode and App_Mode_Overrides in `settings`
      SettingsWindow.tsx                  Focused / Free, calendar, profile, Memory and Share entries (Req 14)
      SettingsIcon.tsx                    inline stroke SVG, 1.8px
    share/
      ShareWindow.tsx                     Share_Text, Share_JSON, copy controls               (Req 17)
      clipboard.ts                        copyText(text): "copied" | "manual"
    profile/
      device-record.ts                    DeviceRecordSchema, createDeviceRecordStore (idb-keyval db "clayos-device")
      profile-switch.ts                   startOwnProfile, installedAppsFor, OWN_PROFILE_DEFAULTS_FOR (Req 15; Prop 5)
      shell-collections.ts                SHELL_COLLECTIONS, defineShellCollections(store, profileId)
    topbar/EnvironmentChip.tsx, TopBar.tsx (edited) live Environment, pin icon, menu trigger
    dock/Dock.tsx                         (edited) Settings_Tile after the Visual_DNA_Tile; apps arrive ordered
    renderer/GenomeRenderer.tsx           (edited) `mode` prop decides whether the End_Message is drawn
    evolution/fitness-recorder.ts         (edited) Environment_Use counting, reload
    visual-dna/look-host.ts               (edited) wear, look-change listeners, isLatest, reload, proposal provenance
    evolution-lab/lab-model.ts, evolution/EarlyResultCard.tsx (edited) forgotten Selections
  i18n/en.json                            (edited) strings of this spec
  pages/os/_index.build.test.ts           (edited) Vercel output assertions
docs/PILOT.md                             the Pilot_Note
README.md                                 (edited) Deploy_Guide and link to the Pilot_Note
.env.example                              (edited) CLAYOS_CACHE_ONLY comment names `true`
```

Dependency rule, enforced by the existing scans with no scan change: `src/core/environments/` imports only `zod`, `src/core/time/`, `src/core/visual/visual-evolution-config.ts` and its own modules; `src/core/memory/` imports only `zod`, `src/core/time/`, `src/core/environments/`, `src/core/evolution/` and `src/core/visual/`. The Spec 1 core boundary scan already covers every file under `src/core/**` and reports React, `src/shell/`, `src/kit/`, `src/ai/`, `src/pages/` imports and the global `fetch` (Requirement 1.4); this spec adds fixture tests that place offending files under the two new folders.

### How a switch happens

```mermaid
sequenceDiagram
  participant T as Minute tick / open / import / pin
  participant H as Environment_Host
  participant E as Environment_Engine (core)
  participant L as LookHost
  participant A as Visual_Acceptance (core)
  participant N as Notifications
  T->>H: run()
  H->>E: stepEnvironment(state, {at, timeZone, blocks, switchId})
  E-->>H: {state', switch | null}
  alt switch
    H->>H: save Environment_State
    H->>L: wear(lookFor(state', to))
    L->>A: acceptVisual(current, applyGeneChanges(current, diff to target))
    alt accepted
      L->>L: lookReducer wear (replaced → available), applyTheme
      L-->>H: {kind: worn, changeId}
    else no-change
      L-->>H: {kind: already}
    else rejected / target gone
      L-->>H: {kind: kept, locked[]} or {kind: gone}
    end
    H->>N: dismiss previous switch note, add {title, Switch_Reason, Undo, Why this?}
  end
  N->>H: Undo pressed
  H->>E: undoSwitch(state, switch, at)  (Hold set, Pin restored)
  H->>L: undo(changeId)  (Look_Undo, or the Spec 5 too-late line)
```

The Environment_Host is the shell's one owner of the Environment_State, the way the LookHost owns the Visual_Lineage. It keeps the state in memory, writes the `environment` record through its own write queue, and is the only caller of the engine's step functions.

### How a deletion happens

```mermaid
flowchart TD
  D[Delete pressed] --> C{Confirm: sentence naming every Derived_Item}
  C -->|cancel| X[Nothing changes]
  C -->|confirm| S[await recorder.settled, lookHost.settled, envHost.settled]
  S --> R[read the Memory_Collections of the Active_Profile]
  R --> P[planDeletion core: removes + rewrites]
  P --> W[apply the plan to the DataStore]
  W --> RL[recorder.reload, lookHost.reload, envHost.reload]
  RL --> CUR{current look removed?}
  CUR -->|yes| TH[applyTheme nearest ancestor + Notification]
  CUR -->|no| OK
  TH --> OK[Memory_Window: fact gone, line Forgotten for good]
```

### Profiles as a remount

```mermaid
flowchart LR
  ROOT[Desktop root] -->|createIndexedDbStore| ST[(Profile store)]
  ROOT -->|createDeviceRecordStore| DR[(Device_Record)]
  ROOT -->|activeProfileId| PD["ProfileDesktop key=profileId"]
  PD --> FR[FitnessRecorder]
  PD --> LH[LookHost]
  PD --> EH[Environment_Host]
  PD --> SH[Settings host]
  PD --> AI[src/ai clients with profileId]
  SW[Settings_Window: Start your own / Back to the demo / Open my ClayOS] -->|switchProfile| ROOT
```

The root renders nothing of its own except the Top_Bar-less loading state of Spec 2 while the store and the Device_Record open. A new `key` unmounts the previous `ProfileDesktop` (its window state, its hosts, its intervals) and mounts one for the new Profile, which loads that Profile's records and applies its current Visual_Generation with `applyTheme(…, { animate: false })` (Requirement 15.4).

## Components and Interfaces

### Local time (`core/time/local-time.ts`)

```ts
export interface LocalParts { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number } // weekday 1 = Monday … 7 = Sunday
export function localParts(instant: Date, timeZone: string): LocalParts;
export function localDateKey(instant: Date, timeZone: string): string;           // "2026-12-03"
export function localMinutes(instant: Date, timeZone: string): number;            // 0 … 1439
export function localTimeLabel(instant: Date, timeZone: string): string;          // "7:00", "18:00", "21:05"
export function mondayOf(dateKey: string): string;                                // the Monday of that local week
export function addLocalDays(dateKey: string, days: number): string;
export function zonedToInstant(wall: { year: number; month: number; day: number; hour: number; minute: number; second: number }, timeZone: string): Date;
export function isValidTimeZone(timeZone: string): boolean;
```

Date keys are computed on `Date.UTC` values, so `addLocalDays` and `mondayOf` never depend on the device zone. `localTimeLabel` gives the same text as Spec 2's `formatTime` for the same instant and zone.

### Environment_Config (`core/environments/config.ts`)

```ts
export const ENVIRONMENT_CONFIG = {
  morningWindow: { startHour: 5, endHour: 10 },
  nightWindow: VISUAL_EVOLUTION_CONFIG.nightWindow,          // 21:00 to 05:00, from Spec 5 (Requirement 3.9)
  studyWords: ["study", "class", "lecture", "exam", "seminar", "lesson", "homework", "revision", "tutorial", "lab"],
  appHabit: { tasks: 3, withinDays: 14 },
  import: { maxBytes: 1_048_576, horizonDays: 180, maxBlocks: 2_000 },
  defaultLooks: { study: "visual-library", night: "visual-dusk" },
  homeLookDefault: "visual-arcilla-viva",
  firstUpLimit: 3,
} as const;
export type EnvironmentConfig = typeof ENVIRONMENT_CONFIG;
```

Every function of the Environment_Engine takes an optional `config` (this constant unless a test injects another), as `detectLook` does. No other file holds these numbers (Requirement 3.9).

### Environment types (`core/environments/types.ts`)

```ts
export const ENVIRONMENT_IDS = ["everyday", "morning", "study", "night"] as const;
export type EnvironmentId = (typeof ENVIRONMENT_IDS)[number];
export type SwitchCause = "pin" | "unpin" | "calendar" | "block-ended" | "clock-night" | "clock-morning" | "clock-day";

export interface StudyBlock { start: string; end: string }               // ISO instants, start < end; no text
export interface Hold { kept: EnvironmentId; undone: EnvironmentId }

export interface EnvironmentInput {
  at: Date;
  timeZone: string;
  blocks: readonly StudyBlock[];
  pin: EnvironmentId | null;
  hold: Hold | null;
  previous: EnvironmentId;
  config?: EnvironmentConfig;
}

export interface SwitchValues {
  at: string;              // the instant of the decision; quoted as a time by clock causes
  until?: string;          // calendar: end of the latest-ending Study_Block that holds `at`
  pinned?: EnvironmentId;  // pin: the pinned Environment
  unpinned?: EnvironmentId;// unpin: the Environment that was pinned
}

export interface EnvironmentDecision { environment: EnvironmentId; cause: SwitchCause; values: SwitchValues }

export interface LookChoice { generationId: string; setAt: string; by: "look-change" | "edit" }
export interface AppRule { environment: "morning" | "study" | "night" | "none"; setAt: string }

export interface EnvironmentState {
  current: EnvironmentId;
  since: string;
  pin: EnvironmentId | null;
  hold: Hold | null;
  homeLook: LookChoice | null;                                   // null: visual-arcilla-viva, nothing learned
  lookHabits: Partial<Record<"study" | "night", LookChoice>>;
  appRules: Readonly<Record<string, AppRule>>;                   // by species
}

export interface EnvironmentSwitch {
  id: string;
  from: EnvironmentId;
  to: EnvironmentId;
  cause: SwitchCause;
  values: SwitchValues;
  undo: { since: string; pin: EnvironmentId | null };            // what undoSwitch puts back besides `from`
}
```

### Decision (`core/environments/decide.ts`)

```ts
/** Criteria 3.4 to 3.7 only: no Pin, no Hold. */
export function ruleDecision(input: EnvironmentInput): EnvironmentDecision;
/** The full priority: Pin, then Hold, then the rules. Returns the Hold that is still in force, or null. */
export function decideEnvironment(input: EnvironmentInput): { decision: EnvironmentDecision; hold: Hold | null };
```

- **Rules (Requirements 3.4 to 3.7).** Among the Study_Blocks with `start ≤ at < end`, the one with the latest `end` gives `study` / `calendar` / `until = end`. Otherwise local minutes in `[21:00, 24:00)` or `[00:00, 05:00)` give `night` / `clock-night`; otherwise `[05:00, 10:00)` gives `morning` / `clock-morning`; otherwise `everyday` with `block-ended` when `previous === "study"` and `clock-day` otherwise.
- **Pin (3.2).** `pin !== null` gives the pinned Environment with `pin` and `values.pinned`.
- **Hold (3.3).** With no Pin and a Hold, the Hold applies while `ruleDecision(input).environment === hold.undone`: the decision is `hold.kept` (which is the Current_Environment, so no switch follows; cause and values are copied from the rule decision and never rendered) and the returned `hold` is the input Hold. When the rules decide anything else, the returned `hold` is `null` and the decision is the rule decision.
- Pure: reads time only from `input.at`, local time only from `input.timeZone` through `local-time.ts`, and returns a fresh object, so two runs on the same input are deep-equal (Requirement 3.8).

### Switches (`core/environments/switch.ts`)

```ts
export interface StepContext { at: Date; timeZone: string; blocks: readonly StudyBlock[]; switchId: string; config?: EnvironmentConfig }
export function stepEnvironment(state: EnvironmentState, ctx: StepContext): { state: EnvironmentState; switch: EnvironmentSwitch | null };
export function pinEnvironment(state: EnvironmentState, env: EnvironmentId, ctx: StepContext): { state: EnvironmentState; switch: EnvironmentSwitch | null };
export function unpinEnvironment(state: EnvironmentState, ctx: StepContext): { state: EnvironmentState; switch: EnvironmentSwitch | null };
export function undoSwitch(state: EnvironmentState, sw: EnvironmentSwitch): EnvironmentState;
```

- `stepEnvironment` calls `decideEnvironment` with `previous: state.current`. When the decided Environment equals `state.current` it returns the state with the new `hold` and `switch: null`, keeping `since` (Requirement 4.6). Otherwise it returns `current: decided`, `since: at`, the new `hold`, and a switch `{ id: switchId, from, to, cause, values, undo: { since: state.since, pin: state.pin } }` (Requirement 4.2).
- `pinEnvironment` sets `pin: env`, clears `hold` and steps; a change becomes a switch whose cause is `pin` (Requirement 5.4).
- `unpinEnvironment` clears `pin` and `hold` and steps; a change becomes a switch whose cause is replaced by `unpin`, with `values.unpinned` set to the former Pin (Requirement 5.5).
- `undoSwitch` does nothing unless `state.current === sw.to`. Otherwise it returns `current: sw.from`, `since: sw.undo.since`, `pin: sw.undo.pin` (so a `pin` switch loses the Pin it added and an `unpin` switch gets its Pin back), and `hold: { kept: sw.from, undone: sw.to }` (Requirement 4.5). Undoing is not a switch, so it returns no switch.
- The switch id is drawn by the Environment_Host from its injected `Random` and passed in, so the engine draws nothing.

### Reasons (`core/environments/reasons.ts`)

```ts
export function switchTitle(sw: EnvironmentSwitch, t: Translate): string;                       // "Switched to your Study environment"
export function switchReasonKey(sw: Pick<EnvironmentSwitch, "cause" | "to">): string;           // "environment.reason.calendar.study"
export function switchReason(sw: EnvironmentSwitch, t: Translate, timeZone: string): string;
/** Trimmed, non-empty, no line break, ends with ".", "!" or "?", and no sentence end before the last character. */
export function isOneSentence(text: string): boolean;
```

`switchReason` passes `{ time: localTimeLabel(at), until: localTimeLabel(until), name: t("environment.name.<to>"), pinned: t("environment.name.<pinned or unpinned>") }` to `t(switchReasonKey(sw), values)`. The catalog holds one key per pair the engine can produce: `pin.<each>`, `unpin.<each>`, `calendar.study`, `block-ended.everyday`, `clock-night.night`, `clock-morning.morning`, `clock-day.everyday` (Requirement 4.4). A missing key renders as the key itself, which `isOneSentence` rejects, so Property 1 also guards the catalog.

### Featured_Apps (`core/environments/featured.ts`)

```ts
export interface EnvironmentUse { species: string; environment: EnvironmentId; day: string; count: number; lastAt: string }
export function appHabits(uses: readonly EnvironmentUse[], now: Date, timeZone: string, config?: EnvironmentConfig): Map<string, Set<EnvironmentId>>;
export function featuredApps(input: {
  environment: EnvironmentId;
  uses: readonly EnvironmentUse[];
  rules: Readonly<Record<string, AppRule>>;
  installed: readonly { species: string; environments: readonly string[] }[];   // Installed_Apps order
  now: Date; timeZone: string; config?: EnvironmentConfig;
}): string[];                                                                    // species, Featured_Apps order
```

- A use counts when its `day` lies in the 14 local days ending today (`addLocalDays(today, -13) ≤ day ≤ today`). An App_Habit is a species and an Environment other than `everyday` with at least 3 counted Tasks (Requirement 6.6, glossary).
- `featuredApps` returns `[]` for `everyday`. Otherwise it walks three groups (App_Rule for it, App_Habit for it, `environments` lists it by name), skips species already placed and species whose App_Rule names another Environment or `"none"`, and orders each group by the 14-day count for that Environment (descending) and then by Installed_Apps order.

### Looks of an Environment (`core/environments/looks.ts`)

```ts
export function lookFor(state: EnvironmentState, env: EnvironmentId, config?: EnvironmentConfig): string;   // a generation id
export function learnLook(state: EnvironmentState, generationId: string, at: string, by: LookChoice["by"]):
  { state: EnvironmentState; replaced: { slot: "home" | "study" | "night"; previous: LookChoice | null } };
```

`lookFor` returns `homeLook?.generationId ?? "visual-arcilla-viva"` for Everyday and Morning, and `lookHabits[env]?.generationId ?? defaultLooks[env]` for Study and Night (Requirement 7.1). `learnLook` writes the slot of `state.current` (Home_Look for Everyday and Morning, the Look_Habit for Study and Night) and returns what it replaced, so the Environment_Host can put it back on a Look_Undo (Requirements 7.10 to 7.12).

### ICS_Parser (`core/environments/ics.ts`)

```ts
export const ACCEPTED_RRULE_PARTS = ["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "WKST"] as const;
export type IcsWeekday = "MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU";
/** A parsed RRULE inside the parser; not exported in results. */
interface ParsedRule {
  freq: "DAILY" | "WEEKLY";
  interval: number;                 // 1 when absent
  count: number | null;
  until: Date | null;               // inclusive
  byDay: readonly IcsWeekday[];     // empty when absent
  wkst: IcsWeekday;                 // "MO" when absent; read only for WEEKLY with BYDAY and interval > 1 (Req 2.14)
}
export interface ImportReport { events: number; studyBlocks: number; skipped: number }
export type IcsResult =
  | { ok: true; blocks: StudyBlock[]; report: ImportReport }        // blocks in start order, at most config.import.maxBlocks
  | { ok: false; error: "not-a-calendar" };
export function parseIcs(text: string, opts: { now: Date; timeZone: string; config?: EnvironmentConfig }): IcsResult;
```

The parser, step by step:

1. **Not a calendar.** No line equal to `BEGIN:VCALENDAR` (ignoring case and surrounding spaces) after unfolding → `not-a-calendar` (Requirement 2.8).
2. **Lines.** Normalize CRLF and CR to LF, unfold (remove every LF followed by one space or tab), split into content lines, and split each into name, parameters (quoted values kept whole) and value at the first `:` outside quotes. Lines between `BEGIN:VEVENT` and `END:VEVENT` form one event; other components (including `VTIMEZONE` and `VALARM` inside an event) are ignored.
3. **Times.** `DTSTART`, `DTEND`, `EXDATE` and `UNTIL` values of the form `YYYYMMDDTHHMMSSZ` are UTC; with a `TZID` parameter they are wall times in that zone through `zonedToInstant`; with neither they are floating wall times in `opts.timeZone` (Requirement 2.5). A `VALUE=DATE` parameter or an 8-digit value is all-day.
4. **Text.** `SUMMARY` and `CATEGORIES` are unescaped (`\\`, `\;`, `\,`, `\n`, `\N`); `CATEGORIES` is split on unescaped commas first. A Study_Word matches when it equals a token of `/[\p{L}\p{N}]+/gu` after `toLowerCase()` (Requirement 2.6).
5. **Skips (Requirement 2.7).** An event is counted in `skipped` and dropped when it is all-day, has no `DTSTART`, has neither `DTEND` nor `DURATION`, names a `TZID` for which `isValidTimeZone` is false, has an end not after its start, or has an `RRULE` whose `FREQ` is not `DAILY` or `WEEKLY`, whose parts are not all in `ACCEPTED_RRULE_PARTS`, whose `BYDAY` holds an ordinal (`1MO`), or whose `WKST` is not one of the seven two-letter weekdays. Events that pass but match no Study_Word are read and dropped without counting as skipped.
6. **Occurrences (Requirements 2.6, 2.14).** The duration is `DTEND − DTSTART` or the parsed `DURATION` (`P[n]W` or `P[n]DT[n]H[n]M[n]S`, a day counted as 24 hours). With no `RRULE` the event has one occurrence. `DAILY` steps the local date by `INTERVAL` days from `DTSTART`, keeping only `BYDAY` weekdays when given, and ignores `wkst`. `WEEKLY` steps by `INTERVAL` weeks from the start of `DTSTART`'s week, where a week starts on the rule's `wkst` weekday (Monday when `WKST` is absent): the local date of `DTSTART` moved back with `addLocalDays` to the nearest `wkst` weekday on or before it. In each counted week it takes each `BYDAY` weekday (or `DTSTART`'s own weekday), never before `DTSTART`. The week start changes the result only when `BYDAY` is given and `INTERVAL` is greater than 1; nothing else reads `wkst`. Each occurrence keeps `DTSTART`'s wall time in the event's zone, so a 9:00 class stays at 9:00 across a DST change. `COUNT` counts occurrences from `DTSTART` before `EXDATE` removes any; `UNTIL` is inclusive. Expansion stops after the horizon, `UNTIL` or `COUNT`, and after 100 000 candidate dates as a guard.
7. **Window.** An occurrence becomes a Study_Block when its start lies in `[now, now + 180 days]` (Requirement 2.4). Blocks are kept in a buffer that is sorted and cut to `maxBlocks` whenever it passes four times that size, so memory stays bounded for a 1 MB file; the result is the first 2 000 in start order and `report.studyBlocks` is the number found before the cut.
8. **Nothing else survives.** The function returns only `{ start, end }` pairs and three counts; no string from the file is returned (Requirement 2.11).

Known limits, stated in the Import_Report Notification only as counts: a `RECURRENCE-ID` override is read as a standalone event, so a moved class can appear at both times; `STATUS:CANCELLED` is not read; Windows zone names (`Pacific Standard Time`) are unknown `TZID`s and are skipped.

### Environment records (`core/environments/records.ts`)

Strict Zod schemas for the four Collections of Requirement 1 (see Data Models), plus:

```ts
export function loadEnvironmentState(records: readonly unknown[], now: Date): EnvironmentState;   // default: everyday since now, nothing set
export function toEnvironmentRecord(state: EnvironmentState): StoreRecord;
export function loadUses(records: readonly unknown[]): EnvironmentUse[];
export function loadStudyBlocks(records: readonly unknown[]): { blocks: StudyBlock[]; lastImport: CalendarImport | null };
export function studyBlockRecords(blocks: readonly StudyBlock[], importedAt: string, report: ImportReport): StoreRecord[];
```

A record that fails its schema is skipped, as Specs 4 and 5 do, so one corrupt record never blocks the Desktop.

### Effective_Mode (`core/evolution/mode.ts`)

```ts
export const SettingsRecordSchema = z.strictObject({
  id: z.literal("settings"),
  systemMode: z.enum(["focused", "free"]),
  appModes: z.record(z.string().min(1), z.enum(["focused", "free"])),
});
export type Settings = Pick<z.infer<typeof SettingsRecordSchema>, "systemMode" | "appModes">;
export const DEFAULT_SETTINGS: Settings = { systemMode: "focused", appModes: {} };
export function effectiveMode(settings: Settings, species: string): FitnessMode;
export function setAppMode(settings: Settings, species: string, mode: FitnessMode | null): Settings;   // null removes
export function setSystemMode(settings: Settings, mode: FitnessMode): Settings;
export function loadSettings(records: readonly unknown[]): Settings;                                   // DEFAULT_SETTINGS when absent (12.2)
```

`effectiveMode` reads `Object.hasOwn(settings.appModes, species)` so a species named `constructor` or `__proto__` behaves like any other (Requirements 13.5, 13.6). `setAppMode` returns a new object and copies every other entry unchanged.

**Selection wiring (Requirement 12.6).** `EngineContext` gains `modeOf?: (species: string) => FitnessMode`. In `select`, `const mode = ctx.modeOf?.(incumbent.species) ?? ctx.fitnessMode;` replaces `ctx.fitnessMode`; nothing else in the engine changes, and existing tests that pass only `fitnessMode` keep their meaning. The Desktop passes `modeOf: (s) => effectiveMode(settingsHost.get(), s)`, so the mode is the one in force when the Selection is decided and is stored on the Selection record.

**Renderer wiring (Requirements 12.4, 12.5).** `GenomeRenderer` gains `mode?: FitnessMode` (default `focused`). It keeps the reached state it has today (renamed `reached`) and draws `ended` only when `reached && mode === "focused"`. In `free`, blocks stay `ready`, no End_Message is drawn, and the Kit_Events are untouched because the kit pieces emit them before the renderer decides anything. A change of mode takes effect at the next render.

### Week summary and sharing (`core/evolution/week-summary.ts`)

```ts
export interface WeekSummary {
  weekStart: string; weekEnd: string;                 // local dates YYYY-MM-DD, Monday and Sunday
  appsCreated: number; tasksFinished: number; medianMinutesPerApp: number;
  selections: number; unbornSpecies: number;
  timeRecoveredMinutes: number; timeRecoveredIsEstimate: true;
}
export function weekSummary(input: {
  specimens: readonly Pick<Specimen, "species" | "enteredAt">[];
  tasks: readonly Pick<TaskRecord, "species" | "startedAt" | "durationMs" | "outcome">[];
  selections: readonly Pick<SelectionEntry, "at">[];
  unborn: readonly { savedAt: string }[];
  weeklyTimeRecoveredMs: number;
  now: Date; timeZone: string;
}): WeekSummary;
export const ShareJsonSchema: z.ZodType;            // strict; format 1 and the nine fields of Requirement 17.3
export function shareJson(summary: WeekSummary): string;                        // JSON.stringify(ShareJsonSchema.parse(…), null, 2)
export function shareText(summary: WeekSummary, t: Translate, locale: string): string;
```

- The Share_Week is `mondayOf(localDateKey(now))` to six days later; an instant is in it when its local date key lies between them, inclusive (Requirement 16.1).
- `appsCreated`: species whose earliest `enteredAt` is in the week (16.2). `tasksFinished`: finished Tasks that started in the week (16.3). `medianMinutesPerApp`: per species, the sum of `durationMs` of its Tasks that started in the week, in minutes; the median of those totals (mean of the two middle values for an even count), rounded to one decimal place; `0` when no species has one (16.4). `selections`: Selections with `at` in the week; `unbornSpecies`: `unborn` records with `savedAt` in the week (16.5). `timeRecoveredMinutes`: `Math.floor(max(0, ms) / 60 000)` (16.6).
- The input types carry no text field except `species`, which only groups and never reaches the output. `shareText` formats the two dates with `Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" })` on their `Date.UTC` values and every number with `Intl.NumberFormat(locale)`, into the one catalog sentence `share.text` (Requirement 17.2).

### Memory (`core/memory/`)

```ts
export const MEMORY_COLLECTIONS = ["environment", "environment-use", "visuals", "look-signals", "specimens", "tasks", "selections"] as const;
export type MemoryCollection = (typeof MEMORY_COLLECTIONS)[number];
export type ProfileRecords = Readonly<Record<MemoryCollection, readonly StoreRecord[]>>;

/** A stored thing. `part` names an entry inside a record (an App_Rule, a Look_Habit, a Selection's numbers). */
export interface RecordRef { collection: MemoryCollection; id: string; part?: string }

export type FactKind = "app-habit" | "look-habit" | "look-signal" | "look-proposal" | "fitness-pattern";
export type FactSource = "learned" | "set-by-you" | "you-changed-look" | "i-changed-look" | "from-use-of-app";

export type FactSubject =
  | { kind: "app-habit"; species: string; environment: "morning" | "study" | "night" | "none"; rule: boolean; tasks: number }
  | { kind: "look-habit"; slot: "home" | "study" | "night"; generationId: string; generationName: string | null }
  | { kind: "look-signal"; at: string; dimmed: boolean; enlarged: boolean }
  | { kind: "look-proposal"; pattern: LookPattern; signals: number; generationId: string | null; generationName: string | null }
  | { kind: "fitness-pattern"; species: string; summary: FitnessSummary };

export type DerivedItem =
  | { kind: "featured-place"; species: string; environment: EnvironmentId }       // computed, never stored
  | { kind: "future-wears"; slot: "home" | "study" | "night" }                     // computed, never stored
  | { kind: "look-proposal"; ref: RecordRef }
  | { kind: "generation"; ref: RecordRef; name: string }
  | { kind: "selection-numbers"; ref: RecordRef }
  | { kind: "cause-numbers"; ref: RecordRef }
  | { kind: "trial-counts"; trialId: string; refs: RecordRef[] };

export interface LearnedFact {
  id: string; kind: FactKind; source: FactSource; date: string;    // date = newest Evidence instant
  subject: FactSubject; evidence: RecordRef[]; derived: DerivedItem[];
}

export interface RecordPlan {
  removes: readonly RecordRef[];                                     // whole records (no `part`)
  puts: readonly { collection: MemoryCollection; record: StoreRecord }[];
}
export interface MemoryOptions { now: Date; timeZone: string; shipped: readonly VisualGenome[]; t: Translate; config?: EnvironmentConfig }

export function listFacts(records: ProfileRecords, opts: MemoryOptions): LearnedFact[];
export function planDeletion(records: ProfileRecords, factId: string, opts: MemoryOptions): RecordPlan;
export function planEdit(records: ProfileRecords, factId: string, edit: FactEdit, opts: MemoryOptions): RecordPlan;
export type FactEdit = { kind: "app-habit"; environment: "morning" | "study" | "night" | "none" } | { kind: "look-habit"; generationId: string };
export function applyPlan(records: ProfileRecords, plan: RecordPlan): ProfileRecords;
export function holdsRef(records: ProfileRecords, ref: RecordRef, opts: MemoryOptions): boolean;
```

Fact ids are stable strings built from their Evidence, so a fact keeps its id between renders: `app-habit:<species>:<env>`, `app-rule:<species>`, `look-habit:<slot>`, `look-signal:<id>`, `look-proposal:<record id>`, `fitness-pattern:<species>`.

**What each fact is made of (Requirement 8.5).**

| Fact | Evidence | Derived_Items | Source | Date |
|---|---|---|---|---|
| App_Habit (species, env) with no App_Rule overriding it | every `environment-use` record of that species and env, any day | its place among that env's Featured_Apps | Learned from use | newest `lastAt` |
| App_Rule (species) | `environment/environment-state` part `appRules.<species>` | its place among the Featured_Apps of the rule's env | Set by you | `setAt` |
| Look_Habit (study, night) or Home_Look set by the user | `environment/environment-state` part `lookHabits.<env>` or `homeLook` | future wears of that slot | Learned from use (`by: look-change`) or Set by you (`by: edit`) | `setAt` |
| Look_Signal | `look-signals/<id>` | every `proposal` record whose `signalIds` hold it, and their Derived_Items | You changed the look | `at` |
| Look_Proposal | `visuals/proposal:…` | its `generationId` generation and every device-born generation that descends from it through `parents[0]` | I changed the look | `at` |
| Fitness_Pattern (species with ≥ 1 Task_Record) | every `tasks` record of the species | each decided Selection's numbers, each `lost` Cause_Of_Death sentence of a Fossil of the species, the running Trial's counts | From how you use {app} | newest `startedAt` |

An App_Habit of a species that has an App_Rule is still listed: it is still data ClayOS holds, and listing it is what lets the user delete it (Requirement 8.3). `listFacts` reads no clock and no randomness; the 14-day window comes from `opts.now` (Requirement 8.6). Generation names come from the lineage built with `loadLineage(opts.shipped, records.visuals)`.

**Deletion plans (Requirements 10.3 to 10.8, 11.1).**

- `app-habit` (habit): remove its Environment_Use records. `app-habit` (rule): rewrite the Environment_State without `appRules[species]`.
- `look-habit`: rewrite the Environment_State without that Look_Habit, or with `homeLook: null`. The current look is not touched (10.4).
- `look-signal`: remove the signal and merge the plan of every proposal that counted it (10.5).
- `look-proposal`: build the lineage, take the proposal's generation and every non-shipped generation whose first-parent chain reaches it, remove their `gen:` records and the proposal record. When the current generation is among them, the nearest ancestor of the current generation (by first-parent chain) that remains becomes current, else `visual-arcilla-viva`; the plan carries the resulting `visuals` rewrites from `diffVisualRecords(toVisualRecords(before), toVisualRecords(after))` (10.6, 10.7).
- `fitness-pattern`: remove every Task_Record of the species; rewrite every decided Selection of the species as a Forgotten_Selection (no summaries, `reason: { metric }`, `sentence: t("memory.forgotten.selection")`); rewrite each Fossil of the species whose cause is `lost` with `sentence: t("evolution.cause.lost", { other, sentence: t("memory.forgotten.cause") })`, where `other` is the survivor's version from the Selection. Specimens, Lineage_Graph edges and the Trial itself are kept (11.7); a running Trial keeps going with its Tasks deleted, so `trialTasks` counts zero for both versions (10.8).
- `mergePlans` unions removes and keeps the last put per record, so a signal counted by two proposals yields one coherent `visuals` rewrite.

**Edit plans (Requirement 9).** `app-habit` → set `appRules[species] = { environment, setAt: now }`, and for a habit fact also remove the Environment_Use records of that species for the env it named (9.3). `look-habit` → set the slot to `{ generationId, setAt: now, by: "edit" }` (9.5). Only these two kinds accept an edit; any other `factId` returns an empty plan.

`holdsRef` answers "is this still stored": a whole record exists, or the `part` is present (an App_Rule key, a Look_Habit slot, a Selection that still has summaries, a `lost` cause whose sentence still differs from the forgotten one). Property 2 is stated with it.

### Settings host (`shell/settings/settings-host.ts`)

```ts
export interface SettingsHost {
  get(): Settings;
  subscribe(listener: (s: Settings) => void): () => void;
  setSystemMode(mode: FitnessMode): void;                  // Requirement 12.3
  setAppMode(species: string, mode: FitnessMode | null): void;   // Requirements 13.3, 13.4
}
export function createSettingsHost(deps: { store: DataStore; profileId: string; initial: readonly unknown[] }): SettingsHost;
```

Each change goes through `setSystemMode` / `setAppMode` of `mode.ts` and one `put` of the `settings` record on a small write queue (a failed write keeps the memory value and the next change rewrites the whole record).

### Environment_Host (`shell/environments/environment-host.ts`)

```ts
export interface EnvironmentHost {
  getState(): EnvironmentView;                 // state, blocks, last import, current reason, featured species
  subscribe(listener: (v: EnvironmentView) => void): () => void;
  run(): void;                                 // Requirement 4.1
  pin(env: EnvironmentId): void;               // 5.4
  unpin(): void;                               // 5.5
  undo(switchId: string): void;                // 4.5, 7.8, 7.9
  setStudyBlocks(blocks: StudyBlock[], importedAt: string, report: ImportReport): Promise<void>;   // 2.9
  clearStudyBlocks(): Promise<void>;           // 2.13
  reload(records: { environment: readonly unknown[]; studyBlocks: readonly unknown[] }): void;     // 11.2
  stop(): void;
  settled(): Promise<void>;
}
export function createEnvironmentHost(deps: {
  store: DataStore; profileId: string; clock: Clock; random: Random; timeZone: string; t: Translator;
  scheduler: Scheduler; lookHost: LookHost;
  initial: { environment: readonly unknown[]; studyBlocks: readonly unknown[] };
  notify: (n: ShellNotification) => void; dismiss: (id: string) => void;
}): EnvironmentHost;
```

- **When it runs (4.1).** `start` (inside `createEnvironmentHost`) runs once with `clock.now()`; the injected Spec 3 `Scheduler` checks every second and runs on each new minute; `setStudyBlocks`, `clearStudyBlocks`, `pin` and `unpin` run right after their change. Each run passes `deps.timeZone` (the device zone from `Intl.DateTimeFormat().resolvedOptions().timeZone`).
- **On a switch (4.2, 4.3, 7.1 to 7.6).** Save the state; call `lookHost.wear(lookFor(state, to))`; dismiss the previous switch Notification; post `{ id: "env-switch-<id>", title: switchTitle, reason: switchReason, undo: () => host.undo(id), explanation? }` where `explanation` is set only for a kept look: `environment.look.kept.locked` with the labels of the Locked_Genes that differ (gene tile labels from `visual.gene.*`), `environment.look.kept.gone` when the target is not in the lineage, or `environment.look.kept.other` for any other rejection.
- **Undo (4.5, 7.8, 7.9).** `undoSwitch`, save, then, when the switch had a wear, `lookHost.undo(wearChangeId)`; the LookHost applies the Look_Undo when that wear is still the latest Look_Change and otherwise posts the Spec 5 `visual.undo.too-late.*` Notification and keeps the look.
- **Learning looks (7.10 to 7.12).** The host subscribes to `lookHost.onLookChange`. A change with `user: true` calls `learnLook(state, currentId, at, "look-change")`, saves, and remembers `{ changeId → replaced slot and previous LookChoice }` in memory. `lookHost.onLookUndo(changeId)` puts the remembered value back. Wears, proposals and Look_Undos arrive with `user: false` and teach nothing.
- **Featured view (6.2 to 6.4).** `getState().featured` is `featuredApps` over the recorder's Environment_Use, the App_Rules, the Installed_Apps' genomes and `clock.now()`, recomputed when any input changes.

### LookHost edits (`shell/visual-dna/look-host.ts`)

```ts
export type WearOutcome =
  | { kind: "worn"; changeId: string }
  | { kind: "already" }
  | { kind: "kept"; reason: RejectionReason }        // locked, contrast, bounds or invalid
  | { kind: "gone" };
export interface LookHost {
  // … Spec 5 methods unchanged …
  wear(targetId: string): WearOutcome;                                                     // Requirements 7.2 to 7.5
  isLatest(changeId: string): boolean;
  onLookChange(listener: (c: { changeId: string; currentId: string; user: boolean; at: string }) => void): () => void;
  onLookUndo(listener: (changeId: string) => void): () => void;
  reload(records: readonly unknown[], signals: readonly LookSignal[]): { currentRemoved: boolean; removedName: string | null };
}
```

- **`wear`.** `gone` when no generation has `targetId`. Otherwise build `changes = GENE_PATHS.filter(differs).map((path) => ({ path, value: geneValue(target, path) }))`, run `acceptVisual(current, applyGeneChanges(current, changes))`: `no-change` → `already`; any other rejection → `kept` with the reason; accepted → dispatch `lookReducer(prev, { type: "wear", changeId, id: targetId, at })` and `commit` without a Notification (the switch Notification covers it, 7.3). No Look_Signal is recorded and the detector is not run (7.7).
- **`lookReducer` gains a `wear` action.** It is `restore` with one difference: the replaced generation gets `status: "available"` with no `replacedAt` and no `cause` (7.4). The history entry is `{ kind: "wear", … }` with the same `Former` fields as `restore`, so `undo` puts both generations back exactly as it does for a restore. `loadLineage` already accepts `available` for born and shipped records.
- **Change listeners.** `commit` calls the `onLookChange` listeners after every applied `born`, `restore` and `wear`, with `user: true` only for `editGene`, `ask` and `restore` (the User_Look_Changes). `undo` calls `onLookUndo(changeId)` after an applied undo.
- **Proposal provenance (10.9).** `runDetector` stamps the genome before dispatching `proposed`, so the action carries `signalIds: proposal.signalIds` and, when accepted, `generationId: genome.id`. `detectLook` fills `signalIds` with the ids of the signals that made the pattern (the dimming signals inside the night window, or the enlarging signals).
- **`reload`.** Rebuilds the lineage with `loadLineage`, clears the Undo history (its entries may name removed generations; their Notification Undos then do nothing), resets the `persisted` record map to the given records, re-applies the theme when `currentId` changed, and reports whether the previous current generation is gone so the caller posts `memory.look-removed.*` (10.7).

### Fitness_Recorder edits (`shell/evolution/fitness-recorder.ts`)

```ts
export interface FitnessRecorderDeps {
  // … Spec 4 and 5 fields …
  currentEnvironment: () => EnvironmentId;
  timeZone: string;
  initialUses?: readonly EnvironmentUse[];
}
export interface FitnessRecorder {
  // … Spec 4 and 5 methods …
  getEnvironmentUse(): readonly EnvironmentUse[];
  reload(next: { state: EvolutionState; uses: readonly EnvironmentUse[] }): void;
}
```

In the loop's step listener, every genome id that has an OpenTask in `step.state` and none in the previous state is a Task start: the recorder adds one to the use `(species, currentEnvironment(), localDateKey(at, timeZone))`, sets `lastAt`, and puts the record on its existing write queue (Requirement 6.1). `reload` replaces the loop's state through a new `EvolutionLoop.reset(state)` (state replaced, listeners kept, a mutation answer still in flight is applied to the new state as any input is), sets `persisted` to that state so the next diff starts from what the plan wrote, and replaces the use map.

### Calendar import (`shell/environments/calendar-import.ts`)

```ts
export async function importCalendarFile(file: File, deps: { host: EnvironmentHost; clock: Clock; timeZone: string; t: Translator; notify: (n: ShellNotification) => void }): Promise<void>;
export async function removeCalendar(deps: { host: EnvironmentHost }): Promise<void>;
```

`file.size > 1 048 576` → `calendar.too-large.*` and nothing else (2.3). Otherwise `await file.text()` (local, no network, 2.2), `parseIcs`; `not-a-calendar` → `calendar.unreadable.*` (2.8); success → `host.setStudyBlocks(blocks, now, report)`, which removes every earlier block record, writes the new ones and the import record, and runs the engine; then `calendar.imported.*` quoting `report.studyBlocks` and `report.skipped`, or `calendar.imported-none.*` naming the first three Study_Words when none was found (2.9, 2.10). The `File` object and its text go out of scope when the function returns.

### Profiles (`shell/profile/`)

```ts
// device-record.ts
export const DeviceRecordSchema = z.strictObject({ format: z.literal(1), activeProfileId: z.string(), ownProfileId: z.string().nullable() });
export interface DeviceRecordStore { read(): Promise<DeviceRecord | null>; write(r: DeviceRecord): Promise<void> }
export function createDeviceRecordStore(): DeviceRecordStore;            // idb-keyval db "clayos-device", store "device"; memory fallback
export function resolveActiveProfile(r: DeviceRecord | null): string;   // own id only when isOwnProfileId, else DEMO_PROFILE_ID (15.8)

// profile-switch.ts
export function ownProfileDefaults(): { collection: string; record: StoreRecord }[];   // settings + evolution meta (pilotMode: true)
export async function startOwnProfile(deps: { store: DataStore; device: DeviceRecordStore; random: Random }): Promise<string>;
export function installedAppsFor(profileId: string, saved: readonly InstalledApp[]): InstalledApp[];   // demo: DEMO_APPS + saved; own: saved only

// shell-collections.ts
export const SHELL_COLLECTIONS: readonly CollectionSchema[];   // the Spec 2 to 5 list plus environment, environment-use, study-blocks, settings
export function defineShellCollections(store: DataStore, profileId: string): void;
```

`startOwnProfile` draws the id with `createProfile(random)`, defines `SHELL_COLLECTIONS` in that Profile (schemas are structure, not data), puts `ownProfileDefaults()` (Requirements 15.2, 15.3), and writes `{ format: 1, activeProfileId: id, ownProfileId: id }`. The root then sets the Active_Profile with a one-shot `welcome` flag, and the new `ProfileDesktop` posts `profile.born.*` and focuses the Request_Bar (15.6). Only the demo Profile reads `DEMO_APPS` and the Demo_Genomes; `installedAppsFor` is the only place that decides it (15.5).

### Shell surfaces

- **Environment_Chip (5.1, 5.2).** Becomes a `<button aria-haspopup="menu" aria-expanded>` with the dot color of the Current_Environment (`--clay-dot-sage` Everyday, `--clay-dot-honey` Morning, `--clay-dot-clay` Study, `--clay-color-ink` Night), the name from `environment.name.<id>`, `environment.since` with `formatTime(since)`, and, while pinned, a drawn pin icon with the accessible name `environment.pinned`. The Top_Bar receives the Environment view instead of `startedAt`.
- **Environment_Menu (5.3 to 5.6).** A `role="menu"` panel under the chip: the Switch_Reason of the Current_Environment as plain text, one `menuitemradio` per Environment (`environment.menu.pin`, checked when pinned) and, while pinned, `environment.menu.unpin`. Arrow keys move between items, Tab moves out and closes, Escape closes and returns focus to the chip; every item is at least 44 × 44 px.
- **Dock (6.2, 6.3, 14.1).** `orderDockTiles(tiles, featured)` puts the tiles whose species is featured first, in Featured_Apps order, then the others in their own order; Everyday passes `[]` and the order is unchanged. `PlaceholderFeature` gains `"settings"`; the Settings_Tile follows the Visual_DNA_Tile with `SettingsIcon` (a sliders glyph, 1.8 px stroke) and `dock.settings`.
- **First_Up_Row (6.4, 6.5).** Rendered inside the Work_Area while `state.windows.length === 0` and `featured.length > 0`: the label `environment.first-up` ("First up this morning") and up to three tiles (monogram, App_Title, `dock.open-app` name) that call the same `openTile` as the Dock.
- **Window_Menu (13.1 to 13.4).** A Title_Bar action on app windows with a species: a 44 × 44 button with a drawn three-dot icon named `window.menu`, opening a `role="menu"` with `menuitemradio` items `window.mode.follow`, `window.mode.focused`, `window.mode.free`, the current one checked. Picks call `settingsHost.setAppMode(species, mode | null)`.
- **Settings_Window (14.2, 14.3).** Placeholder window `settings` (width 520). In order: the Focused / Free radio group with its two lines (12.1); the calendar section (count of stored blocks, `Intl` date of the last import, "Import calendar (.ics)" as a button that clicks a hidden `<input type="file" accept=".ics,text/calendar">`, "Remove calendar"); the profile section ("Start your own ClayOS" with `profile.start.line`, or "Back to the demo", or "Open my ClayOS", per 15.1 and 15.7); and the "What I know about you" and "Share my week" buttons, which open or focus the `memory` and `share` windows.
- **Memory_Window (8, 9, 10).** Placeholder window `memory` (width 640). `buildMemoryModel(facts, { t, locale, appTitle, generationName })` returns groups in Fact_Kind order with facts newest first, each with its sentence, its Fact_Source label and its date (`Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hourCycle: "h23" })`). Edit is offered only for `app-habit` and `look-habit`: a radio list of Morning, Study, Night and "none", or of the generations of the lineage that pass `checkAa`. Delete opens an inline confirmation with `confirmSentence(fact)` naming each stored Derived_Item (look names, "its selections' numbers"), a "Forget it" and a "Keep it" button; after the plan is applied the row is replaced by `memory.gone` for this session. All text is rendered as React text nodes (8.8).
- **Share_Window (17).** Placeholder window `share` (width 560): the Share_Text paragraph, the Share_JSON in a `<pre>` in Geist Mono, "Copy text" and "Copy JSON", the line `share.never-sent`. `copyText` tries `navigator.clipboard.writeText` and returns `copied`; on a missing API or a rejection it returns `manual`, and the window shows a read-only `<textarea>` with the text selected and `share.copy-manual`.

Every surface takes its strings from the catalog, its colors from CSS variables, font sizes from the scale (12, 13, 14, 15, 17, 20, 26), spacing in multiples of 4 px, icons as inline stroke SVG at 1.8 px, and keeps the system cursor. Text sits only on the pairs Spec 2 measured as AA in every Shipped_Generation (`ink` or `muted` on `surface`, `ground` or `field`; `onAccent` on `accent`; `life` on `lifeSoft`). Below 640 px of Work_Area width the Settings, Memory and Share windows stack their sections in one column and wrap the Share_JSON, so nothing scrolls sideways at 390 px (Requirement 20.5).

### Desktop wiring

- **Root (15.4, 15.8).** `Desktop` opens the Profile store (as today), the Device_Record store, resolves the Active_Profile with `resolveActiveProfile`, and renders `<ProfileDesktop key={profileId} profileId={profileId} store={…} feed={…} welcome={…} onSwitchProfile={…} />`. `switchProfile(id)` writes the Device_Record and sets the id.
- **ProfileDesktop.** Today's Desktop body with every `DEMO_PROFILE_ID` replaced by `profileId`: `defineShellCollections(store, profileId)`; the reads for Spec 4 and 5 hosts plus `environment`, `environment-use`, `study-blocks` and `settings`; the Fitness_Recorder with `modeOf`, `currentEnvironment` and `initialUses`; the LookHost; then the Environment_Host (after the LookHost, so the first wear has a host); the Settings host; the Birth, Mutation and Visual clients with `profileId` (15.5); the news feeder for `profileId`.
- **Internal_Collections (1.2).** `INTERNAL_COLLECTIONS` grows to the eleven names of Requirement 1.2, so `isBindableGenome` refuses the four new ones and the Birth_Client and Mutation_Client, which already filter with this list, never send them.

## Data Models

### Store records

| Collection | Record id | Fields |
|---|---|---|
| `environment` | `environment-state` | `current`, `since`, `pin` (EnvironmentId or null), `hold` (`{ kept, undone }` or null), `homeLook` (LookChoice or null), `lookHabits` (`{ study?, night? }` of LookChoice), `appRules` (species → `{ environment, setAt }`) |
| `environment-use` | `use:<env>:<YYYY-MM-DD>:<species>` | `species`, `environment`, `day`, `count`, `lastAt` |
| `study-blocks` | `block-<0001…2000>` | `kind: "block"`, `start`, `end` (ISO instants) |
| `study-blocks` | `calendar-import` | `kind: "import"`, `at`, `found`, `skipped` |
| `settings` | `settings` | `systemMode` (`focused` \| `free`), `appModes` (species → mode) |
| `visuals` | `proposal:<pattern>@<at>` | (edited) Spec 5 fields plus optional `signalIds: string[]` and `generationId: string` |
| `selections` | `<sel id>` | (edited) Spec 4 decided shape, or the forgotten shape below |
| Device_Record (db `clayos-device`) | `device` | `format: 1`, `activeProfileId`, `ownProfileId` (string or null) |

Every schema is a strict Zod object (`z.strictObject`), so an unknown field fails the record and the loader skips it. Block ids are sequential in start order, so an import draws no randomness and two imports of the same file write the same records. The four new Collections hold no user-typed text: species names come from genomes, and every other field is an id, an instant, a count or an enum (Requirement 2.11).

```ts
// core/evolution/types.ts (edited)
export interface ForgottenSelection {
  id: string; species: string; mode: TrialMode; at: string;
  incumbentId: string; candidateId: string; survivorId: string; fossilId: string;
  fitnessMode: FitnessMode; forgotten: true;
  reason: { metric: SelectionMetric };
  sentence: string;                                   // t("memory.forgotten.selection")
}
export type SelectionEntry = Selection | ForgottenSelection;
export function isForgotten(s: SelectionEntry): s is ForgottenSelection;
// EvolutionState.selections: readonly SelectionEntry[]

// core/evolution/records.ts (edited)
export const SelectionRecordSchema = z.union([DecidedSelectionRecordSchema, ForgottenSelectionRecordSchema]);
```

The decided shape is today's schema unchanged, and it cannot carry `forgotten`; the forgotten shape requires `forgotten: true` and cannot carry summaries or reason numbers. So the summaries and numbers are absent only in a Forgotten_Selection (Requirement 11.6). `select` still produces only decided Selections. `timeRecovered` skips `isForgotten` entries; `lab-model.ts` and `EarlyResultCard` show `sentence` and no numbers for them; `undoSelection` works on both shapes because it reads only ids and statuses.

### Own_Profile_Defaults

```ts
[
  { collection: "settings", record: { id: "settings", systemMode: "focused", appModes: {} } },
  { collection: "specimens", record: { id: "evolution-meta", kind: "meta", pilotMode: true, nextSpecimenNumber: 1 } },
]
```

`fromRecords` already reads `pilotMode` from the meta record, so background Trials of an Own_Profile use the `pilot` Trial_Mode with no engine change (Requirement 15.3).

### Share_JSON

```ts
export const ShareJsonSchema = z.strictObject({
  format: z.literal(1),
  weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  weekEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  appsCreated: z.int().min(0),
  tasksFinished: z.int().min(0),
  medianMinutesPerApp: z.number().min(0),
  selections: z.int().min(0),
  unbornSpecies: z.int().min(0),
  timeRecoveredMinutes: z.int().min(0),
  timeRecoveredIsEstimate: z.literal(true),
});
```

### I18n catalog growth (`src/i18n/en.json`)

New keys follow the flat dotted convention checked by `en.test.ts`. Every reason is one sentence; titles are a few words.

| Key | English |
|---|---|
| `environment.name.everyday` / `.morning` / `.study` / `.night` | Everyday / Morning / Study / Night |
| `environment.since` | since {time} |
| `environment.pinned` | Pinned |
| `environment.chip` | {name} environment, since {time}. Open the environment menu |
| `environment.menu.label` / `.pin` / `.unpin` | Environment / Keep {name} / Unpin and let the clock decide |
| `environment.switched.title` | Switched to your {name} environment |
| `environment.reason.calendar.study` | Study block in your calendar until {until}. |
| `environment.reason.block-ended.everyday` | Your study block ended, so everything is back in its usual place. |
| `environment.reason.clock-night.night` | It's {time}, so the lights go down and your evening apps come first. |
| `environment.reason.clock-morning.morning` | It's {time}, so your morning apps come first and everything else can wait. |
| `environment.reason.clock-day.everyday` | It's {time}, so every app is back in its usual place. |
| `environment.reason.pin.<env>` (4) | You pinned {name}, so it stays until you unpin it. |
| `environment.reason.unpin.<env>` (4) | You unpinned {pinned}, so the clock and your calendar decide again. |
| `environment.look.kept.locked` | I kept your look because you locked {genes}. |
| `environment.look.kept.gone` | I kept your look because the one this environment wears is gone. |
| `environment.look.kept.other` | I kept your look because the other one wouldn't be readable here. |
| `environment.first-up` | First up |
| `calendar.import` / `.remove` | Import calendar (.ics) / Remove calendar |
| `calendar.status` / `.status.none` | {count} study {count:block\|blocks} · imported {date} / No calendar yet. |
| `calendar.imported.title` / `.reason` | Calendar read on this device / I found {found} study {found:block\|blocks} and skipped {skipped} {skipped:event\|events}. |
| `calendar.imported-none.reason` | I found no study blocks; I look for words like {w1}, {w2} or {w3}. |
| `calendar.too-large.title` / `.reason` | That calendar is too big / I read files up to 1 MB, so I kept the calendar you had. |
| `calendar.unreadable.title` / `.reason` | I can't read that file / It isn't a calendar I can read, so I kept the one you had. |
| `memory.title` / `.intro` | What I know about you / Everything I've learned about you. Edit or delete anything. |
| `memory.empty` | Nothing yet. What I learn from how you use ClayOS will appear here. |
| `memory.group.<kind>` (5) | Apps and moments / Looks for moments / Look changes / Looks I made / How you use your apps |
| `memory.source.<source>` (5) | Learned from use / Set by you / You changed the look / I changed the look / From how you use {app} |
| `memory.fact.app-habit` / `.app-rule` / `.app-rule.none` | {app} comes first in your {env} environment. / You set {app} to come first in {env}. / You set {app} to never come first on its own. |
| `memory.fact.look-habit` / `.home-look` / `.look-gone` | Your {env} environment wears {look}. / Everyday and Morning wear {look}. / a look that's no longer here |
| `memory.fact.look-signal.dimmed` / `.enlarged` / `.changed` | You dimmed the look at {time}. / You made the text larger. / You changed the look. |
| `memory.fact.look-proposal.night` / `.text` | I dimmed the night from {count} of your changes. / I made the text larger from {count} of your changes. |
| `memory.fact.fitness-pattern` | {app}: {count} {count:task\|tasks}, about {seconds} s each. |
| `memory.edit` / `.delete` / `.save` / `.cancel` | Edit / Delete / Save / Cancel |
| `memory.edit.none` | None of them |
| `memory.confirm.<kind>` (5) | Forget this? {app} stops coming first in {env}. / Forget this? {env} goes back to wearing {look}. / Forget this? These looks go too: {looks}. / Forget this? These looks are removed too: {looks}. / Forget this? {app}'s task history goes, and its selections keep only who survived. |
| `memory.confirm.yes` / `.no` | Forget it / Keep it |
| `memory.gone` | Forgotten for good. |
| `memory.forgotten.selection` / `.cause` | This version survived; the numbers were forgotten. / the numbers were forgotten. |
| `memory.look-removed.title` / `.reason` | {name} is gone / You asked me to forget where it came from, so I went back to {back}. |
| `memory.delete-failed.title` / `.reason` | I couldn't forget all of it / Some of it is still stored, so try once more. |
| `settings.title` / `.mode.label` | Settings / Focused or Free |
| `settings.mode.focused` / `.free` | Focused: apps that can end, end. / Free: apps never end on their own. |
| `settings.open-memory` / `.open-share` | What I know about you / Share my week |
| `dock.settings` | Open Settings |
| `window.menu` / `window.mode.follow` / `.focused` / `.free` | Options for {title} / Follow system / Focused / Free |
| `profile.start` / `.start.line` | Start your own ClayOS / It starts empty and the demo stays. Your own ClayOS can grow 10 apps and 20 mutations a day. |
| `profile.back-to-demo` / `.open-own` | Back to the demo / Open my ClayOS |
| `profile.born.title` / `.reason` | Your ClayOS was born / Ask for the first app you need. |
| `profile.unsaved.title` / `.reason` | I'll forget this choice / This browser didn't save it, so next time you'll start in the demo. |
| `share.title` / `.text` | Share my week / Week of {start} to {end}: {apps} {apps:app\|apps} created, {tasks} {tasks:task\|tasks} finished, {median} min per app, {selections} {selections:selection\|selections}, {unborn} unborn {unborn:species\|species}, ~{minutes} min given back (estimate). |
| `share.copy-text` / `.copy-json` / `.copied` / `.copy-manual` | Copy text / Copy JSON / Copied. / Your browser didn't let me copy, so the text is selected for you to copy. |
| `share.never-sent` | ClayOS never sends this anywhere. Copy it and share it yourself if you want. |

The existing `environment.default.name` and `environment.default.since` stay for Spec 2's tests; the Top_Bar stops reading them.

### Deploy_Guide, Pilot_Note and `.env.example`

- **`README.md` gains "Deploy to Vercel"** (Requirements 19.2 to 19.7): import the repository in Vercel; keep the Astro preset and `npm run build`; leave the Node version to the `engines` field of `package.json` (`>=22.23.4`) and check the resolved major in the build log; set the four variables below in Project Settings → Environment Variables; set a hard monthly spend limit in the Anthropic Console before sharing the link; keep the key only in Vercel and in a local `.env`; deploy; open `/api/health` and check the models, `cacheOnly` and the request count; check locally with `npm run build` then `npm run preview`; and a link to `docs/PILOT.md`.

| Variable | Value | What it does |
|---|---|---|
| `ANTHROPIC_API_KEY` | your key (no default) | Empty means Cache_Only_Mode: every answer comes from the cached demo responses. |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | The model for births, mutations and visual mutations. |
| `ANTHROPIC_FALLBACK_MODEL` | `claude-haiku-5-5` | Used when the main model errors, is overloaded or is retired. |
| `CLAYOS_CACHE_ONLY` | `true` to enable | Never call a model, even with a key. |

- **`.env.example`** keeps its four names with no secret value and its comment becomes `# Set to true to answer only from the cached demo responses and never call the model.` (19.5).
- **`docs/PILOT.md`, "How to try ClayOS"** (Requirement 18): the tagline and one honest line ("the OS layer of ClayOS, running as a web app"); the five steps; pilot mode (a mutation after 5 Tasks, a decision after 5 Tasks per version), the reason and Undo on every change, the 10 births and 20 mutations a day; what stays on the device and what reaches the model (request text, genomes, aggregate numbers), "What I know about you", and that "Share my week" is never sent; what ClayOS can't build yet in `product.md`'s words; how to report a problem through the repository's issues. No key, no personal data, no claim of a kernel or a full operating system.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The requirements fix the testing budget at these five properties. Each comes from one criterion, and the property reflection found no redundancy between them: the switch reason and Undo (4.7), complete deletion (11.9, which also covers 11.3), mode isolation (13.6), the empty Own_Profile (15.9) and the anonymous share (17.8).

### Property 1: Every Environment_Switch has a one-sentence reason and an Undo

*For any* sequence of operations (minute ticks at arbitrary instants in an arbitrary IANA time zone, replacing the Study_Blocks with an arbitrary set, pinning any Environment, unpinning, and undoing the latest switch) applied from any starting Environment_State through `stepEnvironment`, `pinEnvironment`, `unpinEnvironment` and `undoSwitch`, every Environment_Switch produced has `from ≠ to`, its `switchReason(sw, t, timeZone)` rendered through the real `en.json` catalog satisfies `isOneSentence` (trimmed, non-empty, no line break, exactly one sentence end, at the end), and applying `undoSwitch` to the state right after it makes `sw.from` the Current_Environment again.

**Validates: Requirements 4.7**

### Property 2: Deleting a Learned_Fact removes it and everything derived from it

*For any* Profile records holding facts of all five Fact_Kinds (App_Rules, Environment_Use, Look_Habits and a Home_Look, Look_Signals, proposal records with `signalIds` and `generationId`, device-born Visual_Generations descending from them, Specimens, Task_Records and Selections) and *for any* Learned_Fact `f` in `listFacts(records)`, after `applyPlan(records, planDeletion(records, f.id))` the facts listed from the result contain neither `f.id` nor any fact whose Evidence shares a ref with `f.evidence`, and `holdsRef` is false for every ref in `f.evidence` and for every stored Derived_Item ref of `f`.

**Validates: Requirements 11.9**

### Property 3: A per-app override wins for that app only

*For any* System_Mode, any App_Mode_Override map (including species such as `__proto__` and `constructor`), and any species `s`, `effectiveMode(settings, s)` equals `settings.appModes[s]` when `s` has its own entry and `settings.systemMode` otherwise; and *for any* species `s` and choice `m ∈ {focused, free, none}`, `setAppMode(settings, s, m)` leaves `effectiveMode` of every other species unchanged.

**Validates: Requirements 13.6**

### Property 4: Share my week holds no raw event, item title or typed text

*For any* Profile contents whose text fields (species, genome ids and requests, App_Titles, item titles and store record values, Selection sentences, Unborn_Species request texts, Task ids) are drawn from marker strings that cannot occur in the `share.*` catalog lines or in formatted numbers and dates, and *for any* instant and time zone, neither `shareText(weekSummary(…), t, "en")` nor `shareJson(weekSummary(…))` contains any marker, and the Share_JSON parses with the strict `ShareJsonSchema`.

**Validates: Requirements 17.8**

### Property 5: A new Own_Profile holds no Demo_Data

*For any* demo Profile contents (arbitrary records in every Collection of `SHELL_COLLECTIONS` under `DEMO_PROFILE_ID`) and *for any* `Random` seed, after `startOwnProfile` on that store, every Collection of the new Profile that is not a System_Source_Collection holds exactly the records of `ownProfileDefaults()` (the `settings` record and the evolution meta record with `pilotMode: true`) and nothing else, and `installedAppsFor(newId, appsReadFromThatProfile)` is empty.

**Validates: Requirements 15.9**

## Error Handling

| Situation | What happens | What the user sees |
|---|---|---|
| `.ics` file over 1 048 576 bytes | Not read, not parsed; earlier Study_Blocks kept (2.3) | `calendar.too-large.*` |
| File without `BEGIN:VCALENDAR` (any other text, binary, empty) | `parseIcs` returns `not-a-calendar`; blocks kept (2.8) | `calendar.unreadable.*` |
| `file.text()` rejects (file moved, permission) | Treated as unreadable; blocks kept | `calendar.unreadable.*` |
| Events with an unsupported rule, unknown `TZID`, no end, all-day | Skipped and counted (2.7) | Count in `calendar.imported.reason` |
| Calendar with no Study_Word | Earlier blocks replaced by none | `calendar.imported-none.reason` with three words |
| Store write of the Environment_State, a use, the settings or blocks fails | Memory value kept; the next write of that host rewrites the whole record | Nothing; the Spec 2 memory-only Notification covers a missing IndexedDB |
| Corrupt `environment`, `settings` or `study-blocks` record | Skipped by the strict loader; defaults used (Everyday since now, `focused`, no blocks) | Nothing |
| A wear's target generation is gone from the lineage | Look kept (7.5) | Switch Notification with `environment.look.kept.gone` behind "Why this?" |
| A wear touches a Locked_Gene or fails AA or bounds | Look kept (7.5) | `environment.look.kept.locked` naming the genes, or `.other` |
| Undo of a switch after the look changed again | Environment undone; look kept (7.9) | Spec 5 `visual.undo.too-late.*` |
| A stale switch Undo (a newer switch exists) | `undoSwitch` ignores it; its Notification was already dismissed | Nothing |
| Deletion plan write fails part-way | Remaining writes still tried; hosts reloaded from what the store holds; the fact stays listed if its Evidence survived | `memory.delete-failed.*` ("I couldn't forget all of it" / "Some of it is still stored, so try once more.") |
| Deletion removes the current look | Nearest remaining ancestor or Arcilla viva applied (10.7) | `memory.look-removed.*` |
| Clipboard API missing or the write rejects | Text selected in a read-only field (17.5) | `share.copy-manual` |
| Device_Record unreadable or names a bad id | Demo Profile opened (15.8) | Nothing |
| Device_Record write fails on "Start your own" | The Own_Profile is still opened for this session; next start opens the demo | `profile.unsaved.*` ("I'll forget this choice" / "This browser didn't save it, so next time you'll start in the demo.") |
| `npm run build` with no environment variables | Endpoints read env only per request, so the build never needs a key (19.1) | Health_Endpoint reports `cacheOnly: true` when deployed without a key |

No new error reaches a server endpoint: everything in this spec runs on the device, and no new route is added.

## Testing Strategy

Every test uses fakes: the Spec 3 `FakeAiProvider` where a client is involved, `createInMemoryStore` for the `DataStore`, `fixedClock` or `scriptedClock` for time, `createRandom(seed)` for randomness, a fake `Scheduler` for minute ticks, and `fake-indexeddb` for the Device_Record store. No test calls the Anthropic API or the network; the fetch passed to clients is a spy that answers from fixtures. Tests live next to the code as `*.test.ts` and property tests as `*.prop.test.ts`, and run with `npm test` (`vitest run`).

### Property-based tests (fast-check, ≥ 100 runs each)

Each property is one test, configured with `{ numRuns: 100 }` or more, and tagged with a comment in the form `// Feature: clayos-adapt, Property <n>: <property text>`.

| Property | File | Generators |
|---|---|---|
| 1. Switch reason and Undo | `src/core/environments/switch.prop.test.ts` | `arbEnvironmentScript`: a starting state, a zone from a fixed list of IANA names (UTC, Europe/Madrid, America/New_York, Asia/Kolkata, Pacific/Auckland), and up to 40 operations (tick at an instant within 21 days, set 0 to 6 blocks with start < end, pin any Environment, unpin, undo latest) |
| 2. Complete deletion | `src/core/memory/delete.prop.test.ts` | `arbProfileRecords`: built on `arbAppGenome`, `arbVisualGenome` and the Spec 4 Task_Record arbitraries; 0 to 4 species, uses over 20 days, rules and habits, 0 to 8 signals, proposals referencing subsets of them, chains of 0 to 4 device-born generations, decided Selections and `lost` Fossils |
| 3. Mode isolation | `src/core/evolution/mode.prop.test.ts` | `fc.dictionary` of species to modes with `__proto__`, `constructor` and `toString` mixed in, a System_Mode, a species and a choice |
| 4. Anonymous share | `src/core/evolution/week-summary.prop.test.ts` | Marker strings `zq` + 6 to 12 lowercase letters placed in every text field; instants spread over three weeks; the zone list above |
| 5. Empty Own_Profile | `src/shell/profile/profile-switch.prop.test.ts` | `arbRecord` from the Spec 1 store arbitraries placed in every `SHELL_COLLECTIONS` entry of the demo Profile, plus a `fc.integer` seed |

### Example and integration tests (a few per surface)

- **Environment_Engine** (`decide.test.ts`, `switch.test.ts`, `reasons.test.ts`): window edges at 04:59, 05:00, 09:59, 10:00, 20:59, 21:00; overlapping blocks pick the later end; `block-ended` only after Study; Pin beats a block; Hold kept at 21:30 after undoing a 21:00 switch and released the next morning; undo of a `pin` switch clears the Pin and of an `unpin` switch restores it; the same script twice gives deep-equal output (3.8); `ENVIRONMENT_CONFIG.nightWindow` is the Spec 5 object (3.9).
- **Featured_Apps** (`featured.test.ts`): 2 Tasks give no habit and 3 do; a use 14 local days ago is out and 13 days ago is in; group order rule → habit → `environments`; App_Rule `none` excludes; `"any"` features nowhere; Everyday returns `[]`.
- **ICS_Parser** (`ics.test.ts`, fixtures under `src/core/environments/testing/`): UTC, `TZID=Europe/Madrid` and floating forms of the same class; a weekly class across the October DST change keeps 9:00 local; `WEEKLY;BYDAY=MO,WE;COUNT=6` with one `EXDATE`; `DAILY;INTERVAL=2;UNTIL=…` inclusive; folded and escaped `SUMMARY`; `CATEGORIES:Class,Work`; the RFC 5545 `WKST` example (parsed with `now` at 1997-08-01), `DTSTART;TZID=America/New_York` Tuesday 1997-08-05 09:00 with `FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU`, gives August 5, 10, 19 and 24 with `WKST=MO` (and with no `WKST`) and August 5, 17, 19 and 31 with `WKST=SU` (2.14); a `DAILY` rule gives the same blocks with and without `WKST=SU`; skipped counts for all-day, `FREQ=MONTHLY`, `WKST=XX`, `TZID=Mars/Olympus`, missing end; no `BEGIN:VCALENDAR`; the 2 000 cut keeps the earliest; the result holds no string from the file.
- **Environment_Host** (`environment-host.test.ts`, jsdom, real LookHost over an in-memory store): opening at 22:00 switches to Night, wears Dusk and posts one Notification with an Undo; opening with Night stored at 22:00 keeps `since` and posts nothing; a new switch dismisses the previous switch Notification; Undo restores Everyday and Arcilla viva; Undo after a hand edit posts the too-late line and keeps the look; a lock on `colors.ground` keeps the look and the explanation names Ground; a picked generation during Night sets Night's Look_Habit and its Look_Undo puts the old habit back.
- **LookHost wear** (`look-host.test.ts`, extended): an accepted wear calls `acceptVisual` once, marks the replaced generation `available` with no cause, records no Look_Signal and posts no Notification; `no-change` returns `already`; a missing target returns `gone`; `reload` after a proposal deletion falls back to the nearest ancestor.
- **Fitness_Recorder** (`fitness-recorder.test.ts`, extended): a `taskStarted` under Morning writes `use:morning:<day>:<species>` with count 1, the next Task makes it 2, a `step` writes nothing; `reload` replaces the state and the next diff writes nothing.
- **Mode wiring**: `select` with `modeOf` returning `free` for one species stores `fitnessMode: "free"` (12.6); `GenomeRenderer` in `free` reaching `allRead` stays `ready` with no End_Message while the sink still receives `taskFinished`, and in `focused` draws it (12.4, 12.5); a missing `settings` record reads as `focused` (12.2).
- **Memory** (`facts.test.ts`, `delete.test.ts`, `edit.test.ts`, `memory-model.test.ts`): one fixture Profile yields each fact kind with its source and date; deleting a Fitness_Pattern keeps every Specimen and lineage edge, turns Selections into Forgotten_Selections that pass the schema, and makes `timeRecovered` count none of that species' Tasks (11.4, 11.6, 11.7); deleting a Look_Signal leaves `detectLook` with nothing to count (11.5); editing an App_Habit to Night writes the rule and removes the Morning uses (9.3); the confirmation names the looks that go; a species named `<img src=x>` renders as text (8.8).
- **Memory actions** (`memory-actions.test.ts`, integration, jsdom): delete waits for the hosts, writes the plan, reloads them, shows `memory.gone`; a failing `remove` shows `memory.delete-failed.*`.
- **Week summary** (`week-summary.test.ts`): Monday 00:00 and Sunday 23:59 in Europe/Madrid are in, the next Monday 00:00 is out; odd and even medians; rounding to one decimal; zero apps gives `0`; `shareJson` with an extra field fails the schema.
- **Surfaces** (jsdom with Testing Library): the Environment_Chip shows the dot, name, `since` and the pin icon; the Environment_Menu moves with arrow keys, closes on Escape and returns focus; the Dock puts Featured_Apps first and adds the Settings_Tile after the Visual_DNA_Tile; the First_Up_Row shows at most three tiles only with no window open; the Window_Menu marks the current choice and "Follow system" removes the override; the Settings_Window shows its sections in order, the calendar count and date, and the right profile control for each state; the Share_Window copies through a stubbed `navigator.clipboard` and falls back to a selected read-only field when it rejects; every new control has an accessible name and a 44 px target.
- **Profiles** (`device-record.test.ts`, `profile-switch.test.ts`, `Desktop.profile.test.tsx`): `resolveActiveProfile` for no record, a bad id and a valid id (15.8); "Start your own" closes the open windows, shows an empty Dock, posts `profile.born.*` and focuses the Request_Bar (15.4, 15.6); a birth from the Own_Profile sends its id in the request body (15.5).
- **Boundaries and docs**: scan fixtures under `src/core/environments/` and `src/core/memory/` that import React or call `fetch` are reported (1.4); `INTERNAL_COLLECTIONS` has the eleven names (1.2); `en.test.ts` checks every key of this spec exists and every `environment.reason.*` line is one sentence; a docs smoke test checks `docs/PILOT.md` (title, steps, limits, the issues link, no `sk-ant-` string, no "kernel" claim), the README deploy section (the four variables, the spend limit, `/api/health`, `npm run build` and `npm run preview`, the link to the Pilot_Note), and `.env.example` (four names, no values for the key, the comment names `true`).
- **Build** (`src/pages/os/_index.build.test.ts`, extended): the existing child-process build runs with an environment that has none of the four variables, succeeds, and `.vercel/output/config.json` routes `/api/birth`, `/api/mutate`, `/api/visual`, `/api/news` and `/api/health` to `_render`, while `.vercel/output/static/os/index.html` and `.vercel/output/static/os/kit/index.html` exist (19.1).

### Why only five properties

The requirements fix the budget at five, placed where a bug would break a promise ClayOS makes to the user: that it always says why it changed the moment and lets you undo it, that "forget" really forgets, that one app's setting never leaks into another, that a fresh ClayOS holds nothing from the demo, and that "Share my week" never carries your words. The ICS_Parser, the Week_Summary arithmetic and the Featured_Apps ordering vary with input too, but their failures are visible and recoverable, so they get boundary examples instead. The demo path (a judge opening at night, the Dusk wear, the Undo) is covered by the Environment_Host integration test with the real LookHost.

# Implementation Plan: ClayOS Adapt

## Overview

This plan makes ClayOS adapt to the moment and gets it ready for real people, in an order that keeps the suite green after every task. It starts with the pure core: local time helpers, the Environment_Config and types, the catalog strings, then the Environment_Engine (decision, switches, reasons) with Property 1 written as soon as switches and reasons exist. Featured_Apps, the looks of an Environment, the environment records and the ICS_Parser (with the `WKST` example) follow. The evolution core gains `effectiveMode` (Property 3), the Forgotten_Selection and the Week_Summary (Property 4); the visual core gains the `wear` action and proposal provenance; the Memory module computes facts and deletion plans (Property 2). The shell then gets the profile modules (Property 5), the settings host, the LookHost and Fitness_Recorder edits and the Environment_Host, then the surfaces (Environment_Chip and menu, Dock order and Settings_Tile, First_Up_Row, Window_Menu, Memory, Share and Settings windows), and the Desktop is split into a root and `ProfileDesktop`. Deployment readiness closes the plan: the build test runs with no environment variables, `docs/PILOT.md`, the README deploy section and the `.env.example` comment.

All code is TypeScript with `strict: true`. The five property tests use fast-check with `numRuns` of at least 100, live in `*.prop.test.ts` files next to the code, and carry the tag `// Feature: clayos-adapt, Property {n}: {property text}`. Core tests run in the default `node` environment, which also shows the core needs no browser globals (Requirement 3.1). Shell and component tests run in jsdom, opted in per file with `// @vitest-environment jsdom`. Every test uses fakes: the Spec 3 `FakeAiProvider` where a client is involved, `createInMemoryStore`, `fixedClock` or `scriptedClock`, `createRandom(seed)`, a fake `Scheduler` (the `every(fn, ms)` shape of `src/shell/birth/birth-handler.ts`) and `fake-indexeddb` for the Device_Record. No test calls the Anthropic API, the network, or reads `.env`.

A few small points fixed here because the existing code needs them:

- **New dependencies are optional until the Desktop wires them.** `FitnessRecorderDeps.currentEnvironment` defaults to `() => "everyday"`, `GenomeRenderer`'s `mode` defaults to `focused`, `EngineContext.modeOf` is optional, and the LookHost methods are additive, so the existing Spec 2 to 5 tests stay green until task 14.1 passes the real values.
- **Index files are written once per wave.** `src/core/environments/index.ts` is created in 3.3 and extended in 4.1, and `src/core/memory/index.ts` is created in 8.4; earlier tests import their modules directly.
- **All new strings land in one task (1.4)**, so `en.json` is written once and the core property tests can render through the real catalog with `createTranslator`.
- **The build test strips the environment.** The child-process build in `src/pages/os/_index.build.test.ts` runs with none of the four variables and with Vite's `envDir` pointed at an empty temporary directory, so the local `.env` is not read either; the existing no-key assertion scans the output for the `sk-ant-` prefix instead of the per-run test key.

## Tasks

- [ ] 1. Lay the foundations
  - [ ] 1.1 Implement `src/core/time/local-time.ts`
    - `localParts`, `localDateKey`, `localMinutes`, `localTimeLabel`, `mondayOf`, `addLocalDays`, `zonedToInstant` and `isValidTimeZone` as typed in the design
    - `Intl.DateTimeFormat` with an explicit `timeZone` and `hourCycle: "h23"`; weekday 1 = Monday to 7 = Sunday; date keys computed on `Date.UTC` values so `mondayOf` and `addLocalDays` never depend on the device zone; `localTimeLabel` gives the Top_Bar's form (24-hour, no leading zero, "7:00", "21:05")
    - `zonedToInstant` with the two-pass offset correction; a wall time inside a spring-forward gap comes out one gap later; `isValidTimeZone` is false when the `Intl.DateTimeFormat` constructor throws `RangeError`
    - No `Date.now()`, argument-less `new Date()` or `Math.random()`, so the Spec 1 determinism scan passes with no change; `src/core/visual/look-detector.ts` is left unchanged
    - _Requirements: 3.1, 20.6_

  - [ ] 1.2 Grow the Internal_Collections and add `isOwnProfileId`
    - `src/core/genome/bindable.ts`: `INTERNAL_COLLECTIONS` becomes the eleven names of Requirement 1.2 (`apps`, `unborn`, `specimens`, `tasks`, `selections`, `visuals`, `look-signals`, `environment`, `environment-use`, `study-blocks`, `settings`), so `isBindableGenome` refuses the four new ones and the Birth_Client and Mutation_Client, which already filter with this list, never send them
    - `src/core/store/profiles.ts`: `isOwnProfileId(id)`, true only for `own-` followed by 16 lowercase hex characters, the Spec 3 `ProfileId` rule
    - The existing Spec 3, 4 and 5 tests stay green unchanged
    - _Requirements: 1.2, 15.8_

  - [ ] 1.3 Implement `src/core/environments/config.ts` and `src/core/environments/types.ts`
    - `ENVIRONMENT_CONFIG` exactly as in the design (`morningWindow` 5 to 10, `nightWindow` taken from `VISUAL_EVOLUTION_CONFIG.nightWindow`, the ten `studyWords`, `appHabit` 3 Tasks in 14 days, `import` limits 1 048 576 bytes, 180 days, 2 000 blocks, `defaultLooks` Study `visual-library` and Night `visual-dusk`, `homeLookDefault` `visual-arcilla-viva`, `firstUpLimit` 3) and `type EnvironmentConfig`. No other file holds these numbers
    - `types.ts`: `ENVIRONMENT_IDS`, `EnvironmentId`, `SwitchCause`, `StudyBlock`, `Hold`, `EnvironmentInput`, `SwitchValues`, `EnvironmentDecision`, `LookChoice`, `AppRule`, `EnvironmentState` and `EnvironmentSwitch` as typed in the design
    - Both files import only `zod`, `src/core/time/` and `src/core/visual/visual-evolution-config.ts`
    - _Requirements: 3.1, 3.9_

  - [ ] 1.4 Add this spec's strings to `src/i18n/en.json`
    - Every key of the design's catalog table, flat and dotted, matching the `KEY_PATTERN` of `src/i18n/en.test.ts`, in the voice of `.kiro/steering/voice.md`: `environment.name.*`, `.since`, `.pinned`, `.chip`, `.menu.*`, `.switched.title`, one `environment.reason.<cause>.<env>` per pair the engine can produce (`calendar.study`, `block-ended.everyday`, `clock-night.night`, `clock-morning.morning`, `clock-day.everyday`, `pin.<each of the four>`, `unpin.<each of the four>`), `environment.look.kept.*`, `environment.first-up`; `calendar.*`; `memory.*` (title, intro, empty, groups, sources, fact sentences, edit, confirmations, gone, forgotten lines, look-removed, delete-failed); `settings.*`; `dock.settings`; `window.menu` and `window.mode.*`; `profile.*`; `share.*`
    - Plurals use the translator's `{name:one|other}` form; every reason is one sentence and every title a few words, with no streaks, guilt or badges. The existing `environment.default.*` keys stay. Do not create `es.json`
    - _Requirements: 2.3, 2.8, 2.9, 2.10, 4.3, 4.4, 5.2, 5.4, 5.5, 5.6, 6.4, 7.6, 8.2, 8.4, 8.7, 9.6, 10.2, 10.7, 10.10, 12.1, 13.1, 13.2, 14.1, 15.1, 15.6, 17.1, 17.2, 17.4, 17.5, 17.6, 20.1, 20.2_

  - [ ] 1.5 Write example tests for local time, the Internal_Collections and the catalog
    - `src/core/time/local-time.test.ts`: `localParts` and `localTimeLabel` for one instant in UTC, Europe/Madrid and Asia/Kolkata ("7:00", "21:05", no leading zero); `mondayOf` of a Sunday and of a Monday; `addLocalDays` across a month and a year end; `zonedToInstant` for 09:00 in Europe/Madrid before and after the October DST change, and a wall time in the March gap coming out one hour later; `isValidTimeZone` true for `America/New_York`, false for `Mars/Olympus` and `Pacific Standard Time`
    - `src/core/genome/bindable.test.ts` (extended): `INTERNAL_COLLECTIONS` holds the eleven names, and a genome reading `environment`, `environment-use`, `study-blocks` or `settings` is not bindable
    - `src/i18n/en.test.ts` (extended): every key of this spec exists and matches the key pattern; every `environment.reason.*` value is exactly one sentence; every `.title` key under `calendar`, `memory`, `profile` and `share` has a matching one-sentence `.reason`
    - _Requirements: 1.2, 3.1, 4.4, 20.2, 20.6_

- [ ] 2. Build the Environment_Engine
  - [ ] 2.1 Implement `src/core/environments/decide.ts`
    - `ruleDecision(input)`: among Study_Blocks with `start ≤ at < end`, the latest `end` gives `study` / `calendar` / `until`; else local minutes in the Night_Window give `night` / `clock-night`; else the Morning_Window gives `morning` / `clock-morning`; else `everyday` with `block-ended` when `previous === "study"` and `clock-day` otherwise
    - `decideEnvironment(input)`: a Pin gives the pinned Environment with `pin` and `values.pinned`; with no Pin and a Hold, the Hold applies while `ruleDecision` decides `hold.undone` (decision `hold.kept`, Hold returned); otherwise the Hold is released (`null`) and the rule decision is returned
    - Reads time only from `input.at`, local time only from `input.timeZone` through `local-time.ts`, takes an optional `config`, draws no randomness, and returns fresh objects
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_

  - [ ] 2.2 Implement `src/core/environments/switch.ts`
    - `stepEnvironment`, `pinEnvironment`, `unpinEnvironment` and `undoSwitch` with `StepContext` as typed in the design
    - `stepEnvironment` keeps `since` and returns `switch: null` when the decision equals `state.current`; otherwise sets `current`, `since: at`, the new Hold, and a switch `{ id: switchId, from, to, cause, values, undo: { since, pin } }`
    - `pinEnvironment` sets the Pin, clears the Hold and steps; `unpinEnvironment` clears the Pin and the Hold, steps, and turns a change into an `unpin` switch with `values.unpinned`
    - `undoSwitch` does nothing unless `state.current === sw.to`; otherwise restores `from`, `undo.since` and `undo.pin` and sets the Hold `{ kept: sw.from, undone: sw.to }`, returning no switch. The switch id is passed in, never drawn
    - _Requirements: 3.8, 4.2, 4.5, 4.6, 5.4, 5.5_

  - [ ] 2.3 Implement `src/core/environments/reasons.ts`
    - `switchTitle(sw, t)` from `environment.switched.title` with the new Environment's name
    - `switchReasonKey(sw)` → `environment.reason.<cause>.<to>`; `switchReason(sw, t, timeZone)` passes `time` and `until` formatted with `localTimeLabel`, `name` and `pinned` from `environment.name.*`
    - `isOneSentence(text)`: trimmed, non-empty, no line break, ends with `.`, `!` or `?`, and no sentence end before the last character; a missing catalog key (rendered as the key itself) fails it
    - _Requirements: 4.3, 4.4, 4.7_

  - [ ] 2.4 Add the environment generators to `src/core/environments/testing/arbitraries.ts`
    - `arbEnvironmentState` (any current Environment, Pin, Hold and `since`) and `arbEnvironmentScript`: a starting state, a zone from UTC, Europe/Madrid, America/New_York, Asia/Kolkata and Pacific/Auckland, and up to 40 operations (tick at an instant within 21 days, set 0 to 6 Study_Blocks with start before end, pin any Environment, unpin, undo the latest switch)
    - A `runScript(script, t)` helper that drives `stepEnvironment`, `pinEnvironment`, `unpinEnvironment` and `undoSwitch` with switch ids from `createRandom(seed)` and returns every switch with the state right after it
    - _Requirements: 4.7_

  - [ ] 2.5 Write property test for switch reasons and Undo
    - **Property 1: Every Environment_Switch has a one-sentence reason and an Undo**
    - `src/core/environments/switch.prop.test.ts`, `numRuns` at least 100, over `arbEnvironmentScript` and `createTranslator(en)` on the real `src/i18n/en.json`: every switch produced has `from ≠ to`; `switchReason(sw, t, timeZone)` satisfies `isOneSentence`; `undoSwitch` applied to the state right after the switch makes `sw.from` the Current_Environment again
    - **Validates: Requirements 4.7**

  - [ ] 2.6 Write example tests for the decision, switches and reasons
    - `src/core/environments/decide.test.ts`: window edges at 04:59, 05:00, 09:59, 10:00, 20:59 and 21:00 in Europe/Madrid; overlapping Study_Blocks pick the later end; `block-ended` only after Study; a Pin beats a running block; a Hold kept at 21:30 after undoing a 21:00 switch and released the next morning; the same input twice gives deep-equal results that are not the same object; `ENVIRONMENT_CONFIG.nightWindow` is the Spec 5 `VISUAL_EVOLUTION_CONFIG.nightWindow` object
    - `src/core/environments/switch.test.ts`: no switch and the same `since` when the decision is unchanged; undo of a `pin` switch clears the Pin and undo of an `unpin` switch restores it; a stale undo (a newer switch exists) changes nothing; pinning clears a Hold; the same script twice gives deep-equal switches
    - `src/core/environments/reasons.test.ts`: the `calendar` reason reads "Study block in your calendar until 18:00." and the `clock-night` reason quotes "21:00"; `switchTitle` names the Environment; `isOneSentence` rejects "", "Two. Sentences.", a line break and a bare key
    - _Requirements: 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 4.3, 4.4, 4.5, 4.6, 5.4, 5.5_

- [ ] 3. Compute Featured_Apps, looks and environment records
  - [ ] 3.1 Implement `src/core/environments/featured.ts`
    - `EnvironmentUse`, `appHabits(uses, now, timeZone, config?)` (a use counts when its `day` is within the 14 local days ending today; a habit is a species and a non-Everyday Environment with at least 3 counted Tasks)
    - `featuredApps(input)`: `[]` for Everyday; otherwise the App_Rule group, then the App_Habit group, then genomes whose `environments` list names the Environment (the value `"any"` features nowhere), skipping placed species and species whose App_Rule names another Environment or `none`, each group ordered by the 14-day count descending and then by Installed_Apps order
    - _Requirements: 6.2, 6.3, 6.6_

  - [ ] 3.2 Implement `src/core/environments/looks.ts`
    - `lookFor(state, env, config?)`: the Home_Look (else `visual-arcilla-viva`) for Everyday and Morning, the Look_Habit else the Default_Look for Study and Night
    - `learnLook(state, generationId, at, by)` writes the slot of `state.current` (Home_Look for Everyday and Morning, the Look_Habit for Study and Night) and returns the slot and the replaced `LookChoice`
    - _Requirements: 7.1, 7.10, 7.11, 7.12_

  - [ ] 3.3 Implement `src/core/environments/records.ts` and `src/core/environments/index.ts`
    - Strict Zod schemas (`z.strictObject`) for the records of the design's Data Models table: `EnvironmentRecordSchema` (`environment-state`), `EnvironmentUseRecordSchema` (`use:<env>:<day>:<species>`), `StudyBlockRecordSchema` (`block-0001` to `block-2000`, `kind: "block"`, `start`, `end`) and `CalendarImportRecordSchema` (`calendar-import`, `kind: "import"`, `at`, `found`, `skipped`); none holds user-typed text
    - `loadEnvironmentState(records, now)` (default Everyday since `now`, nothing set), `toEnvironmentRecord`, `loadUses`, `loadStudyBlocks` and `studyBlockRecords(blocks, importedAt, report)` with sequential block ids in start order; a record failing its schema is skipped
    - `index.ts` exports config, types, decide, switch, reasons, featured, looks and records
    - _Requirements: 1.3, 2.9, 2.11_

  - [ ] 3.4 Write example tests for Featured_Apps, looks and records
    - `src/core/environments/featured.test.ts`: 2 Tasks give no habit and 3 do; a use 14 local days ago is out and 13 days ago is in; group order App_Rule, then App_Habit, then `environments`; an App_Rule of `none` or of another Environment excludes the app; `"any"` features nowhere; Everyday returns `[]`; ties follow Installed_Apps order
    - `src/core/environments/looks.test.ts`: `lookFor` defaults (Arcilla viva, Library, Dusk) and learned values; `learnLook` during Night writes Night's Look_Habit and during Morning writes the Home_Look, returning what it replaced
    - `src/core/environments/records.test.ts`: `toEnvironmentRecord` then `loadEnvironmentState` round-trips a full state; a record with an extra field is skipped and the default is used; `studyBlockRecords` gives `block-0001`, `block-0002` in start order and the same records for the same input twice
    - _Requirements: 1.3, 2.11, 6.2, 6.3, 6.6, 7.1, 7.10, 7.11_

- [ ] 4. Read calendars
  - [ ] 4.1 Implement `src/core/environments/ics.ts`
    - `ACCEPTED_RRULE_PARTS`, `IcsWeekday`, the internal `ParsedRule` (with `wkst`, `"MO"` when absent), `ImportReport`, `IcsResult` and `parseIcs(text, { now, timeZone, config? })` following the design's eight steps: `not-a-calendar` without a `BEGIN:VCALENDAR` line; CRLF/CR normalization and unfolding; parameter quoting; UTC, `TZID` (through `zonedToInstant`) and floating times; unescaping of `SUMMARY` and `CATEGORIES` and whole-word Study_Word matching with `/[\p{L}\p{N}]+/gu`; the skip rules (all-day, no start, no end or duration, unknown `TZID`, end not after start, `FREQ` other than `DAILY` or `WEEKLY`, a part outside `ACCEPTED_RRULE_PARTS`, an ordinal `BYDAY`, a `WKST` that is not a weekday)
    - Occurrences: `DURATION` (`P[n]W` or `P[n]DT[n]H[n]M[n]S`); `DAILY` by `INTERVAL` days, ignoring `wkst`; `WEEKLY` by `INTERVAL` weeks counted from the `wkst` weekday on or before `DTSTART`, each `BYDAY` weekday (or `DTSTART`'s own) never before `DTSTART`; wall time kept across DST; `COUNT` applied before `EXDATE`; `UNTIL` inclusive; a 100 000 candidate guard
    - Window `[now, now + 180 days]`, a bounded buffer cut to the first 2 000 blocks in start order, and `report.studyBlocks` counted before the cut. Only `{ start, end }` pairs and three counts are returned
    - `index.ts` (extended) exports `parseIcs` and its types
    - _Requirements: 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.11, 2.14_

  - [ ] 4.2 Write example tests for the ICS_Parser
    - Fixtures under `src/core/environments/testing/` as `.ics` strings in a TypeScript module; `src/core/environments/ics.test.ts`:
    - The same class in UTC, `TZID=Europe/Madrid` and floating forms gives the same block; a weekly class across the October DST change stays at 9:00 local; `WEEKLY;BYDAY=MO,WE;COUNT=6` with one `EXDATE` gives five blocks; `DAILY;INTERVAL=2;UNTIL=…` includes the `UNTIL` day; a folded and escaped `SUMMARY` matches; `CATEGORIES:Class,Work` matches; "Classical music" does not match "class"
    - The RFC 5545 `WKST` example with `now` at 1997-08-01: `DTSTART;TZID=America/New_York:19970805T090000` with `FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU` gives August 5, 10, 19 and 24 with `WKST=MO` and with no `WKST`, and August 5, 17, 19 and 31 with `WKST=SU`; a `DAILY` rule gives the same blocks with and without `WKST=SU`
    - Skipped counts for an all-day event, `FREQ=MONTHLY`, `WKST=XX`, `TZID=Mars/Olympus` and a missing end; a file with no `BEGIN:VCALENDAR` gives `not-a-calendar`; an occurrence before `now` or after 180 days is left out; 2 500 occurrences keep the earliest 2 000 with `report.studyBlocks` 2 500; no string of the file appears in `JSON.stringify` of the result
    - _Requirements: 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.11, 2.14_

- [ ] 5. Checkpoint - environment core
  - `npm test` and `npm run validate` both exit 0; the core boundary and determinism scans pass over `src/core/environments/` and `src/core/time/local-time.ts` with no scan change; Property 1 runs at least 100 cases.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 6. Extend the evolution core
  - [ ] 6.1 Implement `src/core/evolution/mode.ts` and the Selection wiring
    - `SettingsRecordSchema`, `Settings`, `DEFAULT_SETTINGS`, `effectiveMode(settings, species)` with `Object.hasOwn`, `setAppMode(settings, species, mode | null)` (new object, other entries copied, `null` removes), `setSystemMode` and `loadSettings(records)` (`DEFAULT_SETTINGS` when absent or invalid)
    - `src/core/evolution/types.ts`: `EngineContext` gains `modeOf?: (species: string) => FitnessMode`
    - `src/core/evolution/selection.ts`: `const mode = ctx.modeOf?.(incumbent.species) ?? ctx.fitnessMode;` in place of `ctx.fitnessMode`, so both Fitness_Scores use it and the Selection record stores it; nothing else changes
    - _Requirements: 12.2, 12.6, 13.5_

  - [ ] 6.2 Write property test for per-app mode isolation
    - **Property 3: A per-app override wins for that app only**
    - `src/core/evolution/mode.prop.test.ts`, `numRuns` at least 100: `fc.dictionary` of species to modes with `__proto__`, `constructor` and `toString` mixed in, a System_Mode, a species `s` and a choice `m` in `focused`, `free`, `none`. `effectiveMode(settings, s)` equals the own entry when present and `systemMode` otherwise; `setAppMode(settings, s, m)` leaves `effectiveMode` of every other generated species unchanged
    - **Validates: Requirements 13.6**

  - [ ] 6.3 Add the Forgotten_Selection
    - `src/core/evolution/types.ts`: `ForgottenSelection`, `SelectionEntry = Selection | ForgottenSelection`, `isForgotten`, and `EvolutionState.selections: readonly SelectionEntry[]`
    - `src/core/evolution/records.ts`: `SelectionRecordSchema` becomes `z.union([DecidedSelectionRecordSchema, ForgottenSelectionRecordSchema])`; the decided shape is today's schema unchanged and cannot carry `forgotten`; the forgotten shape requires `forgotten: true`, `reason: { metric }` and `sentence`, and cannot carry summaries or numbers; `fromRecords` and `toRecords` handle both
    - `src/core/evolution/time-recovered.ts` skips forgotten Selections; `undoSelection` keeps working on both shapes
    - `src/shell/evolution-lab/lab-model.ts` and `src/shell/evolution/EarlyResultCard.tsx` show the stored `sentence` and no numbers for a forgotten Selection, so every consumer of `selections` stays type-correct and the existing tests stay green
    - _Requirements: 10.8, 11.4, 11.6, 11.7_

  - [ ] 6.4 Implement `src/core/evolution/week-summary.ts`
    - `WeekSummary`, `weekSummary(input)`, `ShareJsonSchema` (strict, `format: 1` and the nine fields), `shareJson(summary)` (`JSON.stringify(ShareJsonSchema.parse(…), null, 2)`) and `shareText(summary, t, locale)`
    - Share_Week from `mondayOf(localDateKey(now, timeZone))` to six days later, inclusive by local date key; `appsCreated` by earliest `enteredAt` per species; `tasksFinished` by finished Tasks that started in the week; `medianMinutesPerApp` over per-species minute totals (mean of the two middle values for an even count, one decimal, `0` when none); `selections` by `at`; `unbornSpecies` by `savedAt`; `timeRecoveredMinutes` as `Math.floor(max(0, ms) / 60000)` with `timeRecoveredIsEstimate: true`
    - `shareText` formats the two dates with `Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" })` on their `Date.UTC` values and every number with `Intl.NumberFormat(locale)` into `share.text`. `species` only groups and never reaches the output
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 17.2, 17.3, 17.7_

  - [ ] 6.5 Write property test for the anonymous share
    - **Property 4: Share my week holds no raw event, item title or typed text**
    - `src/core/evolution/week-summary.prop.test.ts`, `numRuns` at least 100: marker strings `zq` plus 6 to 12 lowercase letters placed in every text field (species, genome ids and requests, App_Titles, item titles and store record values, Selection sentences, Unborn_Species request texts, Task ids), instants spread over three weeks and a zone from the Property 1 list. Neither `shareText(weekSummary(…), createTranslator(en), "en")` nor `shareJson(weekSummary(…))` contains any marker, and the Share_JSON parses with `ShareJsonSchema`
    - **Validates: Requirements 17.8**

  - [ ] 6.6 Write example tests for the mode, the Forgotten_Selection and the Week_Summary
    - `src/core/evolution/mode.test.ts`: `loadSettings([])` and a corrupt record give `focused` with no overrides; a record with an extra field fails `SettingsRecordSchema`
    - `src/core/evolution/selection.test.ts` (extended): with `modeOf` returning `free` for one species, its Selection stores `fitnessMode: "free"` while another species keeps `ctx.fitnessMode`; without `modeOf` today's behavior holds
    - `src/core/evolution/records.test.ts` (extended): a Forgotten_Selection passes `SelectionRecordSchema` and round-trips; a decided record with `forgotten: true` and a forgotten record with summaries both fail
    - `src/core/evolution/time-recovered.test.ts` (extended): a forgotten Selection adds nothing; `src/shell/evolution-lab/lab-model.test.ts` (extended): a forgotten Selection shows its sentence and no fitness numbers
    - `src/core/evolution/week-summary.test.ts`: Monday 00:00 and Sunday 23:59 in Europe/Madrid are in the week and the next Monday 00:00 is out; odd and even medians; rounding to one decimal; no apps gives `0`; a negative Weekly_Time_Recovered gives `0`; `shareText` quotes "~12 min given back (estimate)"; `ShareJsonSchema` rejects an extra field
    - _Requirements: 11.4, 11.6, 12.2, 12.6, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 17.2, 17.3_

- [ ] 7. Extend the visual core
  - [ ] 7.1 Add the `wear` action and proposal provenance
    - `src/core/visual/lineage.ts`: `lookReducer` gains `{ type: "wear", changeId, id, at }`, a `restore` whose replaced generation gets `status: "available"` with no `replacedAt` and no `cause`; the history entry `{ kind: "wear", … }` keeps the same `Former` fields as `restore`, so `undo` puts both generations back; the `proposed` action carries optional `signalIds` and `generationId`
    - `src/core/visual/visual-records.ts`: the `proposal` record gains optional `signalIds: string[]` and `generationId: string`; Spec 5 records without them still load
    - `src/core/visual/look-detector.ts`: `LookProposal` gains `signalIds`, the ids of the dimming signals inside the night window or of the enlarging signals that made the pattern
    - Export changes from `src/core/visual/index.ts`
    - _Requirements: 7.3, 7.4, 7.8, 10.9_

  - [ ] 7.2 Write example tests for the visual core edits
    - `src/core/visual/lineage.test.ts` (extended): a `wear` makes the target current and the replaced generation `available` with no cause; `undo` of a wear restores both formers; a wear of the current generation is `ignored`; `proposed` keeps `signalIds` and `generationId`
    - `src/core/visual/visual-records.test.ts` (extended): a proposal record with and without the new fields loads and round-trips
    - `src/core/visual/look-detector.test.ts` (extended): a night-dimming proposal lists exactly the signal ids that counted, and a text-enlarging proposal lists the enlarging ones
    - _Requirements: 7.4, 7.8, 10.9_

- [ ] 8. Build the Memory module
  - [ ] 8.1 Implement `src/core/memory/types.ts` and `src/core/memory/plan.ts`
    - `MEMORY_COLLECTIONS`, `MemoryCollection`, `ProfileRecords`, `RecordRef`, `FactKind`, `FactSource`, `FactSubject`, `DerivedItem`, `LearnedFact`, `RecordPlan`, `MemoryOptions` and `FactEdit` as typed in the design
    - `applyPlan(records, plan)` (removes, then puts, returning new arrays), `mergePlans(...plans)` (union of removes, last put per record wins) and `holdsRef(records, ref, opts)` (a whole record exists, or its `part` is present: an App_Rule key, a Look_Habit or `homeLook` slot, a Selection that still has summaries, a `lost` cause whose sentence still differs from the forgotten one)
    - Imports only `zod`, `src/core/time/`, `src/core/environments/`, `src/core/evolution/` and `src/core/visual/`
    - _Requirements: 11.1, 11.8_

  - [ ] 8.2 Implement `src/core/memory/facts.ts`
    - `listFacts(records, opts)` computing every Learned_Fact of the design's table with stable ids (`app-habit:<species>:<env>`, `app-rule:<species>`, `look-habit:<slot>`, `look-signal:<id>`, `look-proposal:<record id>`, `fitness-pattern:<species>`), its Evidence, Derived_Items, Fact_Source and date (newest Evidence instant)
    - An App_Habit of a species with an App_Rule is still listed; generation names come from `loadLineage(opts.shipped, records.visuals)`; the 14-day window comes from `opts.now`; no clock read and no randomness
    - _Requirements: 8.3, 8.5, 8.6, 11.8_

  - [ ] 8.3 Implement `src/core/memory/delete.ts`
    - `planDeletion(records, factId, opts)` per the design: an App_Habit removes its Environment_Use records; an App_Rule rewrites the Environment_State without it; a Look_Habit clears its slot or sets `homeLook: null` without touching the current look; a Look_Signal removes the signal and merges the plan of every proposal whose `signalIds` hold it; a Look_Proposal removes the proposal, its generation and every non-shipped generation whose first-parent chain reaches it, moving current to the nearest remaining ancestor or `visual-arcilla-viva` through `diffVisualRecords(toVisualRecords(before), toVisualRecords(after))`
    - A Fitness_Pattern removes every Task_Record of the species, rewrites each decided Selection of the species as a Forgotten_Selection (`sentence: t("memory.forgotten.selection")`) and each `lost` Fossil cause with `t("evolution.cause.lost", { other, sentence: t("memory.forgotten.cause") })`; Specimens, Lineage_Graph edges and the Trial are kept, so a running Trial counts zero Tasks for both versions
    - An unknown `factId` returns an empty plan
    - _Requirements: 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 11.1, 11.3, 11.5, 11.7_

  - [ ] 8.4 Implement `src/core/memory/edit.ts` and `src/core/memory/index.ts`
    - `planEdit(records, factId, edit, opts)`: an `app-habit` edit sets `appRules[species] = { environment, setAt: now }` and, for a habit fact, removes that species' Environment_Use records for the Environment the fact named; a `look-habit` edit sets the slot to `{ generationId, setAt: now, by: "edit" }`; any other fact returns an empty plan
    - `index.ts` exports types, plan, facts, delete and edit
    - _Requirements: 9.3, 9.5, 9.6_

  - [ ] 8.5 Add the profile generators to `src/core/memory/testing/arbitraries.ts`
    - `arbProfileRecords`, built on `arbAppGenome`, `arbVisualGenome` and the Spec 4 Task_Record arbitraries: 0 to 4 species, Environment_Use over 20 days, App_Rules, Look_Habits and a Home_Look, 0 to 8 Look_Signals, proposal records whose `signalIds` reference subsets of them and whose `generationId` names a generation, chains of 0 to 4 device-born generations descending from them, Specimens, Task_Records, decided Selections and `lost` Fossils; a fixed `MemoryOptions` with the Shipped_Generations and `createTranslator(en)`
    - _Requirements: 11.9_

  - [ ] 8.6 Write property test for complete deletion
    - **Property 2: Deleting a Learned_Fact removes it and everything derived from it**
    - `src/core/memory/delete.prop.test.ts`, `numRuns` at least 100: for generated records and any fact `f` picked from `listFacts(records, opts)`, after `applyPlan(records, planDeletion(records, f.id, opts))` the listed facts contain neither `f.id` nor any fact whose Evidence shares a ref with `f.evidence`, and `holdsRef` is false for every ref in `f.evidence` and every stored Derived_Item ref of `f`
    - **Validates: Requirements 11.9**

  - [ ] 8.7 Write example tests for facts, deletions and edits
    - `src/core/memory/facts.test.ts`: one fixture Profile yields each Fact_Kind with its source and date; an App_Habit overridden by an App_Rule is still listed; the same records twice give deep-equal facts
    - `src/core/memory/delete.test.ts`: deleting a Fitness_Pattern keeps every Specimen and lineage edge, turns its Selections into Forgotten_Selections that pass `SelectionRecordSchema`, and `timeRecovered` on the result counts none of that species' Tasks; deleting a Look_Signal leaves `detectLook` with nothing to count from it; deleting the proposal behind the current generation makes the nearest remaining ancestor current; deleting a Look_Habit leaves the current look unchanged
    - `src/core/memory/edit.test.ts`: editing a Morning App_Habit to Night writes the App_Rule and removes the Morning uses; editing a Look_Habit sets `by: "edit"` and the fact's source becomes "Set by you"; an edit of a `look-signal` fact returns an empty plan
    - _Requirements: 8.5, 8.6, 9.3, 9.5, 9.6, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 11.3, 11.4, 11.5, 11.6, 11.7_

  - [ ] 8.8 Write example tests for the core boundary over the new folders
    - `scripts/scans.test.ts` (extended): fixture files at `src/core/environments/x.ts` and `src/core/memory/x.ts` importing `react`, a module from `src/shell/`, `src/kit/`, `src/ai/` or `src/pages/`, or calling `fetch`, are each reported by `findCoreBoundaryViolations`; a clean module importing `zod` and `src/core/time/` is not
    - _Requirements: 1.4_

- [ ] 9. Checkpoint - pure core
  - `npm test` and `npm run validate` both exit 0; Properties 1 to 4 run at least 100 cases each; the core boundary and determinism scans pass over all of `src/core/` with no scan change.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Build the shell hosts
  - [ ] 10.1 Implement the profile modules in `src/shell/profile/`
    - `shell-collections.ts`: `SHELL_COLLECTIONS` (the Collections the Desktop defines today for Specs 2 to 5 plus `environment`, `environment-use`, `study-blocks` and `settings`) and `defineShellCollections(store, profileId)`
    - `device-record.ts`: strict `DeviceRecordSchema` (`format: 1`, `activeProfileId`, `ownProfileId` or `null`), `createDeviceRecordStore()` over idb-keyval database `clayos-device`, store `device`, key `device`, with a memory fallback where IndexedDB is missing, and `resolveActiveProfile(record)` returning the own id only when `isOwnProfileId` passes, else `DEMO_PROFILE_ID`
    - `profile-switch.ts`: `ownProfileDefaults()` (the `settings` record with `focused` and no overrides, and the `evolution-meta` record with `pilotMode: true`), `startOwnProfile({ store, device, random })` (id from `createProfile(random)`, `defineShellCollections`, the defaults, then the Device_Record write) and `installedAppsFor(profileId, saved)` (demo: `DEMO_APPS` plus saved; own: saved only), the only place that decides whether Demo_Genomes appear
    - _Requirements: 1.1, 15.2, 15.3, 15.5, 15.8_

  - [ ] 10.2 Write property test for the empty Own_Profile
    - **Property 5: A new Own_Profile holds no Demo_Data**
    - `src/shell/profile/profile-switch.prop.test.ts`, `numRuns` at least 100, with `fake-indexeddb`: `arbRecord` from the Spec 1 store arbitraries placed in every `SHELL_COLLECTIONS` entry of `DEMO_PROFILE_ID` and a `fc.integer` seed. After `startOwnProfile` on that store, every Collection of the new Profile that is not a System_Source_Collection holds exactly the records of `ownProfileDefaults()`, and `installedAppsFor(newId, appsReadFromThatProfile)` is empty
    - **Validates: Requirements 15.9**

  - [ ] 10.3 Write example tests for the Device_Record and the profile switch
    - `src/shell/profile/device-record.test.ts`: `resolveActiveProfile` gives the demo for no record, for `own-xyz` and for a valid demo id, and the own id for a valid `own-` id; a write then a read round-trips through `fake-indexeddb`; the memory fallback works with no IndexedDB
    - `src/shell/profile/profile-switch.test.ts`: `startOwnProfile` returns an id passing `isOwnProfileId`, writes the Device_Record with it as both ids, and gives the same id for the same seed; the meta record makes `fromRecords` report Pilot_Mode on
    - _Requirements: 15.2, 15.3, 15.8_

  - [ ] 10.4 Implement `src/shell/settings/settings-host.ts`
    - `createSettingsHost({ store, profileId, initial })` with `get`, `subscribe`, `setSystemMode` and `setAppMode` going through `mode.ts`, one `put` of the `settings` record per change on a small write queue; a failed write keeps the memory value and the next change rewrites the whole record
    - _Requirements: 1.3, 12.2, 12.3, 13.3, 13.4_

  - [ ] 10.5 Extend `src/shell/visual-dna/look-host.ts`
    - `WearOutcome` and `wear(targetId)`: `gone` when the target is not in the lineage; otherwise one Gene_Change per differing Gene_Path with `geneValue(target, path)`, `acceptVisual(current, applyGeneChanges(current, changes))`; `no-change` → `already`; any other rejection → `kept` with its reason; accepted → the `wear` action and `commit` with the Theme_Applier and no Notification, no Look_Signal and no detector run
    - `isLatest(changeId)`, `onLookChange` (after every applied `born`, `restore` and `wear`, `user: true` only for `editGene`, `ask` and `restore`) and `onLookUndo(changeId)` after an applied undo
    - Proposal provenance: `runDetector` stamps the genome before dispatching `proposed`, passing `signalIds` and, when accepted, `generationId`
    - `reload(records, signals)`: rebuild with `loadLineage`, clear the Undo history, reset the persisted record map, re-apply the theme when `currentId` changed, and return `{ currentRemoved, removedName }`
    - The existing LookHost tests and Property 3 of Spec 5 stay green
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.7, 7.8, 10.7, 10.9, 11.2_

  - [ ] 10.6 Write example tests for the LookHost wear
    - `src/shell/visual-dna/look-host.test.ts` (extended, jsdom, in-memory store, scripted Clock): an accepted wear calls `acceptVisual` once, makes the target current, marks the replaced generation `available` with no cause, records no Look_Signal and posts no Notification; wearing the current look returns `already`; a missing target returns `gone`; a locked `colors.ground` returns `kept` with `locked`; `onLookChange` reports `user: true` for a restore and `false` for a wear; a saved proposal carries `signalIds` and `generationId`; `reload` after removing the current generation falls back to the nearest ancestor and reports it
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.7, 10.7, 10.9_

  - [ ] 10.7 Extend the Fitness_Recorder and the Evolution loop
    - `src/core/evolution/loop.ts`: `EvolutionLoop.reset(state)` replaces the state and keeps the listeners; an answer still in flight is applied to the new state as any input is
    - `src/shell/evolution/fitness-recorder.ts`: deps gain `currentEnvironment` (default `() => "everyday"`), `timeZone` and `initialUses`; in the step listener, each genome id with an OpenTask in `step.state` and none in the previous state adds one to the use `(species, currentEnvironment(), localDateKey(at, timeZone))`, sets `lastAt` and puts the record on the existing write queue; `getEnvironmentUse()`; `reload({ state, uses })` calls `loop.reset`, sets `persisted` to that state and replaces the use map
    - _Requirements: 1.3, 6.1, 11.2_

  - [ ] 10.8 Write example tests for the recorder and the settings host
    - `src/shell/evolution/fitness-recorder.test.ts` (extended): a `taskStarted` under Morning writes `use:morning:<day>:<species>` with count 1, the next Task makes it 2, a `step` writes nothing; `reload` replaces the state and the next diff writes nothing
    - `src/core/evolution/loop.test.ts` (extended): after `reset`, listeners still fire and the next step starts from the new state
    - `src/shell/settings/settings-host.test.ts`: an empty store gives `focused`; `setSystemMode("free")` writes the `settings` record; `setAppMode(species, null)` removes the override; a failed `put` keeps the memory value and the next change writes the whole record
    - _Requirements: 6.1, 11.2, 12.2, 12.3, 13.3, 13.4_

  - [ ] 10.9 Implement the Environment_Host and the calendar import
    - `src/shell/environments/environment-host.ts`: `createEnvironmentHost(deps)` with the interface of the design; runs once at creation with `clock.now()`, on each new minute through the injected `Scheduler`, and after `setStudyBlocks`, `clearStudyBlocks`, `pin` and `unpin`, always with `deps.timeZone`; switch ids from `deps.random`; on a switch: save the state on its own write queue, `lookHost.wear(lookFor(state, to))`, dismiss the previous switch Notification, post `{ id: "env-switch-<id>", title, reason, undo, explanation? }` with `environment.look.kept.locked` naming the differing Locked_Genes by their `visual.gene.*` labels, `.gone` or `.other`
    - `undo(switchId)`: `undoSwitch`, save, then `lookHost.undo(wearChangeId)` when the switch had a wear (the LookHost posts the Spec 5 too-late line when it is no longer the latest)
    - Look learning: `onLookChange` with `user: true` calls `learnLook` and remembers the replaced slot per change id; `onLookUndo` puts it back; `getState().featured` from `featuredApps` over the recorder's uses, App_Rules, Installed_Apps genomes and `clock.now()`; `reload`, `stop` and `settled`
    - `useEnvironmentHost.ts`: a React subscription returning the view
    - `src/shell/environments/calendar-import.ts`: `importCalendarFile(file, deps)` (over 1 048 576 bytes → `calendar.too-large.*` without reading; `file.text()` rejecting or `not-a-calendar` → `calendar.unreadable.*`; success → `host.setStudyBlocks`, which replaces every earlier block record and writes the import record, then `calendar.imported.*` with found and skipped, or `calendar.imported-none.*` with the first three Study_Words) and `removeCalendar(deps)`; no network request
    - _Requirements: 1.3, 2.2, 2.3, 2.8, 2.9, 2.10, 2.11, 2.13, 4.1, 4.2, 4.3, 4.5, 4.6, 5.4, 5.5, 6.2, 6.4, 7.1, 7.5, 7.6, 7.8, 7.9, 7.10, 7.11, 7.12_

  - [ ] 10.10 Write example tests for the Environment_Host and the calendar import
    - `src/shell/environments/environment-host.test.ts` (jsdom, real LookHost over an in-memory store, fake Scheduler, scripted Clock): opening at 22:00 switches to Night, wears Dusk and posts one Notification with an Undo; opening with Night stored at 22:00 keeps `since` and posts nothing; a minute tick into Morning dismisses the Night Notification and posts a new one; Undo restores Everyday and Arcilla viva and the next tick keeps Everyday; Undo after a hand edit keeps the look and posts the too-late line; a lock on `colors.ground` keeps the look with an explanation naming Ground; a restore during Night sets Night's Look_Habit and its Look_Undo puts the old habit back; `featured` lists an app with 3 Morning Tasks first in Morning
    - `src/shell/environments/calendar-import.test.ts`: a 1 048 577-byte file posts the too-large Notification and leaves the stored blocks; a non-calendar posts the unreadable one; a fixture with two classes stores two block records and posts "found 2"; a fixture with no Study_Word posts three words; `removeCalendar` deletes every block record; a `fetch` spy is never called
    - _Requirements: 2.2, 2.3, 2.8, 2.9, 2.10, 2.13, 4.1, 4.2, 4.3, 4.5, 4.6, 7.1, 7.3, 7.5, 7.6, 7.9, 7.10, 7.12_

- [ ] 11. Checkpoint - shell hosts
  - `npm test` and `npm run validate` both exit 0; all five properties run at least 100 cases each; the existing Spec 2 to 5 Desktop, Dock, LookHost and recorder tests stay green.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 12. Build the Top_Bar, Dock and window surfaces
  - [ ] 12.1 Add the `mode` prop to `src/shell/renderer/GenomeRenderer.tsx`
    - `mode?: FitnessMode` (default `focused`); the reached state is kept as `reached`, and `ended` with the End_Message is drawn only when `reached && mode === "focused"`; in `free` blocks stay `ready`; Kit_Events are untouched; a mode change takes effect at the next render
    - _Requirements: 12.4, 12.5_

  - [ ] 12.2 Make the Environment_Chip live and add the Environment_Menu
    - `src/shell/topbar/EnvironmentChip.tsx`: a `<button aria-haspopup="menu" aria-expanded>` with the dot color of the Current_Environment (`--clay-dot-sage`, `--clay-dot-honey`, `--clay-dot-clay`, `--clay-color-ink`), the name, `environment.since` with `formatTime(since)`, the accessible name `environment.chip`, and a drawn pin icon named `environment.pinned` while pinned
    - `src/shell/topbar/TopBar.tsx`: receives the Environment view instead of `startedAt`
    - `src/shell/environments/EnvironmentMenu.tsx`: a `role="menu"` panel with the current Switch_Reason as plain text, one `menuitemradio` per Environment (`environment.menu.pin`, checked when pinned) and, while pinned, `environment.menu.unpin`; arrow keys move, Tab moves out and closes, Escape closes and returns focus to the chip; 44 × 44 px items
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 20.1, 20.3, 20.4, 20.6_

  - [ ] 12.3 Order the Dock, add the Settings_Tile and the First_Up_Row
    - `src/shell/desktop/dock-order.ts`: `orderDockTiles(tiles, featuredSpecies)`, featured tiles first in Featured_Apps order, then the others in their own order; `[]` leaves the order unchanged
    - `src/shell/settings/SettingsIcon.tsx`: an inline sliders glyph with a 1.8 px stroke
    - `src/shell/dock/Dock.tsx`: `PlaceholderFeature` gains `"settings"`; the Settings_Tile follows the Visual_DNA_Tile with `SettingsIcon`, the name `dock.settings` and a 44 px target; app tiles arrive already ordered
    - `src/shell/environments/FirstUpRow.tsx`: shown while no Window is open and `featured` is not empty, with `environment.first-up` and up to `firstUpLimit` tiles (monogram, App_Title as text, `dock.open-app` name) calling the same `openTile` as the Dock
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 14.1, 20.1, 20.3, 20.4_

  - [ ] 12.4 Implement the Window_Menu
    - `src/shell/desktop/WindowMenu.tsx`: a 44 × 44 Title_Bar action on app windows with a species, a drawn three-dot icon named `window.menu` with the App_Title, opening a `role="menu"` with `menuitemradio` items `window.mode.follow`, `.focused` and `.free`, the current one checked; picks call `settingsHost.setAppMode(species, mode | null)`; Escape closes and returns focus
    - `src/shell/desktop/TitleBar.tsx`: renders the Window_Menu through its `actions` slot when given
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 20.1, 20.4_

  - [ ] 12.5 Write example tests for the renderer mode and the Environment_Chip
    - `src/shell/renderer/GenomeRenderer.test.tsx` (extended): in `free`, reaching `allRead` stays `ready` with no End_Message while the sink still receives `taskFinished`; in `focused` the End_Message is drawn; switching the prop from `free` to `focused` draws it on the next render
    - `src/shell/topbar/TopBar.test.tsx` (extended): the chip shows the dot variable, the name and "since 7:00", and the pin icon with its accessible name while pinned
    - `src/shell/environments/EnvironmentMenu.test.tsx`: the Switch_Reason as text; arrow keys move between items; Escape closes and focus returns to the chip; picking Study calls `pin("study")`; the unpin item appears only while pinned
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 12.4, 12.5_

  - [ ] 12.6 Write example tests for the Dock order, the First_Up_Row and the Window_Menu
    - `src/shell/desktop/dock-order.test.ts`: featured first in Featured_Apps order, others kept in order, `[]` unchanged
    - `src/shell/dock/Dock.test.tsx` (extended): the Settings_Tile follows the Visual_DNA_Tile, is found by `dock.settings` and has a 44 px target
    - `src/shell/environments/FirstUpRow.test.tsx`: at most three tiles; hidden with a window open or with no Featured_Apps; a press calls `openTile`; an App_Title `<img src=x>` renders as text
    - `src/shell/desktop/WindowMenu.test.tsx`: the current choice is checked; "Free" calls `setAppMode(species, "free")` and "Follow system" calls it with `null`
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 13.1, 13.2, 13.3, 13.4, 14.1, 20.1_

- [ ] 13. Build the Memory, Share and Settings windows
  - [ ] 13.1 Implement `src/shell/memory/memory-model.ts` and `src/shell/memory/memory-actions.ts`
    - `buildMemoryModel(facts, { t, locale, appTitle, generationName })`: groups in Fact_Kind order, facts newest first, each with its sentence, Fact_Source label, date through `Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hourCycle: "h23" })`, `editable` only for `app-habit` and `look-habit`, and `confirmSentence(fact)` naming each stored Derived_Item from `memory.confirm.<kind>`
    - `deleteFact` and `editFact`: await `recorder.settled()`, `lookHost.settled()` and `envHost.settled()`, read the Memory_Collections of the Active_Profile, plan with `planDeletion` / `planEdit`, apply removes and puts to the `DataStore` (trying every write even after a failure), then `reload` the Fitness_Recorder, the LookHost and the Environment_Host from the store; post `memory.look-removed.*` when the current look was removed and `memory.delete-failed.*` when a write failed. No model call and no network request
    - _Requirements: 8.3, 8.4, 9.1, 9.3, 9.5, 10.2, 10.7, 10.10, 11.2, 11.8_

  - [ ] 13.2 Implement `src/shell/memory/MemoryWindow.tsx`
    - Title `memory.title`, the intro line, the empty state `memory.empty`; each fact with sentence, source and date as text nodes
    - Edit on `app-habit` and `look-habit` facts only: a radio list of Morning, Study, Night and `memory.edit.none`, or of the lineage generations passing `checkAa`; Save calls `editFact`, and the fact shows "Set by you"
    - Delete opens an inline confirmation with `confirmSentence`, "Forget it" and "Keep it"; after the plan is applied the row becomes `memory.gone` for the session
    - Colors from CSS variables, sizes on the scale, spacing in multiples of 4 px, 44 px targets, focus rings, one column below 640 px of Work_Area width
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.7, 8.8, 9.1, 9.2, 9.4, 9.6, 10.1, 10.2, 10.10, 20.1, 20.3, 20.4, 20.5, 20.6_

  - [ ] 13.3 Implement `src/shell/share/clipboard.ts` and `src/shell/share/ShareWindow.tsx`
    - `copyText(text)` calls `navigator.clipboard.writeText` inside the click handler and returns `copied`, or `manual` when the API is missing or the write rejects
    - `ShareWindow`: the Share_Text paragraph and the Share_JSON in a `<pre>` in Geist Mono (wrapping below 640 px), built from `weekSummary` over the recorder state, the `unborn` records and `timeRecovered(state, { since: weekStart(…) })`; "Copy text" and "Copy JSON" showing `share.copied`, or a selected read-only `<textarea>` with `share.copy-manual`; the line `share.never-sent`. No network request and no write besides the clipboard
    - _Requirements: 16.1, 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 20.1, 20.3, 20.4, 20.5, 20.6_

  - [ ] 13.4 Implement `src/shell/settings/SettingsWindow.tsx`
    - In order: the Focused / Free radio group with `settings.mode.focused` and `.free` calling `setSystemMode`; the calendar section (`calendar.status` with the block count and the `Intl` date of the last import, or `calendar.status.none`; "Import calendar (.ics)" as a button that clicks a hidden `<input type="file" accept=".ics,text/calendar">` and calls `importCalendarFile`; "Remove calendar" calling `removeCalendar`); the profile section ("Start your own ClayOS" with `profile.start.line` on the demo with no Own_Profile, "Back to the demo" on an Own_Profile, "Open my ClayOS" on the demo with an Own_Profile); then "What I know about you" and "Share my week" buttons calling `onOpenMemory` and `onOpenShare`
    - One column below 640 px of Work_Area width; every control with an accessible name, a focus ring and a 44 px target
    - _Requirements: 2.1, 2.12, 2.13, 8.1, 12.1, 12.3, 14.3, 14.4, 15.1, 15.7, 20.1, 20.3, 20.4, 20.5, 20.6_

  - [ ] 13.5 Write example tests for the Memory surfaces
    - `src/shell/memory/memory-model.test.ts`: groups in Fact_Kind order, newest first; dates through `Intl`; `editable` only for the two kinds; the Look_Proposal confirmation names the looks that go
    - `src/shell/memory/memory-actions.test.ts` (jsdom, in-memory store, stub hosts): delete waits for the three hosts, writes the plan, reloads them in turn; a failing `remove` posts `memory.delete-failed.*`; removing the current look posts `memory.look-removed.*`
    - `src/shell/memory/MemoryWindow.test.tsx`: title, intro and empty state; Edit absent on `look-signal`, `look-proposal` and `fitness-pattern` facts; "Keep it" changes nothing; "Forget it" shows "Forgotten for good."; a species named `<img src=x>` renders as text; the narrow layout is one column
    - _Requirements: 8.2, 8.3, 8.4, 8.7, 8.8, 9.1, 9.2, 9.4, 9.6, 10.1, 10.2, 10.7, 10.10, 11.2, 20.5_

  - [ ] 13.6 Write example tests for the Share_Window
    - `src/shell/share/ShareWindow.test.tsx` (jsdom): the text, the JSON block and the never-sent line; "Copy JSON" writes the Share_JSON through a stubbed `navigator.clipboard` and shows "Copied."; a rejecting stub and a missing API both show a selected read-only field with `share.copy-manual`; a `fetch` spy is never called
    - _Requirements: 17.1, 17.4, 17.5, 17.6, 17.7_

  - [ ] 13.7 Write example tests for the Settings_Window
    - `src/shell/settings/SettingsWindow.test.tsx` (jsdom): the sections appear in the order of Requirement 14.3; the switch reflects the System_Mode and a change calls `setSystemMode`; the calendar count and date and the hidden file input's `accept`; the right profile control for the demo with no Own_Profile, the demo with one, and an Own_Profile; the Memory and Share buttons call their handlers; every control has an accessible name
    - _Requirements: 2.1, 2.12, 8.1, 12.1, 14.3, 14.4, 15.1, 15.7_

- [ ] 14. Wire everything into the Desktop
  - [ ] 14.1 Split the Desktop into a root and `ProfileDesktop`
    - `src/shell/desktop/Desktop.tsx` becomes the root: opens the Profile store as today and the Device_Record store, resolves the Active_Profile with `resolveActiveProfile`, renders `<ProfileDesktop key={profileId} … />`, and offers `switchProfile(id)` (Device_Record write, then the new id) and `startOwn()` (`startOwnProfile` with a one-shot `welcome` flag); a failed Device_Record write keeps the Profile for the session and posts `profile.unsaved.*`
    - `src/shell/desktop/ProfileDesktop.tsx`: today's Desktop body with every `DEMO_PROFILE_ID` replaced by `profileId`: `defineShellCollections`; reads for the Spec 4 and 5 hosts plus `environment`, `environment-use`, `study-blocks` and `settings`; the settings host; the Fitness_Recorder with `modeOf: (s) => effectiveMode(settingsHost.get(), s)`, `currentEnvironment`, `timeZone` and `initialUses`; the LookHost; then the Environment_Host with the device time zone; `installedAppsFor(profileId, saved)`; the Birth, Mutation and Visual clients and the news feeder with `profileId`; `applyTheme(…, { animate: false })` on mount
    - Rendering: the Top_Bar with the Environment view and the menu; the Dock with `orderDockTiles` and the Settings_Tile; the First_Up_Row in the Work_Area; the Window_Menu on app windows; `GenomeRenderer` with `mode={effectiveMode(settings, species)}`; placeholder windows `settings` (520), `memory` (640) and `share` (560) opened or focused with `{ type: "open", kind: "placeholder" }` from the Settings_Tile and the Settings_Window buttons; with `welcome`, post `profile.born.*` and focus the Request_Bar
    - The existing Spec 2 to 5 Desktop tests (`Desktop.birth.test.tsx`, `Desktop.evolution.test.tsx`) stay green
    - _Requirements: 1.1, 1.3, 4.1, 6.2, 6.4, 12.4, 12.5, 12.6, 13.1, 14.2, 14.4, 15.2, 15.4, 15.5, 15.6, 15.7, 15.8_

  - [ ] 14.2 Write example tests for the profile flow and the Desktop wiring
    - `src/shell/desktop/Desktop.profile.test.tsx` (jsdom, `fake-indexeddb`, `FakeAiProvider`-backed fetch spy, scripted Clock): a start with no Device_Record opens the demo; "Start your own ClayOS" closes the open windows, shows an empty Dock with the Settings_Tile, posts `profile.born.*` and focuses the Request_Bar; a birth from the Own_Profile sends its id in the request body; "Back to the demo" brings the Demo_Genomes back and "Open my ClayOS" returns to the Own_Profile; opening the demo at 22:00 lands in Night with one switch Notification; the Settings_Tile opens the Settings_Window and a second press focuses it; "Share my week" opens the Share_Window
    - _Requirements: 4.1, 14.2, 14.4, 15.4, 15.5, 15.6, 15.7, 15.8_

- [ ] 15. Get ready to deploy by hand
  - [ ] 15.1 Extend the build test for a build with no environment variables
    - `src/pages/os/_index.build.test.ts`: the child-process build runs with `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_FALLBACK_MODEL` and `CLAYOS_CACHE_ONLY` removed from its environment and with `vite.envDir` set to an empty temporary directory, so `.env` is never read; it still succeeds, `.vercel/output/config.json` routes `/api/birth`, `/api/mutate`, `/api/visual`, `/api/news` and `/api/health` to `_render`, and `.vercel/output/static/os/index.html` and `.vercel/output/static/os/kit/index.html` exist
    - The key-leak assertion scans every output file for the `sk-ant-` prefix in place of the per-run test key; the key name stays built from parts so the file never contains it whole
    - _Requirements: 19.1_

  - [ ] 15.2 Write `docs/PILOT.md`
    - Titled "How to try ClayOS": the tagline from `product.md` and one honest line ("the OS layer of ClayOS, running as a web app"); the five steps (open the link, press "Start your own ClayOS" in Settings, ask for one or two apps you need, use them for two days, copy "Share my week" at the end); pilot mode (a mutation after 5 Tasks, a decision after 5 Tasks per version), a reason and an Undo on every change, the 10 births and 20 mutations a day; what stays on the device and what reaches the model (request text, genomes, aggregate numbers), "What I know about you", and that "Share my week" is never sent; what ClayOS can't build yet in `product.md`'s words; how to report a problem through the repository's issues
    - No API key, no personal data, and no claim of a kernel or a full operating system
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7_

  - [ ] 15.3 Add the Deploy_Guide to `README.md` and fix `.env.example`
    - `README.md` gains "Deploy to Vercel": import the repository; keep the Astro preset and `npm run build`; leave the Node version to `engines` in `package.json` (`>=22.23.4`) and check the resolved major in the build log; the table of the four variables with their values and what each does (`ANTHROPIC_API_KEY` empty means Cache_Only_Mode, `ANTHROPIC_MODEL` `claude-sonnet-5-5`, `ANTHROPIC_FALLBACK_MODEL` `claude-haiku-5-5`, `CLAYOS_CACHE_ONLY` `true` to never call a model); a hard monthly spend limit in the Anthropic Console before sharing the link; the key only in Vercel and a local `.env`; deploy; open `/api/health` and check the models, `cacheOnly` and the request count; `npm run build` then `npm run preview` to check locally; a link to `docs/PILOT.md`
    - `.env.example`: the same four names with no secret value; the comment above `CLAYOS_CACHE_ONLY` becomes `# Set to true to answer only from the cached demo responses and never call the model.`
    - _Requirements: 19.2, 19.3, 19.4, 19.5, 19.6, 19.7_

  - [ ] 15.4 Write example tests for the docs
    - `scripts/docs.test.ts`: `docs/PILOT.md` starts with "# How to try ClayOS", holds the tagline, the five steps, the limits (5 Tasks, 10 births, 20 mutations), "What I know about you", the issues link and the can't-build-yet list, and holds no `sk-ant-` string and no "kernel" claim; `README.md` has the deploy section with the four variables, the spend limit, `/api/health`, `npm run build` and `npm run preview`, and a link to `docs/PILOT.md`
    - `scripts/scaffold.test.ts` (extended): the `.env.example` comment for `CLAYOS_CACHE_ONLY` names `true` and no longer says `1`; the key line still has no value
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7_

- [ ] 16. Final checkpoint - code complete with no environment variables
  - With `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_FALLBACK_MODEL` and `CLAYOS_CACHE_ONLY` unset in the shell (for example `env -u ANTHROPIC_API_KEY -u ANTHROPIC_MODEL -u ANTHROPIC_FALLBACK_MODEL -u CLAYOS_CACHE_ONLY npm test`, then the same for `npm run validate` and `npm run build`), all three commands exit 0. Never print or read `.env`.
  - Exactly the five properties run, each with at least 100 cases; the core boundary and determinism scans pass over `src/core/environments/`, `src/core/memory/` and the edited core files; the cursor scan and the contrast check of every Shipped_Generation stay green.
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Every task is required, tests included, as the user asked: no task carries the optional `*` marker.
- Testing budget: exactly the five design properties (tasks 2.5, 8.6, 6.2, 6.5 and 10.2 for Properties 1, 2, 3, 4 and 5), each with `numRuns` of at least 100 and the property tag, plus the example tests per surface that the design's Testing Strategy lists, including the RFC 5545 `WKST` example in 4.2. No other property tests, and no behavior is tested in two places.
- Tests use the `FakeAiProvider`, in-memory stores, scripted Clocks, seeded `Random`, a fake `Scheduler` and `fake-indexeddb`, and never the Anthropic API, the network or `.env`.
- Hooks: `tests-after-task` runs `npm test` after every task, which is why new dependencies have defaults until 14.1, the consumers of `selections` change in the same task as the union (6.3), and the build test change ships with its own assertions (15.1). `validate-genomes` runs `npm run validate` on saves under `src/demo/`. `no-custom-cursor` checks saved `src/` files.
- Boundaries: `src/core/environments/` imports only `zod`, `src/core/time/`, `src/core/visual/visual-evolution-config.ts` and its own modules; `src/core/memory/` imports only `zod`, `src/core/time/`, `src/core/environments/`, `src/core/evolution/` and `src/core/visual/`.
- Deployment readiness only: no deploy, no Vercel project and no Vercel environment variables; those are done by hand later.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.4"] },
    { "id": 1, "tasks": ["1.3", "1.5"] },
    { "id": 2, "tasks": ["2.1", "3.1", "3.2"] },
    { "id": 3, "tasks": ["2.2", "3.3"] },
    { "id": 4, "tasks": ["2.3", "3.4"] },
    { "id": 5, "tasks": ["2.4", "4.1"] },
    { "id": 6, "tasks": ["2.5", "2.6", "4.2"] },
    { "id": 7, "tasks": ["5"] },
    { "id": 8, "tasks": ["6.1", "6.4", "7.1"] },
    { "id": 9, "tasks": ["6.2", "6.3", "7.2"] },
    { "id": 10, "tasks": ["6.5", "6.6"] },
    { "id": 11, "tasks": ["8.1"] },
    { "id": 12, "tasks": ["8.2"] },
    { "id": 13, "tasks": ["8.3", "8.4"] },
    { "id": 14, "tasks": ["8.5", "8.7", "8.8"] },
    { "id": 15, "tasks": ["8.6"] },
    { "id": 16, "tasks": ["9"] },
    { "id": 17, "tasks": ["10.1", "10.4", "10.5", "10.7"] },
    { "id": 18, "tasks": ["10.2", "10.3", "10.6", "10.8", "10.9"] },
    { "id": 19, "tasks": ["10.10"] },
    { "id": 20, "tasks": ["11"] },
    { "id": 21, "tasks": ["12.1", "12.2", "12.3", "12.4", "13.1", "13.3"] },
    { "id": 22, "tasks": ["12.5", "12.6", "13.2", "13.4", "13.6"] },
    { "id": 23, "tasks": ["13.5", "13.7"] },
    { "id": 24, "tasks": ["14.1"] },
    { "id": 25, "tasks": ["14.2", "15.1", "15.2", "15.3"] },
    { "id": 26, "tasks": ["15.4"] },
    { "id": 27, "tasks": ["16"] }
  ]
}
```

# Implementation Plan: ClayOS Judges

## Overview

This plan finishes ClayOS for judges in an order that makes the demo history work early and keeps the suite green after every task. It starts with the pure core: the Week_Shift, the Simulation_Config and types, every new catalog string, the `demo-week` Internal_Collection, and the Tour_State reducer with Property 2. The Simulation follows (Mutation_Source, Task shape, script, run, Simulated_Week schema and builder, Slider_View), with Property 1 written as soon as a fixture run builds a week. The Simulate_Week_Script and its Validation_Registry entry then produce `src/demo/week/simulated-week.json` from a normal, cache-only run. The shell loads that week into the demo Profile (Week_Seed) and plays it back in the Time_Slider. The PWA comes next: Site_URL and Phone_QR, ClayOS_Icons, the Web_Manifest, the Install_Control, the Landing_Page, the `/os` head links, the Service_Worker and its build integration, the build test and the cursor scan over `public/`. The Judge_Tour_Card and its Settings control, the Simulated_Labels and the README sections follow, and the plan closes with the polish pass, its Polish_Report, and a Demo_Keeper_Run with every FAIL fixed.

All code is TypeScript with `strict: true`. The two property tests use fast-check with `numRuns` of at least 100, live in `*.prop.test.ts` files next to the code, and carry the tag `// Feature: clayos-judges, Property {n}: {property text}`. Core tests run in the default `node` environment, which also shows the Simulation needs no browser globals (Requirement 8.1). Shell, landing and service-worker tests run in jsdom, opted in per file with `// @vitest-environment jsdom`. Every test uses fakes: the Spec 3 `FakeAiProvider`, `createInMemoryStore`, `scriptedClock` or `fixedClock`, `createRandom(seed)`, `fake-indexeddb`, fixture Mutation_Cache_Entries and a small fixture Simulated_Week under `src/core/simulation/testing/`. No test calls the Anthropic API or the network, reads `.env`, or reads the recorded files in `src/demo/cache/` or `src/demo/week/`.

A few small points fixed here because the existing code needs them:

- **The bundled week is injectable.** `ProfileDesktop` takes an optional `week` prop that defaults to the bundled Simulated_Week, and the Simulate_Week_Script takes its cache directory and output file as deps, so every test runs on the fixture week and temp directories instead of the recorded files.
- **The Slider_View lives in `src/core/simulation/slider.ts`, as the design places it.** Requirement 13.9 names `src/core/time/`; putting it there would make `src/core/time/` import `src/core/evolution/` (for `lineageGraph`), which already imports `src/core/time/`. The function stays pure and in `src/core/`; Requirement 13.9 should be updated on review to name `src/core/simulation/`.
- **All new strings land in one task (1.3)**, so `en.json` is written once and the Week_Event key check of the Simulated_Week schema can read the real catalog.
- **Recording needs a key and is done by hand.** `npm run simulate-week -- --record` is implemented and tested with the `FakeAiProvider`, but running it against the real model is a manual step for the user, like `npm run record-cache`. Deploying and setting the real `PUBLIC_SITE_URL` are out of scope and done by hand later.

## Tasks

- [ ] 1. Lay the foundations
  - [ ] 1.1 Implement `src/core/time/week-shift.ts`
    - `weekShift(weekEnd, now)`: the smallest whole number of days `d ≥ 0` with `weekEnd + d days ≤ now`, and `0` when the week already ends after `now`
    - `shiftInstant(iso, days)`: adds `days × 86 400 000` ms and returns an ISO 8601 UTC string
    - Reads no clock and draws no randomness, so the Spec 1 determinism scan passes with no change
    - _Requirements: 12.4_

  - [ ] 1.2 Implement `src/core/simulation/config.ts` and `src/core/simulation/types.ts`
    - `SIMULATION_CONFIG` as in the design: `defaultSeed`, `timeZone` (one fixed IANA zone), `start` (a Monday 00:00 in that zone, written as a fixed ISO instant), `days: 7`, the `user` behavior (sessions per day by species and local minute, night `editGene` edits, `dropAfterDay` per species) and the `minimums` (2 Selections, 1 Candidate win, 1 Fossil with a cause, 1 Extinction, 1 `evolved` Visual_Generation, 1 Morning and 1 Night switch); `type SimulationConfig`
    - The config describes only what the Simulated_User does; it names no Selection winner, Fossil, Extinction or look generation
    - `types.ts`: `WeekEvent`, `SimulatedWeek`, `Outcome`, `SimulationDeps`, `SimulationResult` and `RegretDraw` as typed in the design
    - Both files import only `zod` and other `src/core/` modules
    - _Requirements: 8.1, 8.2, 9.3_

  - [ ] 1.3 Add this spec's strings to `src/i18n/en.json`
    - Every key of the design's catalog table, flat and dotted, matching the `KEY_PATTERN` of `src/i18n/en.test.ts`, in the voice of `.kiro/steering/voice.md`: `landing.*` (title, description, tagline, pitch, open, the three moments, today, simulated, repo, license), `install.*`, `qr.*` (with `{url}` in `qr.alt`), `tour.*`, `settings.show-tour`, `slider.*` (title, subtitle, `day` with `{n}`, play, pause, `value` with `{day}` and `{time}`), `simulated.label`, `simulated.memory`, `simulated.share`
    - Week_Sentences reuse the existing Spec 4, 5 and 6 keys; add none for them. No streaks, guilt or badges; every reason is one sentence. Do not create `es.json`
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.9, 2.1, 2.3, 2.4, 3.4, 3.5, 6.2, 6.5, 7.4, 13.1, 13.2, 14.5, 14.6, 16.1, 16.2_

  - [ ] 1.4 Add the `demo-week` Collection
    - `src/core/genome/bindable.ts`: `INTERNAL_COLLECTIONS` gains `demo-week`, so `isBindableGenome` refuses it and the Birth_Client and Mutation_Client never send it
    - `src/shell/profile/shell-collections.ts`: `SHELL_COLLECTIONS` gains `demo-week` with the Week_Seed fields, so `defineShellCollections` defines it in every Profile
    - The existing Spec 3 to 6 tests stay green unchanged
    - _Requirements: 12.1, 12.2_

  - [ ] 1.5 Write example tests for the Week_Shift, the Collection and the catalog
    - `src/core/time/week-shift.test.ts`: a week ending 3 days and 5 hours before `now` shifts by 3 and its end lands within the 24 hours before `now`; a week ending after `now` shifts by 0; `shiftInstant` keeps the local time of day in the Simulation_Time_Zone across a DST change; every shifted instant moves by the same amount
    - `src/core/genome/bindable.test.ts` (extended): a genome reading or writing `demo-week` is not bindable
    - `src/i18n/en.test.ts` (extended): every key of this spec exists and matches the key pattern; `landing.tagline` and `landing.pitch` equal the `product.md` sentences; `landing.today` holds neither "kernel" nor "full operating system"
    - _Requirements: 1.5, 12.2, 12.4, 16.2_

- [ ] 2. Build the Tour_State
  - [ ] 2.1 Implement `src/shell/judge-tour/tour-state.ts`
    - `TourAction`, `TourRecord`, `TourState`, `initialTourState(record | null)` (visible iff not dismissed) and `tourReducer(record, action)` as in the design: from a dismissed record `osOpened`, `profileSwitched` and `stepPressed` keep the card hidden and only `reopened` shows it, leaving `dismissed: true`; `dismissed` hides it and sets `dismissed: true`; from a non-dismissed record every other action keeps it visible
    - Pure: no storage, no React, no DOM
    - _Requirements: 6.8, 7.1, 7.5, 7.7_

  - [ ] 2.2 Write property test for the tour dismissal
    - **Property 2: A dismissed tour reappears only when reopened**
    - `src/shell/judge-tour/tour-state.prop.test.ts`, `numRuns` at least 100: `fc.array(fc.constantFrom("osOpened", "profileSwitched", "stepPressed", "dismissed", "reopened"))` folded through `tourReducer` from a fresh record; for every step after a `dismissed` action the card is visible only if a `reopened` action occurred after that `dismissed` and before or at that step, and no `osOpened`, `profileSwitched` or `stepPressed` step turns a hidden card visible
    - **Validates: Requirements 7.6, 7.7**

  - [ ] 2.3 Implement `src/shell/judge-tour/tour-record.ts`
    - `TourRecordStore` with `read()` and `write(record)`; `createTourRecordStore()` over idb-keyval database `clayos-device` (the Device_Record database) under the key `tour`, strict `{ dismissed: boolean }` parsing (an invalid or missing record reads as not dismissed), and a memory copy that `read` returns after a failed `write`
    - _Requirements: 7.2, 7.3_

  - [ ] 2.4 Write example tests for the Tour_State and the Tour_Record
    - `src/shell/judge-tour/tour-state.test.ts`: a fresh record shows the card; `stepPressed` keeps it visible; `dismissed` then `osOpened` keeps it hidden; `reopened` shows it with `dismissed` still true
    - `src/shell/judge-tour/tour-record.test.ts` (`fake-indexeddb`): write then read round-trips; the record sits in `clayos-device` beside the Device_Record and does not depend on the Active_Profile; a rejecting `set` keeps the dismissed value for the session; an invalid stored value reads as not dismissed
    - _Requirements: 6.8, 7.1, 7.2, 7.3, 7.5_

- [ ] 3. Build the Simulation
  - [ ] 3.1 Implement `src/core/simulation/mutation-source.ts`
    - `createSimulationMutationSource(cache, { onAsk? })` implementing the Spec 4 `MutationSource`: `lookupMutationCache` by Genome_Content_Key with the Demo_Store_Schema, `nextVersion` and the scripted `now`; an entry whose proposal `applyMutation` accepts answers `{ proposal, origin: "cache" }`; otherwise `onAsk(incumbent)` is called and the answer is no proposal
    - No network call and no import of `src/pages/` (the cache lookup and schema used here must come from `src/core/`; move or re-export the pure lookup into `src/core/evolution/` if it lives under `src/pages/api/_mutate/` today, leaving a one-line re-export so no existing import changes)
    - _Requirements: 8.1, 8.3, 8.8_

  - [ ] 3.2 Implement `src/core/simulation/user.ts`
    - `taskShape(genome, random)` returning `{ durationMs, steps, regret }`: a base cost per block type, extra steps for needed information placed later in the block order, a chance of `search` or `reopen` when a needed block is hidden or late, and spread drawn only from the seeded `Random`
    - Two genomes that differ in block order or in a hidden block give different expected costs, so a real mutation changes fitness
    - _Requirements: 8.2, 8.6_

  - [ ] 3.3 Implement `src/core/simulation/script.ts`
    - `buildScript(config, random)` returning the Spec 4 loop's `ScriptItem[]` in instant order from `config.start`: a minute `tick` for every simulated minute the Environment_Engine needs, `window opened` / `taskStarted` / `step`×n / `taskFinished` or `abandoned` / `window closed` per session using `taskShape`, the night `editGene` Look_Changes, and no sessions for a dropped species after its day so its Extinction_Window elapses
    - The script closes every window and lets every idle Task end before the last item, so the run ends with no running Trial
    - _Requirements: 8.2, 8.3, 8.6, 8.9_

  - [ ] 3.4 Implement `src/core/simulation/run.ts`
    - `runSimulation(deps)`: one `Random` from the seed, one `scriptedClock` over the script's instants, `createEvolutionLoop` in Compressed_Mode with the Simulation_Mutation_Source, the three Demo_Genomes added as newborns, and `runScript` over the script
    - Beside the loop, a look and environment driver: each `editGene` item runs `detectLook` and `lookReducer` with the Simulation_Time_Zone and applies an accepted Look_Proposal to the Visual_Lineage; each `tick` runs `stepEnvironment` with the Simulation_Time_Zone and no Study_Block and, on a switch, wears `lookFor(state, to)` through `applyGeneChanges`, `acceptVisual` and a `wear` action
    - Collects an `Outcome` for each accepted mutation, Selection, Extinction, Visual_Generation added and Environment_Switch in engine order, and returns the final Evolution_State, Visual_Lineage, Environment_State, Environment_Use, outcomes, seed, config, start and end
    - Reads no wall clock and no `Math.random`; imports only `zod` and `src/core/`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.9, 9.4_

  - [ ] 3.5 Implement `src/core/simulation/week-schema.ts` and `src/core/simulation/week.ts`
    - `WeekEventSchema` and `SimulatedWeekSchema` (strict): every genome through `AppGenomeSchema`, every Visual_Genome through `VisualGenomeSchema`, every Task, Selection, Look_Signal and proposal record through its Spec 4, 5 and 6 schema, events in time order, and an optional `keys` check that every Week_Event `key` is in a given key set (the Validate_Script passes the keys of `en.json`)
    - `simulatedWeekId(weekWithoutId)`: FNV-1a over canonical JSON (sorted keys), pure arithmetic
    - `buildSimulatedWeek(result)` with `toRecords`, `toVisualRecords` and `toEnvironmentRecord`, one Week_Event per outcome with the existing Spec 4, 5 and 6 catalog key and values; `weekMinimumsMet(week, minimums)` returning the names of unmet minimums; `weekIncumbents(week)` returning the Incumbent genome of each living species at the end
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 11.1_

  - [ ] 3.6 Implement `src/core/simulation/slider.ts` and `src/core/simulation/index.ts`
    - `sliderView(week, instant, species)` returning the design's `SliderView`: the Week_Events at or before the instant newest first, the `lineageGraph` of the shown Family over the Specimens that had entered by then, each node's Specimen_Status at the instant from replaying the selection and extinction events, `extinctAt` for an extinction event the instant just crossed, and the Visual_Generation and Environment current then
    - Pure: reads only its arguments
    - `index.ts` exports config, types, mutation-source, user, script, run, week-schema, week and slider
    - _Requirements: 13.5, 13.6, 13.7, 13.8, 13.9, 13.10_

  - [ ] 3.7 Add the simulation fixtures in `src/core/simulation/testing/`
    - `fixture-cache.ts`: Mutation_Cache_Entries for the three Demo_Genomes built in code (no read of `src/demo/cache/`), each with a proposal `applyMutation` accepts
    - `fixture-config.ts`: a short Simulation_Config (2 or 3 simulated days, fewer ticks) that still meets the Week_Minimums with the fixture cache, so tests run fast
    - `fixture-week.ts`: `buildFixtureWeek()` running `runSimulation` with both fixtures and `buildSimulatedWeek`, used by the shell and script tests
    - _Requirements: 8.7, 9.3_

  - [ ] 3.8 Write property test for simulation determinism
    - **Property 1: The simulation is deterministic for a seed**
    - `src/core/simulation/run.prop.test.ts`, `numRuns` at least 100: a seed from `fc.integer({ min: 0, max: 4_294_967_295 })`, two `runSimulation` runs with the fixture config, the Demo_Genomes and the fixture cache, then `buildSimulatedWeek` on both; `JSON.stringify` of the two weeks is identical (same Lineage_Graph, Fossils and Causes_Of_Death, Visual_Generations and Environment_Switches)
    - **Validates: Requirements 8.7**

  - [ ] 3.9 Write example tests for the Simulation
    - `src/core/simulation/mutation-source.test.ts`: a cached Incumbent gets its proposal with origin `cache`; an uncached one gets no proposal and triggers `onAsk`; a proposal `applyMutation` rejects gets no proposal
    - `src/core/simulation/user.test.ts`: a genome with the needed block first costs fewer steps on average than the same genome with it last, over a fixed seed
    - `src/core/simulation/run.test.ts`: the fixture run meets the Week_Minimums, holds at least one Selection the Candidate won, ends with no running Trial, and its instants all lie between the config start and end
    - `src/core/simulation/week.test.ts`: one Week_Event per outcome with a key present in `en.json`; `weekMinimumsMet` names each missing minimum for a week with the extinction removed; `simulatedWeekId` changes when one record changes and not when keys are reordered; `SimulatedWeekSchema` rejects an extra field and a bad genome; `weekIncumbents` lists one genome per living species
    - `src/core/simulation/slider.test.ts`: at the start no Selection is listed; at the end every event is listed newest first; a node shows `trial` before its Selection and `incumbent` or `fossil` after; crossing the extinction instant names its nodes in `extinctAt`; the generation and Environment match the last `visual` and `environment` events before the instant; the input week is not mutated
    - `scripts/scans.test.ts` (extended): a fixture at `src/core/simulation/x.ts` importing `react` or a `src/shell/` module, or calling `fetch` or `Date.now()`, is reported; the real `src/core/simulation/` folder reports nothing
    - _Requirements: 8.1, 8.6, 8.8, 8.9, 9.2, 9.3, 9.5, 13.5, 13.6, 13.7, 13.8, 13.10_

- [ ] 4. Checkpoint - pure core
  - `npm test` and `npm run validate` both exit 0; Properties 1 and 2 run at least 100 cases each; the core boundary and determinism scans pass over `src/core/simulation/` and `src/core/time/week-shift.ts` with no scan change.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 5. Write the simulate-week script and the week file
  - [ ] 5.1 Add the Simulated_Week to the Validation_Registry
    - `scripts/validation-registry.ts`: append `{ pattern: "src/demo/week/**", schemaName: "simulated-week", schema: SimulatedWeekSchema }` after the existing entries, so no existing path changes its schema
    - `scripts/validate.ts`: for files routed to `simulated-week`, pass the keys of `src/i18n/en.json` to the key check and run `checkAa` on every Visual_Genome the week holds
    - _Requirements: 9.5_

  - [ ] 5.2 Implement the normal run of `scripts/simulate-week.ts`
    - `main(deps)` with the design's `SimulateWeekDeps`; `--seed=<n>` parsing (a whole number from 0 to 4 294 967 295, else print the accepted form and exit non-zero before anything runs); the Mutation_Cache read from `src/demo/cache/mutate/` with `fs` and `MutationCacheEntrySchema` (never the Vite glob)
    - Without `--record`: no AiProvider is created, `ANTHROPIC_API_KEY` is never read, and no network call is made; run `runSimulation`, `buildSimulatedWeek` and `weekMinimumsMet`; on a missing minimum leave the file unchanged, name each missing minimum and exit non-zero after the report; otherwise write `src/demo/week/simulated-week.json` (two-space JSON, trailing newline)
    - The report: the seed, the counts of Selections, Fossils, Extinctions, Visual_Generations and Environment_Switches, each Week_Incumbent with whether a Mutation_Cache_Entry answers it, and whether the file was written
    - `package.json`: `"simulate-week": "tsx --env-file-if-exists=.env scripts/simulate-week.ts"`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

  - [ ] 5.3 Add the Record_Flag to `scripts/simulate-week.ts`
    - `--record` with an empty `ANTHROPIC_API_KEY`: print that recording needs the key and exit non-zero before running anything or writing any file
    - With a key: the Anthropic_Adapter from `readServerEnv`; every Incumbent the Simulation_Mutation_Source's `onAsk` reports and every Week_Incumbent with no entry is sent once to the Spec 4 `runMutation` in-process with a Fitness_Summary of its Task_Records and the Demo_Store_Schema, with no Rate_Limiter, daily cap or Demo_Daily_Ceiling; a `model` or `fallback-model` answer is written to `src/demo/cache/mutate/<genomeId>.json` as a `MutationCacheEntry` with `recordedWith` and `recordedAt` (ISO 8601 UTC); then the Simulation runs again with the enlarged cache until no new entry is written, and the week is built from entries alone
    - Reuse the safe-file-name and redaction helpers of `scripts/record-cache.ts`; never print the key
    - _Requirements: 11.2, 11.3, 11.4, 11.5, 11.6_

  - [ ] 5.4 Write example tests for the registry and the script
    - `scripts/validation-registry.test.ts` (extended): `src/demo/week/simulated-week.json` routes to `simulated-week`, and every existing path keeps its schema
    - `scripts/validate.test.ts` (extended): a temp root with the fixture week passes; a week with an unknown Week_Event key, or a visual genome below AA, fails naming the file
    - `scripts/simulate-week.test.ts` (temp dirs, fixture cache entries written to the temp mutate dir, `FakeAiProvider`): a normal run writes the file, makes no provider call and never reads `ANTHROPIC_API_KEY` (a getter spy on the env object); `--seed=-1` and `--seed=abc` exit non-zero with nothing written; a config whose user never drops an app leaves the existing file byte-identical, names "extinctions" and exits non-zero; `--record` with no key exits non-zero before writing; `--record` with the fake provider writes one entry for an uncached Week_Incumbent with `recordedWith` and `recordedAt`; two runs with the same seed write the same bytes; the report lists each Week_Incumbent with its cache status
    - _Requirements: 9.5, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 11.2, 11.3, 11.4, 11.5_

  - [ ] 5.5 Generate `src/demo/week/simulated-week.json`
    - Run `npm run simulate-week` (normal run, no key, no network) and commit the file it writes; never edit the file by hand
    - If a Week_Minimum is missing, change only the Simulated_User's behavior in `SIMULATION_CONFIG` (sessions, edits, `dropAfterDay`) and rerun until the report shows every minimum met; then `npm run validate` exits 0
    - Remove any hand-made demo history from `src/demo/` (Specimens, Task_Records, Selections, Look_Signals, Look_Proposals or Environment_Switches of the demo Profile outside this file), so the Simulated_Week is the only source
    - The report will show Week_Incumbents with no Mutation_Cache_Entry until the user runs `npm run simulate-week -- --record` by hand with a key; leave them as they are here
    - _Requirements: 9.1, 9.3, 9.4, 9.6, 10.1_

  - [ ] 5.6 Update check 4 of `.kiro/agents/demo-keeper.md`
    - Check 4 requires one Mutation_Cache_Entry for each distinct Genome_Content_Key of the Demo_Path_Genomes: the nine genomes of Spec 4 and the Week_Incumbents read from `src/demo/week/simulated-week.json`
    - A missing Week_Incumbent entry names `npm run simulate-week -- --record` as the fix; a missing entry for one of the nine keeps `npm run record-cache`
    - _Requirements: 11.1, 11.7_

- [ ] 6. Load the week into the demo Profile
  - [ ] 6.1 Implement `src/shell/week/week-seed.ts` and `src/shell/week/bundled-week.ts`
    - `bundled-week.ts`: imports `src/demo/week/simulated-week.json`, parses it with `SimulatedWeekSchema` and exports `BUNDLED_WEEK`, so the week ships in the client build
    - `week-seed.ts`: `DEMO_WEEK_COLLECTION`, the strict `WeekSeedRecordSchema` (`id: "week-seed"`, `kind: "seed"`, `weekId`, `loadedAt`, `shiftDays`, `genomeIds`), `isWeekSeeded(records, weekId)` and `loadWeekIntoProfile({ store, profileId, week, now })` as in the design: a no-op when the seed for this week id exists; otherwise `weekShift`, `shiftInstant` on every instant of the week's records, replace `specimens`, `tasks`, `selections`, `visuals`, `look-signals`, `environment` and `environment-use`, then write the Week_Seed
    - Refuses any `profileId` other than `DEMO_PROFILE_ID` (returns `{ loaded: false }` and writes nothing)
    - _Requirements: 12.3, 12.4, 12.6, 12.9_

  - [ ] 6.2 Implement `src/shell/week/simulated-label.ts`
    - `demoWeekActive(profileId, seedRecords, weekId)`: true only for `DEMO_PROFILE_ID` holding a Week_Seed with that id
    - `isSimulatedSpecimen(seed, genomeId)`: true for a genome id the Week_Seed lists
    - _Requirements: 14.1, 14.2, 14.3_

  - [ ] 6.3 Wire the Week_Seed into `src/shell/desktop/ProfileDesktop.tsx`
    - Optional `week` prop defaulting to `BUNDLED_WEEK`; for the demo Profile, `loadWeekIntoProfile` runs with `clock.now()` before the Spec 4, 5 and 6 hosts read their records, and the hosts then load from the stored records with no Notification for any event inside the week; an Own_Profile skips it
    - Stop seeding the demo Population from the Demo_Genomes with `addNewborn` when a Week_Seed exists, so the Dock shows the Week_Incumbents and the Fossil_Record holds the week's Fossils
    - The Birth_Client's `installedIds` returns every genome `id` in the Evolution_State's specimens, Fossils included
    - Expose the `demo-week` records and `demoWeekActive` to the surfaces that need the Simulated_Label
    - _Requirements: 12.3, 12.5, 12.6, 12.7, 12.8, 12.9_

  - [ ] 6.4 Write example tests for the Week_Seed and the labels helper
    - `src/shell/week/week-seed.test.ts` (in-memory store, fixture week): the first load replaces the seven Collections and writes one Week_Seed; a second load is a no-op; a different week id replaces the records again; every instant moves by the same whole number of days and the end lands within 24 hours before `now`; an Own_Profile id writes nothing
    - `src/shell/week/simulated-label.test.ts`: `demoWeekActive` false for an Own_Profile, for a demo Profile with no seed and for a stale week id; `isSimulatedSpecimen` true only for listed ids
    - _Requirements: 12.3, 12.4, 12.6, 14.1, 14.2, 14.3_

  - [ ] 6.5 Write example tests for the demo Profile with the week
    - `src/shell/desktop/Desktop.week.test.tsx` (jsdom, `fake-indexeddb`, fixture week through the `week` prop, scripted Clock, `FakeAiProvider`-backed fetch spy): opening the demo shows the Week_Incumbents in the Dock and posts no Notification for week events; the Evolution_Lab's Fossil_Record lists the week's Fossils; a birth whose answer takes a Fossil's `id` gets the next free id; the Memory_Window lists Learned_Facts with their Fact_Source; an Own_Profile opens with no week records; no `fetch` happens while loading the week
    - _Requirements: 12.3, 12.5, 12.6, 12.7, 12.8, 12.9_

- [ ] 7. Build the Time_Slider
  - [ ] 7.1 Implement `src/shell/time-slider/slider-model.ts`
    - `createSliderController(week, { reducedMotion })` with `instant`, `setInstant` (clamped to the week), `play(onFrame)` (a GSAP tween of the instant from its position to the week end over 30 s that stops at the end, through the `motion.ts` wrappers), `pause` and `dayTicks()` ("Day 1" to "Day 7" from `slider.day`)
    - Starts at the end of the week; under Reduced_Motion `play` still advances the instant and the view changes with fades only
    - _Requirements: 13.2, 13.3, 13.4, 13.12, 13.13_

  - [ ] 7.2 Implement `src/shell/time-slider/LookSwatch.tsx` and `src/shell/time-slider/TimeSlider.tsx`
    - `LookSwatch`: a small preview of a Visual_Generation with its CSS variables scoped to the swatch element (the Spec 5 Live_Preview technique), never touching `:root`
    - `TimeSlider`: title `slider.title` with the Simulated_Label and `slider.subtitle`; a native range input from start to end with day ticks, accessible name, `aria-valuetext` from `slider.value` (day and 24-hour time without a leading zero through `localTimeLabel` in the Simulation_Time_Zone), arrow, Home and End keys and a target at least 44 px tall; a play and pause button; the `sliderView` rendered within one frame of each change
    - The view: Week_Events newest first with day, time, an inline stroke SVG icon per kind (1.8 px stroke, no emoji) and the Week_Sentence as plain text; the Family_Tree of the shown Family from the view's nodes and statuses; the Spec 4 `animateExtinction` on nodes in `extinctAt` (a fade under Reduced_Motion); the `LookSwatch` and the Environment name
    - No store write, no Kit_Event, no Window_Manager action and no theme change
    - _Requirements: 13.1, 13.2, 13.3, 13.5, 13.6, 13.7, 13.8, 13.10, 13.11, 13.12, 16.1, 16.3, 16.4, 16.5_

  - [ ] 7.3 Show the Time_Slider in `src/shell/evolution-lab/EvolutionLab.tsx`
    - While `demoWeekActive`, render the Simulated_Label beside the Evolution_Lab title and the `TimeSlider` for the shown Family; otherwise neither appears
    - _Requirements: 13.1, 13.13, 14.1_

  - [ ] 7.4 Write example tests for the Time_Slider
    - `src/shell/time-slider/slider-model.test.ts`: seven day ticks; `setInstant` clamps; `play` with a stubbed GSAP timeline reaches the end and stops
    - `src/shell/time-slider/TimeSlider.test.tsx` (jsdom, fixture week): it starts at the end; Home shows no Selection and End shows them all; ArrowLeft moves the value text; the value text reads "Day 3, 9:05" style with no leading zero; the extinction motion runs when crossing the extinction instant and a fade runs under a stubbed reduced-motion `matchMedia`; a Hypothesis `<img src=x>` renders as text; a store spy, a Kit_Event sink and `document.documentElement.style` are unchanged after dragging
    - `src/shell/evolution-lab/EvolutionLab.test.tsx` (extended): the label and the slider appear only while `demoWeekActive`
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.10, 13.11, 13.12, 13.13, 14.1_

- [ ] 8. Checkpoint - demo history
  - `npm test` and `npm run validate` both exit 0; `src/demo/week/simulated-week.json` passes the `simulated-week` schema; the existing Spec 2 to 6 Desktop, Evolution_Lab and profile tests stay green.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 9. Build the Landing_Page and the PWA metadata
  - [ ] 9.1 Implement `src/pages/_landing/site-url.ts` and `src/pages/_landing/qr.ts`
    - Add the `uqr` dependency
    - `site-url.ts`: `SITE_URL` from `import.meta.env.PUBLIC_SITE_URL` with trailing slashes removed (the one config value), `isHttpsUrl`, `osUrl`, `QR_READY`
    - `qr.ts`: `qrSvg(text, { quietZone = 4 })` from `uqr`'s `encode(text, { ecc: "M" })`, drawing one `<path>` of dark modules with `fill="var(--clay-color-ink)"` on a `var(--clay-color-surface)` background, a `role="img"` and an `aria-label` passed in; no network
    - _Requirements: 3.1, 3.2, 3.3, 3.5_

  - [ ] 9.2 Draw the ClayOS_Icons
    - `public/icon.svg`: the project's own clay-pebble drawing using no third-party mark, with a safe zone for the maskable crop
    - `scripts/make-icons.ts` (run by hand, committed): renders `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` and `apple-touch-icon-180.png` into `public/` from the SVG with `sharp` (added as a dev dependency); run it once and commit the PNGs
    - _Requirements: 4.3, 4.4, 16.6_

  - [ ] 9.3 Implement `src/pages/manifest.webmanifest.ts` and `src/pages/_pwa/PwaHead.astro`
    - Manifest endpoint with `prerender = true`: `name` "ClayOS", `short_name`, `description` from `landing.tagline`, `start_url` `/os`, `scope` `/`, `display` `fullscreen`, `display_override` `["fullscreen", "standalone"]`, `theme_color` and `background_color` from `DEFAULT_VISUAL_GENOME.colors.ground`, and the icons with sizes, types and `purpose` (`any` and `maskable`)
    - `PwaHead.astro`: the manifest link, the `theme-color` meta, the SVG icon and Apple touch icon links, `apple-mobile-web-app-capable` and `-status-bar-style` metas, and a small inline script that registers `/sw.js` with scope `/` when `"serviceWorker" in navigator`, swallowing a rejection
    - _Requirements: 4.1, 4.2, 4.3, 4.5, 4.6, 5.1_

  - [ ] 9.4 Implement the Install_Control
    - `src/pages/_landing/install.ts`: `wireInstall(root, strings)` keeping `beforeinstallprompt` (`preventDefault`, store it) and showing the Install button; a click calls `prompt()`; `appinstalled` or a matching `(display-mode: fullscreen)` or `(display-mode: standalone)` shows `install.installed`; with no prompt event, the iOS steps on iOS Safari and the browser-menu steps elsewhere
    - `src/pages/_landing/InstallControl.astro`: the markup with strings from `en.json`, a 44 × 44 px button with an accessible name and a visible focus ring, and the script import
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6_

  - [ ] 9.5 Implement the Landing_Page `src/pages/index.astro`
    - Static page; the `:root` rule from `cssVariablesToRootRule(toCssVariables(DEFAULT_VISUAL_GENOME))` inlined, and Instrument Serif, Geist and Geist Mono loaded as `src/pages/os/index.astro` does; title and description from `landing.title` and `landing.description`; `PwaHead`
    - Content from `en.json` only: the Tagline as the display-serif `<h1>` with the Pitch below; the Open_Link to `/os` as the primary action with no form; the three moments, one line each with an inline stroke SVG icon (1.8 px stroke); the today line; the simulated line; the Repo_URL link and "MIT licensed"; the `InstallControl`; the Phone_QR from `qrSvg(osUrl(SITE_URL))` with `qr.alt` naming the OS_URL and the OS_URL as text beside it, or the QR_Placeholder with `qr.placeholder` when `QR_READY` is false, printing one `console.warn` line naming `PUBLIC_SITE_URL` at build
    - No client script besides the Install_Control and the Service_Worker registration; colors from CSS variables, sizes on the type scale, spacing in multiples of 4 px, no horizontal scroll from 390 to 1440 px, reserved space for the QR box
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 3.2, 3.4, 3.5, 3.6, 14.7, 16.1, 16.3, 16.4_

  - [ ] 9.6 Add the PWA head to `src/pages/os/index.astro`
    - Include `PwaHead` in the `/os` page; nothing else on the page changes
    - _Requirements: 4.5, 5.1_

  - [ ] 9.7 Write example tests for the landing and the PWA metadata
    - `src/pages/_landing/qr.test.ts`: `qrSvg` of an OS_URL yields a module grid equal to `encode(text, { ecc: "M" }).data`, a quiet zone of at least 4 modules, `var(--clay-color-…)` fills and no hex color; `QR_READY` logic through `isHttpsUrl`: false for `""`, `http://x.test` and `not a url`, true for `https://x.test`; `osUrl("https://x.test")` is `https://x.test/os`
    - `src/pages/_landing/install.test.ts` (jsdom): a dispatched `beforeinstallprompt` shows the button and a click calls `prompt`; `appinstalled` swaps in the installed line; a stubbed `matchMedia` for `standalone` shows the installed line at once; an iOS Safari user agent shows the iOS steps and another shows the menu steps; the button has an accessible name
    - `src/pages/_landing/manifest.test.ts`: the endpoint's `GET` JSON holds every field of Requirement 4.1, `theme_color` and `background_color` equal to the `ground` color, the 192 and 512 icons and one `maskable` icon, a `start_url` inside `scope` and a `display` other than `browser`; every icon file exists in `public/`
    - `src/pages/_landing/index.test.ts` (Astro Container API): the `<h1>` holds the Tagline and the Pitch follows; the Open_Link `href` is `/os` and the page holds no `<form>`; the three moment lines, the today and simulated lines, the Repo_URL and the license appear; the inline `:root` rule equals the `/os` page's; with no `PUBLIC_SITE_URL` the QR_Placeholder shows; the only scripts are the install and SW ones
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.10, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.2, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3, 4.6_

- [ ] 10. Build the Service_Worker
  - [ ] 10.1 Implement `src/sw.ts`
    - No imports; `SHELL_CACHE` and `APP_SHELL` placeholders; `install` → `caches.open(SHELL_CACHE)` and `addAll(APP_SHELL)`; `activate` → delete every cache whose name starts with the ClayOS prefix and differs from `SHELL_CACHE`; `fetch` → same-origin only (any other origin is left to the browser and never requested by the worker), `/api/` passes to the network unstored, navigations to `/` and `/os` go network-first with the cached page as the fallback, App_Shell files go cache-first with a network fallback
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 5.6, 5.8_

  - [ ] 10.2 Implement `scripts/pwa-integration.ts` and add it to `astro.config.mjs`
    - `clayosPwa()` on `astro:build:done`: transpile `src/sw.ts` with esbuild's `transform` into `<outDir>/sw.js`; walk `outDir` for every emitted file except `.map` files and `sw.js`, as root-relative URLs with `/` and `/os` for the two pages; hash the sorted list into the cache name `clayos-shell-<hash>`; replace both placeholders
    - `astro.config.mjs`: `integrations: [react(), clayosPwa()]`, so the Vercel adapter copies the finished `sw.js` into `.vercel/output/static/`
    - _Requirements: 5.2, 5.7_

  - [ ] 10.3 Write example tests for the Service_Worker and the integration
    - `src/sw.test.ts` (a fake `self`, `caches` and `fetch` in a small harness that evaluates the transpiled worker): install caches every listed file; activate deletes an old `clayos-shell-*` cache and keeps a non-ClayOS cache; a failing navigation to `/os` answers the cached page; a cached App_Shell file is answered without `fetch`, a missing one calls `fetch`; `/api/health` is fetched and not stored; a cross-origin request is never fetched by the worker
    - `scripts/pwa-integration.test.ts` (temp outDir): the written `sw.js` lists the emitted files without `.map` files, the cache name changes when one file is added, and no placeholder remains
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 5.6, 5.8_

  - [ ] 10.4 Extend the build test `src/pages/os/_index.build.test.ts`
    - The one real Vercel build (still with no environment variables and an empty `envDir`) emits `.vercel/output/static/index.html`, `manifest.webmanifest`, `sw.js` with a non-empty precache list holding `/os` and every `/_astro/` file the `/os` page references, `icon.svg` and the four PNGs
    - `index.html` holds the Open_Link, the QR_Placeholder and the PWA head; `os/index.html` holds the manifest link, the `theme-color` meta and the Apple metas; the `/os` JavaScript holds the bundled Simulated_Week id and the Bundled_Cache entries, so the demo path needs no network once cached; the build log holds exactly one `PUBLIC_SITE_URL` warning and the build succeeds
    - _Requirements: 1.1, 3.3, 3.4, 4.1, 4.5, 5.2, 5.7, 12.9_

  - [ ] 10.5 Extend the custom-cursor scan to `public/`
    - `scripts/scans.ts` and `scripts/validate.ts`: the text files read for the custom-cursor scan are those under `src/` and `public/`
    - `scripts/scans.test.ts` (extended): a fixture `public/x.css` with `cursor: none` and a fixture `public/x.svg` with `cursor: url(` are reported; the real `public/` reports nothing
    - _Requirements: 15.8_

- [ ] 11. Checkpoint - landing and PWA
  - `npm test`, `npm run validate` and `npm run build` all exit 0; the build test finds the manifest, `sw.js` with its precache list and the icons in `.vercel/output/static/`.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 12. Build the Judge_Tour
  - [ ] 12.1 Implement `src/shell/judge-tour/mutate-ready.ts`
    - `mutateReadyApp(installed, evo, cache, ctx)`: the first Installed_App in Dock order whose Incumbent's Genome_Content_Key has a Mutation_Cache_Entry whose proposal `applyMutation` accepts on that Incumbent, else `null`
    - _Requirements: 6.4, 6.5_

  - [ ] 12.2 Implement `src/shell/judge-tour/JudgeTourCard.tsx`
    - A non-modal card (no focus trap, no backdrop, `role="region"` with an accessible name) in the Work_Area above every Window and below the Notifications; title `tour.title`; the Ask_Step, Mutate_Step and Visual_Step as buttons with one line each and inline stroke SVG icons (1.8 px stroke); a dismiss button named `tour.dismiss`; the `tour.needs-app` line when the parent says no Mutate_Ready_App exists
    - Below 640 px of Viewport width it spans the Work_Area minus 16 px on each side and stays clear of the Request_Bar and the Dock; colors from CSS variables, 44 × 44 px targets, focus rings, GSAP fade in and out (opacity only under Reduced_Motion)
    - _Requirements: 6.1, 6.2, 6.5, 6.7, 6.8, 6.9, 16.1, 16.3, 16.4_

  - [ ] 12.3 Wire the Judge_Tour into the Desktop and the Settings_Window
    - `src/shell/desktop/Desktop.tsx` (root): read the Tour_Record with `createTourRecordStore`, hold the Tour_State, dispatch `osOpened` on mount and `profileSwitched` on a profile change, and pass the state and handlers to `ProfileDesktop`
    - `src/shell/desktop/ProfileDesktop.tsx`: render `JudgeTourCard` while `cardVisible`; the Ask_Step focuses the Request_Bar's text field with the Suggestion_Chips in view; the Mutate_Step opens or focuses the `mutateReadyApp` window and focuses its "Mutate now" control, or focuses the Request_Bar and shows `tour.needs-app`; the Visual_Step opens or focuses the Visual_DNA_Window; each step dispatches `stepPressed`; dismiss dispatches `dismissed` and writes the Tour_Record, keeping the card hidden if the write fails
    - `src/shell/settings/SettingsWindow.tsx`: a `settings.show-tour` button after "Share my week" that dispatches `reopened` and leaves the Tour_Record as dismissed
    - _Requirements: 6.1, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.1, 7.2, 7.3, 7.4, 7.5_

  - [ ] 12.4 Write example tests for the tour pieces
    - `src/shell/judge-tour/mutate-ready.test.ts`: picks the first app in Dock order with an accepted cached mutation; skips one whose cached proposal `applyMutation` rejects; `null` when none
    - `src/shell/judge-tour/JudgeTourCard.test.tsx` (jsdom): title, three steps and the dismiss name; pressing a step calls its handler and the card stays; the narrow layout uses 16 px insets; no element outside the card is made inert or `aria-hidden`
    - _Requirements: 6.2, 6.4, 6.5, 6.7, 6.8, 6.9_

  - [ ] 12.5 Write example tests for the tour on the Desktop
    - `src/shell/desktop/Desktop.tour.test.tsx` (jsdom, `fake-indexeddb`, fixture week, fixture Bundled_Cache mutations): a first open shows the card; the Ask_Step moves focus to the Request_Bar; the Mutate_Step opens the Mutate_Ready_App window with focus on "Mutate now"; with no Mutate_Ready_App it focuses the Request_Bar and shows the needs-app line; the Visual_Step opens the Visual_DNA_Window and a second press focuses it; a Dock tile stays clickable while the card shows; dismissing hides it and a remount keeps it hidden; switching to an Own_Profile keeps it hidden; "Show the judge tour" in Settings shows it again and a remount hides it again
    - `src/shell/settings/SettingsWindow.test.tsx` (extended): the "Show the judge tour" control follows "Share my week" and has an accessible name
    - _Requirements: 6.1, 6.3, 6.4, 6.5, 6.6, 6.7, 7.1, 7.2, 7.4, 7.5_

- [ ] 13. Label the simulated week everywhere
  - [ ] 13.1 Add the Simulated_Labels to the surfaces
    - `src/shell/evolution-lab/SpecimenCard.tsx`: the Simulated_Label beside the Born row and the "Why it survived" section for a Simulated_Specimen
    - `src/shell/desktop/generation-label.ts`: the Generation_Label ends with the Simulated_Label for a Simulated_Specimen
    - `src/shell/topbar/TopBar.tsx`: the Time_Recovered_Counter shows the Simulated_Label with its estimate while `demoWeekActive`
    - `src/shell/memory/MemoryWindow.tsx`: the `simulated.memory` line while `demoWeekActive`
    - `src/shell/share/ShareWindow.tsx`: the `simulated.share` line while `demoWeekActive`, and the copied Share_Text starts with the Simulated_Label; the Share_JSON keeps its strict fields unchanged
    - `ProfileDesktop` passes `demoWeekActive` and the Week_Seed to each surface
    - _Requirements: 14.2, 14.3, 14.4, 14.5, 14.6, 14.7_

  - [ ] 13.2 Write example tests for the Simulated_Labels
    - Extend `src/shell/evolution-lab/EvolutionLab.test.tsx`, `src/shell/desktop/generation-label.test.ts`, `src/shell/topbar/TopBar.test.tsx`, `src/shell/memory/MemoryWindow.test.tsx` and `src/shell/share/ShareWindow.test.tsx`: each shows the label or line with a seeded demo week and a Simulated_Specimen, and none of it in an Own_Profile; the Share_Text starts with "Simulated week" and the Share_JSON still parses with `ShareJsonSchema`
    - _Requirements: 14.2, 14.3, 14.4, 14.5, 14.6_

- [ ] 14. Document the landing, the PWA and the week
  - [ ] 14.1 Add the README sections
    - `README.md`: "Site URL and QR code" (`PUBLIC_SITE_URL` is the one config value, read at build; the QR_Placeholder shows until it is an `https` URL); "The simulated week" (`npm run simulate-week`, `--seed=<n>`, `--record`, produced by the real engines on simulated use and never written by hand, always labeled "Simulated week"); "Refreshing the recorded demo" in the order `npm run record-cache`, then `npm run simulate-week -- --record`, then `npm run validate`; "Install ClayOS" for a desktop browser (the Install button or the browser menu) and for a phone (Android install prompt, iPhone Share then "Add to Home Screen")
    - Never present the demo history as real use or as a pilot result
    - _Requirements: 3.1, 14.7, 17.1, 17.2, 17.3, 17.4_

  - [ ] 14.2 Write example tests for the README
    - `scripts/docs.test.ts` (extended): the README names `PUBLIC_SITE_URL` and the placeholder, `npm run simulate-week` with both flags and "never written by hand", the three refresh commands in that order, the desktop and phone install steps, and no "pilot result" wording next to the simulated week
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 14.7_

- [ ] 15. Checkpoint - features complete
  - `npm test`, `npm run validate` and `npm run build` all exit 0; Properties 1 and 2 run at least 100 cases each.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 16. Polish pass
  - [ ] 16.1 Audit and fix `/`, `/os` and `/os/kit` against the Polish_Checklist
    - Under each Shipped_Generation (Arcilla viva, Dusk, Library), check every item of the "Polish checklist (before the freeze)" and "Hard rules" sections of `.kiro/steering/design-language.md`: colors only from CSS variables with AA text pairs; font sizes only from 12, 13, 14, 15, 17, 20, 26, 32, 46 and 60 px and spacing in multiples of 4 px; a visible focus ring at 3:1 on every focusable control; 44 × 44 px targets; opacity-only motion under Reduced_Motion; no layout shift from first paint, font swap or a streaming genome; no horizontal page scroll from 390 to 1440 px; inline stroke icons at 1.8 px with no emoji; `Intl` dates and 24-hour times without a leading zero
    - Fix each failure in the smallest way in the code it belongs to, keeping the suite green
    - Write `.kiro/specs/clayos-judges/polish-report.md`: one row per checklist item, page and Shipped_Generation with PASS or the fix made (file and change), and no open item
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.9, 16.3, 16.4, 16.5, 16.6_

  - [ ] 16.2 Write guard tests for the polish rules
    - `scripts/polish.test.ts`: no hex, `rgb(` or `hsl(` color literal in `src/pages/index.astro`, `src/pages/_landing/`, `src/shell/judge-tour/` and `src/shell/time-slider/`; every `font-size` and Tailwind text size in those files is on the scale; under each Shipped_Generation the landing's text pairs pass `checkAa` and the focus ring color reaches 3:1 against the surfaces it sits on
    - _Requirements: 15.1, 15.2, 15.3_

- [ ] 17. Demo_Keeper_Run and completion
  - [ ] 17.1 Run the Demo_Keeper and fix every FAIL
    - Invoke the `demo-keeper` agent on the finished code and write its full report (PASS or FAIL with evidence per check) to `.kiro/specs/clayos-judges/demo-keeper-report.md`
    - For each FAIL, apply the smallest fix, record it under that run, then run the Demo_Keeper again and append the new report; repeat until the latest run reports PASS for every check
    - A FAIL of check 4 for a Week_Incumbent, or of checks 3 to 5 for any entry, needs a recording with a real key: stop and ask the user to run `npm run simulate-week -- --record` (or `npm run record-cache`) by hand, then rerun the Demo_Keeper; never write a cache entry by hand
    - _Requirements: 11.7, 18.1, 18.2, 18.3_

  - [ ] 17.2 Final checkpoint - ready for judges
    - On the code of the latest all-PASS Demo_Keeper_Run, `npm run build`, `npm test` and `npm run validate` each exit 0 with no `ANTHROPIC_API_KEY` set in the shell; Properties 1 and 2 run at least 100 cases each; the Polish_Report holds no open item. Never print or read `.env`.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 15.9, 18.3, 18.4_

## Notes

- Every task is required, tests included, matching Specs 4 to 6: no task carries the optional `*` marker.
- Testing budget: exactly the two design properties (task 3.8 for Property 1 and task 2.2 for Property 2), each with `numRuns` of at least 100 and the property tag, plus the example tests per surface that the design's Testing Strategy lists. No other property tests.
- Tests use the `FakeAiProvider`, in-memory stores, scripted Clocks, seeded `Random`, `fake-indexeddb`, the fixtures in `src/core/simulation/testing/` and temp directories, and never the Anthropic API, the network, `.env`, `src/demo/cache/` or `src/demo/week/`.
- Done by hand, outside this plan: `npm run simulate-week -- --record` with a real key (asked for in 17.1 if the Demo_Keeper needs it), deploying to Vercel, and setting the real `PUBLIC_SITE_URL`.
- Requirement 13.9 places the Slider_View in `src/core/time/`; this plan follows the design's `src/core/simulation/slider.ts` to avoid an import cycle, and the requirement should be updated on review.
- Hooks: `tests-after-task` runs `npm test` after every task, so each task leaves the suite green; `validate-genomes` runs `npm run validate` on saves under `src/demo/`, which is why the registry entry (5.1) lands before the week file (5.5); `no-custom-cursor` checks saved `src/` files.
- Boundaries: `src/core/simulation/` and `src/core/time/week-shift.ts` import only `zod` and `src/core/`; `src/sw.ts` imports nothing; the Landing_Page ships no client script besides the Install_Control and the Service_Worker registration.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4", "2.1", "2.3"] },
    { "id": 1, "tasks": ["1.5", "2.2", "2.4", "3.1", "3.2"] },
    { "id": 2, "tasks": ["3.3"] },
    { "id": 3, "tasks": ["3.4"] },
    { "id": 4, "tasks": ["3.5"] },
    { "id": 5, "tasks": ["3.6", "3.7"] },
    { "id": 6, "tasks": ["3.8", "3.9"] },
    { "id": 7, "tasks": ["4"] },
    { "id": 8, "tasks": ["5.1", "5.2"] },
    { "id": 9, "tasks": ["5.3"] },
    { "id": 10, "tasks": ["5.4"] },
    { "id": 11, "tasks": ["5.5"] },
    { "id": 12, "tasks": ["5.6", "6.1", "6.2", "7.1"] },
    { "id": 13, "tasks": ["6.3", "6.4", "7.2"] },
    { "id": 14, "tasks": ["6.5", "7.3"] },
    { "id": 15, "tasks": ["7.4"] },
    { "id": 16, "tasks": ["8"] },
    { "id": 17, "tasks": ["9.1", "9.4", "10.1"] },
    { "id": 18, "tasks": ["9.2", "9.3", "10.2", "10.5"] },
    { "id": 19, "tasks": ["9.5", "9.6", "10.3"] },
    { "id": 20, "tasks": ["9.7", "10.4"] },
    { "id": 21, "tasks": ["11"] },
    { "id": 22, "tasks": ["12.1", "12.2"] },
    { "id": 23, "tasks": ["12.3", "12.4"] },
    { "id": 24, "tasks": ["12.5", "13.1"] },
    { "id": 25, "tasks": ["13.2", "14.1"] },
    { "id": 26, "tasks": ["14.2"] },
    { "id": 27, "tasks": ["15"] },
    { "id": 28, "tasks": ["16.1"] },
    { "id": 29, "tasks": ["16.2"] },
    { "id": 30, "tasks": ["17.1"] },
    { "id": 31, "tasks": ["17.2"] }
  ]
}
```

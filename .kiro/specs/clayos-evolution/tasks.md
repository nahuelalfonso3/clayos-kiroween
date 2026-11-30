# Implementation Plan: ClayOS evolution

## Overview

This plan makes ClayOS apps evolve, in the order that keeps the suite green and gets the second wow moment working early. It starts with the mutation-critic review, because the operators, the Viable_Candidate rules, the Fitness_Formula, the Fitness_Config values and the Time_Recovered formula may not be built before the review accepts them. Then comes the pure Evolution_Engine in `src/core/evolution/`, module by module (operators, tasks, fitness, selection, trials, extinction, lineage, time recovered), composed into the `evolve` reducer and its loop. The server side follows: the mutation schemas, the per-kind guards, the Mutation_Pipeline and `POST /api/mutate`. Then the Mutation_Client, the Fitness_Recorder and the Desktop wiring that runs "Mutate now", Mitosis and the Live_Trial, then the Evolution_Lab and the Time_Recovered_Counter. The `record-cache` extension and the demo-keeper update close the code work. The last task records the real Mutation_Cache, once, with the key and the network.

All code is TypeScript with `strict: true`. New code lives in `src/core/evolution/`, `src/core/genome/`, `src/pages/api/_mutate/`, `src/pages/api/`, `src/ai/`, `src/shell/`, `src/i18n/` and `scripts/`. The seven property tests use fast-check with at least 100 runs each, live in `*.prop.test.ts` files next to the code, and carry the tag `// Feature: clayos-evolution, Property {n}: {property text}`. Engine tests run in the default `node` environment, which also shows the engine needs no browser globals (Requirement 2.6). Component tests run in jsdom, opted in per file with `// @vitest-environment jsdom`. Every test uses the Spec 3 `FakeAiProvider`, the `FakeMutationSource` or `FIXTURE_MUTATION_CACHE`; no test calls the Anthropic API, reads `.env`, or reads a file under `src/demo/cache/`.

A few small additions to the design's interfaces are made here because the requirements or the existing code need them:

- **The core owns its `Translate` type.** `EngineContext.t` is typed by a `Translate` declared in `src/core/evolution/types.ts` (`(key: string, values?: Record<string, string | number>) => string`), structurally compatible with `createTranslator`'s result, so the core never imports `src/i18n/` or `src/shell/`.
- **i18n keys follow `KEY_PATTERN`** in `src/i18n/en.test.ts`, which allows no underscore. Error strings use hyphenated keys (`evolution.error.daily-cap-reached.title`) while the Typed_Error `code` values keep their underscores, as in Spec 3.
- **Shared HTTP helpers.** `readCapped`, `respond` and `typedError` move from `handle-birth.ts` to `src/pages/api/_ai/http.ts`, with the body cap as a parameter. `handle-birth.ts` imports them, and its tests pass unchanged.
- **Test files under `src/pages/`** live inside the `_mutate/` folder, so Astro never routes them.
- **Review gate.** Tasks 2.2, 3.1, 4.2 and 5.4 implement reviewed items. Each one starts only when `critic-review.md` shows ACCEPT for every item it implements.

## Tasks

- [x] 1. Run the mutation-critic review and record it in `critic-review.md`
  - Invoke the `mutation-critic` agent (`.kiro/agents/mutation-critic.md`) on the design's "Mutation operators" table, "Viable_Candidate rules", "Fitness formula and config" and "Time recovered" sections, checked against `.kiro/steering/genome-format.md`
  - The items to review, one row each: the seven Mutation_Operators (`addBlock`, `removeBlock`, `moveBlock`, `changeProp`, `swapType`, `mergeBlocks`, `splitBlock`), the Viable_Candidate rules, the Fitness_Formula, each Fitness_Config value (`stepWeight`, `abandonPenalty`, `regretPenalty`, `taskIdleLimitMs`, `reopenIntervalMs`, each `mutationThreshold`, each `trialWindow`, each `extinctionWindowDays`) and the Time_Recovered formula
  - Ask the critic to address the five review-gate points of the design explicitly: Time_Recovered counting Selections the Incumbent wins; no-op proposals discarded as `no-change`; `moveBlock` of a locked block not Touching it while the other block operators do; `removeBlock` and `mergeBlocks` defended by the regret signals at the revised `regretPenalty = 60`, the `lost-binding` rule and the union-of-bindings rule for merged blocks; the full-threshold wait after a Selection that keeps the Incumbent
  - Write `.kiro/specs/clayos-evolution/critic-review.md` as a table with one row per item: the item, the verdict (ACCEPT, REJECT or REVISE) and one line of reasoning, plus a short section with the critic's answers on the five points
  - If any item gets REJECT or REVISE, stop and report it to the user. The design is revised only with the user's approval, then the critic re-reviews that item and its row is updated. Tasks 2.2, 3.1, 4.2 and 5.4 wait until every item they implement shows ACCEPT
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 2. Lay the core foundations
  - [x] 2.1 Move `isBindableGenome` to the core and grow the Internal_Collections
    - `src/core/genome/bindable.ts`: move `isBindableGenome` and `INTERNAL_COLLECTIONS` here unchanged except that the list becomes `["apps", "unborn", "specimens", "tasks", "selections"]`; export both from `src/core/genome/index.ts`
    - `isBindableGenome` gains an optional last parameter `preservedCustomIds: ReadonlySet<string>` (default empty) so a mutated genome may keep the Incumbent's own `custom` blocks; their bindings are still checked, and every existing call behaves as before
    - `src/pages/api/_birth/bindable.ts` becomes a one-line re-export, so no Spec 3 import changes
    - `src/ai/birth-client.ts`: replace its own internal-collection list with the core import, so the Birth_Client never sends the three new Collections
    - The existing Spec 3 tests stay green unchanged
    - _Requirements: 3.2_

  - [x] 2.2 Implement `src/core/evolution/fitness-config.ts`
    - Depends on task 1: start only when `critic-review.md` shows ACCEPT for every Fitness_Config value
    - `FITNESS_CONFIG` exactly as in the design (as revised by the review, with `regretPenalty: 60` and the real-use `minTasksOnDayLimit: 5`), `as const`, and `type FitnessConfig`. It is the only file in the repo holding the fitness constants, the Trial_Windows, the mutation thresholds, the Extinction_Windows, the Task_Idle_Limit and the Reopen interval
    - _Requirements: 1.3, 5.3, 5.4_

  - [x] 2.3 Implement the engine types, the text rules, the proposal schema, the content key and the paths
    - `src/core/evolution/types.ts`: `Specimen`, `SpecimenStatus`, `TrialMode`, `Trial`, `CauseOfDeath`, `TaskRecord`, `OpenTask`, `Selection`, `EvolutionState`, `EvolutionInput`, `EvolutionEffect`, `UndoToken`, `MutationSource`, `MutationOrigin`, `NoProposalWhy`, `EngineContext` and `Translate`, as typed in the design
    - `src/core/evolution/text-rules.ts`: `oneSentence(max)` and `shortName(max)` Zod refinements (trimmed, non-empty, at most `max` characters, no line break)
    - `src/core/evolution/proposal.ts`: the `MutationOperator` union and the canonical `MutationProposalSchema`, discriminated on `op`, with blocks parsed by `BlockSchema`, `hypothesis` as `oneSentence(200)` and `nickname` as `shortName(24)`. It accepts any block and any integer position, so every bad proposal is expressible. Depends on task 1: the operator shapes are the reviewed ones
    - `src/core/evolution/content-key.ts`: `genomeContentKey(genome)`, FNV-1a 64-bit over a canonical JSON of `{ blocks, end }` with sorted object keys, written as `gck-<16 hex>`
    - `src/core/evolution/paths.ts`: `valueAt(genome, path)` (a block named by its `id` after `blocks`), `touches(a, b, path)` (values not deep-equal), `lockedOrderChanged(a, b)` (the blocks named by `a`'s locked paths keep their relative order in `b`) and `lockablePaths(genome)` (`blocks.<id>` and `blocks.<id>.props.<key>`)
    - Each file imports only `zod` and `src/core/`, so the Spec 1 core boundary and determinism scans cover them with no scan change
    - _Requirements: 1.3, 2.1, 2.2, 6.1, 8.8, 9.1, 15.8, 17.8_

  - [x] 2.4 Write example tests for the foundations
    - `src/core/genome/bindable.test.ts`: `INTERNAL_COLLECTIONS` holds the five names, and a genome reading `specimens`, `tasks` or `selections` is not bindable
    - `src/core/evolution/content-key.test.ts`: two genomes with the same `blocks` and `end` and different `id`, `born`, `request` and key order share a key; a changed prop changes it; the key matches `^gck-[0-9a-f]{16}$`
    - `src/core/evolution/paths.test.ts`: `valueAt` resolves `blocks.log.props.fields` by block id and returns `undefined` for a missing segment; `touches` is true for a changed nested value and for a value present on one side only; `lockablePaths` lists every block and every props key of `spending-v1`
    - _Requirements: 3.2, 9.1, 17.8_

- [x] 3. Apply mutations
  - [x] 3.1 Implement `src/core/evolution/mutation-apply.ts` and the proposal generators
    - Depends on task 1: start only when `critic-review.md` shows ACCEPT for all seven Mutation_Operators and the Viable_Candidate rules
    - `applyMutation(incumbent, proposal, { schema, version, now })` applies the seven operators as in the design's table, then checks the Viable_Candidate rules in order (shape, stamping, valid, bindable with no New_Collection, bindings, locks, change); the first failure is the `DiscardReason`. It never throws. Shape rejects a newly added `custom` block but keeps the Incumbent's own `custom` blocks unchanged; bindings requires every `reads:<c>` and `writes:<c>` pair of the Incumbent to survive (so `removeBlock` of the only writer and a `mergeBlocks` that loses a binding are `lost-binding`); locks checks both `touches` per path and `lockedOrderChanged`
    - Mutation_Stamping: `format` 1, `id` `<species>-v<version>`, `gen` + 1, `parents` `[incumbent.id]`, `born` `now.toISOString()`, `hypothesis` from the proposal; `species`, `purpose`, `request`, `environments`, `end` and `locked` copied from the Incumbent
    - `src/core/evolution/testing/arbitraries.ts`: `arbProposal(genome)` (half the time real block ids and in-range positions, otherwise arbitrary, including `custom` blocks, duplicate ids and out-of-range counts) and `arbLockedGenome` (a `locked` list from `lockablePaths`, absent paths and arbitrary strings), built on the Spec 1 `arbAppGenome`, `arbKitBlock`, `arbBlock`, `arbProps` and `arbCollectionSchema`
    - _Requirements: 1.3, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.11, 6.12_

  - [x] 3.2 Write property test for valid-or-discarded mutation results
    - **Property 1: Every mutation result is a valid genome or is discarded**
    - `src/core/evolution/mutation-apply.prop.test.ts`: any genome, a Store_Schema holding the genome's own bindings plus random extras, any version and `arbProposal`. The result is `discarded` with a reason, or a Candidate that passes `parseAppGenome`, is a Bindable_Genome with no New_Collection, has distinct block ids, carries the Mutation_Stamping and keeps the Incumbent's `species`, `purpose`, `request`, `environments`, `end` and `locked`
    - **Validates: Requirements 6.9**

  - [x] 3.3 Write property test for locked paths
    - **Property 2: No accepted mutation changes a locked path**
    - `src/core/evolution/locked.prop.test.ts`: `arbLockedGenome`, any Store_Schema and `arbProposal`. For every accepted Candidate, `valueAt` is deep-equal in the Incumbent and the Candidate on every locked path, including absent on both sides, and the blocks named by the locked paths keep the same relative order (`lockedOrderChanged` is false)
    - **Validates: Requirements 6.10**

  - [x] 3.4 Write example tests for the operators
    - `src/core/evolution/mutation-apply.test.ts`: one example per operator on `spending-v1` checking the exact block list; `swapType` keeps `id`, `reads` and `writes`; `mergeBlocks` lands at the lower index; one example per `DiscardReason`, including a `moveBlock` to the same index and a `changeProp` to an equal value as `no-change`, a newly added `custom` block as `custom-type` while an Incumbent `custom` block is preserved, a `moveBlock` that reorders two locked blocks as `touches-lock` while moving an unlocked block around them is accepted, and a `removeBlock` of the only writer and a `mergeBlocks` of blocks reading different collections as `lost-binding`, a `removeBlock` of a locked sole writer reported as `lost-binding` and not `touches-lock`; the stamped fields for version 3
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.11, 6.12_

- [x] 4. Measure tasks and decide selections
  - [x] 4.1 Implement `src/core/evolution/tasks.ts`
    - Kit inputs open, extend and end Tasks as in the design: `taskStarted` opens one per genome, tagged with the running Trial id; `step`, `undo` and `search` update the open Task and its `lastEventAt`; `taskFinished` and `abandoned` end it with `durationMs = at − startedAt`; with no open Task the other five events are ignored
    - On every input, open Tasks idle for at least `taskIdleLimitMs` end as abandoned at `lastEventAt`
    - A `window opened` within `reopenIntervalMs` after the species' last `window closed` marks the last ended Task of the closed genome as Reopened
    - Task_Records exist only for Tasks ended inside ClayOS
    - _Requirements: 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.12, 18.6_

  - [x] 4.2 Implement `src/core/evolution/fitness.ts`
    - Depends on task 1: start only when `critic-review.md` shows ACCEPT for the Fitness_Formula
    - `summarize(records)` returns the `FitnessSummary` (count, median seconds, median steps, and the abandon, undo, reopen and search rates, each in `[0, 1]`); the median of an even count is the mean of the two middle values; an empty set gives all zeros
    - `fitnessScore(summary, config, mode = "focused")` returns the Fitness_Formula of `genome-format.md`, reading the weights only from `config`, and `null` when `taskCount` is 0; with `mode` `free` it leaves out the median duration term. `FitnessMode` (`focused` | `free`) is exported; nothing in this spec reads a user setting, `EngineContext.fitnessMode` defaults to `focused`
    - _Requirements: 1.3, 5.1, 5.2, 5.3, 5.5, 5.6, 5.7_

  - [x] 4.3 Implement `src/core/evolution/selection.ts`
    - `decide(incumbent, candidate, config, mode = "focused")` returns `candidate` only when both scores exist (computed with `mode`) and the Candidate's is strictly lower; a real-use Trial ended by its 7-day limit with fewer than `minTasksOnDayLimit` Tasks for either version keeps the Incumbent with the `too-few` reason
    - `select(trial, records, ctx)` summarizes each version over the Trial's tagged Task_Records, sets the survivor `alive` and the loser `fossil` with a Cause_Of_Death, and returns the Selection record with both ids, both summaries, the mode, the instant, the structured reason and the Survival_Sentence
    - `survivalSentence`: the metric with the largest relative difference in the survivor's favor among steps, time (skipped in `free` mode), abandoned Tasks and Regret_Signals (ties in that order), else `kept`, `untested` or `too-few`, worded through `ctx.t`. The Selection record also stores `fitnessMode`
    - `undoSelection` swaps the two statuses and causes back and removes the Selection record, only for the species' latest Selection with no running Trial (otherwise a no-op); `untested` is checked before `too-few`, so a version with 0 Tasks is `untested`
    - Add `arbTaskRecordPair` to `src/core/evolution/testing/arbitraries.ts`
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.7, 11.9_

  - [x] 4.4 Write property test for the lower score surviving
    - **Property 3: Selection keeps the lower score, and ties keep the Incumbent**
    - `src/core/evolution/selection.prop.test.ts`: `arbTaskRecordPair`, either set possibly empty, including equal-score pairs. The Candidate survives exactly when both sets are non-empty and its score is strictly lower
    - **Validates: Requirements 11.5**

  - [x] 4.5 Write property test for regret beating speed
    - **Property 4: A faster version with more regret can lose**
    - `src/core/evolution/selection.prop.test.ts` (a second `it` beside Property 3): non-empty pairs built so the Candidate is faster and `regretPenalty × (Candidate regret rate − Incumbent regret rate)` exceeds its advantage in the duration, steps and abandon terms. The Incumbent survives and the Candidate is a Fossil
    - **Validates: Requirements 11.6**

  - [x] 4.6 Write example tests for tasks, fitness and selection
    - `src/core/evolution/tasks.test.ts`: one scripted sequence through open, step, undo, search and finish; idle abandon at 9:59 versus 10:00; Reopen at 1:59 versus 2:01; events ignored with no open Task; Trial tagging
    - `src/core/evolution/fitness.test.ts`: the mockup numbers give scores 22 and 9; `free` mode drops the duration term; one regretful Task in five adds 12; a hand-computed summary over four records; an empty set has no score; `[1, 2, 3, 10]` has median 2.5; an injected config changes the score
    - `src/core/evolution/selection.test.ts`: the Survival_Sentence metric choice and wording, including `kept`, `untested` and `too-few`; `free` mode ignoring duration; the Selection record's fields; `undoSelection` swaps back and removes the record, and is a no-op for an older Selection or while a Trial runs; a version with 0 Tasks at a real-use day limit is `untested`, not `too-few`
    - _Requirements: 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.12, 5.1, 5.2, 5.3, 5.5, 5.6, 11.4, 11.7, 11.9_

- [x] 5. Run trials, extinctions, revivals and the time estimate
  - [x] 5.1 Implement `src/core/evolution/trials.ts`
    - Background asks after `askAfter` ended Tasks since `askFrom`, with the mode `compressed` under `runMode: "compressed"`, else `pilot` under Pilot_Mode, else `real-use`; a `null` answer adds one more threshold to `askAfter` and emits nothing; `askAfter` returns to the mode's threshold after every Trial
    - A live `requestMutation` asks at once; one `pendingAsk` per species
    - An accepted answer adds the Candidate as `on trial` and starts the Trial; a discarded or stale answer (Trial running or no Incumbent) emits `mutationDiscarded` or is dropped
    - `turnOf(state, species)`: fewer Trial Tasks first, the Candidate on a tie
    - The Trial_Window check per mode (`tasksEach` each, or `maxDays` since `startedAt`; in `real-use`, 20 Tasks per version or 7 days, and a day-limited Selection needs at least `minTasksOnDayLimit` = 5 Tasks per version or the Incumbent stays) that triggers the Selection; `stopTrial` makes the Candidate a `fossil` with the `stopped` cause and no Selection
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 13.7, 17.14_

  - [x] 5.2 Implement `src/core/evolution/extinction.ts`
    - On `tick`, a species with no ended Task in its Extinction_Window (counted from the later of its last Task's end and its Incumbent's `enteredAt`) makes every Living_Specimen `extinct` with the days in the Cause_Of_Death and ends any Trial
    - `revive` with and without a Living_Specimen, `revert` (revives the Incumbent's parent), and `restore(token)`; every status change returns an `UndoToken`; ids, Specimen_Numbers and lineage nodes stay. No step adds or removes a Specimen
    - `removeNewborn` serves only the birth Undo: it removes the newborn's Specimen, its descendants and their Task_Records, Trials and Selections. No other input deletes a Specimen, so Fossils are never deleted otherwise
    - _Requirements: 3.7, 14.1, 14.6, 15.1, 15.3, 15.4, 17.10_

  - [x] 5.3 Implement `src/core/evolution/lineage.ts` and `latin-name.ts`
    - `lineageGraph(specimens)` with 0, 1 or 2 parents per node, `parentsOf` and `isAcyclic`
    - The Version_Number (one more than the species' highest `version`) and the never-decreasing Specimen_Number counter
    - `latinName(species, version)`: the fixed genus table for known stems, else FNV-1a of the species into a 32-name genus list, and the epithet from `EPITHETS[(version − 1) mod length]`; pure, so `spending` v2 is always "Pecunia celeris"
    - _Requirements: 15.7, 15.8, 17.15_

  - [x] 5.4 Implement `src/core/evolution/time-recovered.ts`
    - Depends on task 1: start only when `critic-review.md` shows ACCEPT for the Time_Recovered formula
    - `timeRecovered(state, { since? })` sums, over only the Selections the Candidate wins (and that were not decided in `free` mode), `max(0, Incumbent median seconds − Candidate median seconds) × 1000 ×` the count of finished Task_Records of the survivor that started at or after the Selection (and at or after `since`) and before the end of the survivor's credit interval, so each survivor Task counts once. The interval ends only at the next Selection of the same species whose survivor differs, or at a revert or extinction of the survivor (its `diedAt`); a Selection that keeps the same survivor, a `too-few`/`untested` result or a free-mode Selection does not cut it. Tasks inside Trial windows are deliberately not counted
    - _Requirements: 1.3, 18.5, 18.6_

  - [x] 5.5 Write example tests for trials, extinction, lineage, names and time recovered
    - `src/core/evolution/trials.test.ts`: thresholds 20, 5 and 5 by mode and Pilot_Mode; the `null` back-off and `askAfter` returning to the threshold after a Trial; Turn order; the day-limited windows, including a real-use day limit with fewer than 5 Tasks on one side keeping the Incumbent; `stopTrial` makes the Candidate a `stopped` Fossil
    - `src/core/evolution/extinction.test.ts`: the 14-day boundary and the window counted from `enteredAt`; revive with and without an Incumbent; revert; birth Undo with a descendant
    - `src/core/evolution/lineage.test.ts` and `latin-name.test.ts`: a two-parent node; distinct ids after a lost Trial and a revert; "Pecunia celeris" for `spending` v2 on repeated calls
    - `src/core/evolution/time-recovered.test.ts`: a hand-computed total, a Weekly_Time_Recovered with `since`, a Selection the Incumbent wins adding nothing, a survivor kept by a later Incumbent-win, `too-few` or free-mode Selection still crediting its later Tasks, an interval cut by a Selection with a different survivor and by a revert or extinction, Trial-window Tasks not counted, and one survivor winning two Selections in a row counting each Task once
    - _Requirements: 3.7, 10.3, 10.4, 10.5, 10.7, 10.8, 10.9, 14.1, 15.1, 15.3, 15.7, 15.8, 17.10, 17.14, 17.15, 18.4_

- [x] 6. Compose the engine, the loop and the records
  - [x] 6.1 Implement `src/core/evolution/engine.ts`
    - `evolve(state, input, ctx)` routes every `EvolutionInput` of the design to the modules of tasks 3 to 5 and returns `{ state, effects }`. It never mutates its arguments, never awaits, reads time only from the input instants and `ctx.clock`, and randomness only from `ctx.random`
    - On every input it ends idle Tasks and checks the Trial_Windows; on `tick` it checks Extinction; `lockGene` and `unlockGene` rewrite the Incumbent's `locked` list in place; `setPilotMode` sets the flag; `addNewborn` adds an `alive` Specimen with the next Specimen_Number
    - It emits `askMutation`, `trialStarted`, `mutationDiscarded`, `turnChanged`, `selected`, `extinct`, `revived` and `trialStopped` as the design lists them
    - _Requirements: 2.1, 2.2, 2.4, 3.5, 3.6, 10.1, 10.6, 10.7, 14.2, 17.8_

  - [x] 6.2 Implement `src/core/evolution/loop.ts` and the fake source
    - `createEvolutionLoop(ctx, source)`: a serial input queue; each `askMutation` effect calls `source.propose(...)` and queues `mutationAnswered` when it resolves, without blocking kit inputs; `runScript(inputs)` awaits each proposal before the next input
    - `src/core/evolution/testing/fake-mutation-source.ts`: `FakeMutationSource` answers from a script or from `arbProposal`, and records every call
    - Add `arbEngineScript` to `src/core/evolution/testing/arbitraries.ts`: input sequences on a `scriptedClock` covering births, birth Undos, Task events, mutations, Selections, Selection Undos, stops, ticks, Revivals, Reverts and restores
    - _Requirements: 2.3, 2.5, 2.6_

  - [x] 6.3 Implement `src/core/evolution/records.ts`
    - Strict Zod record schemas: `specimens` as a discriminated union on `kind` (`specimen` and the one `meta` record with id `evolution-meta` holding `pilotMode` and `nextSpecimenNumber`), `tasks` and `selections`
    - `toRecords(state)`, `fromRecords(collections)` (skips any record that fails its schema) and `diffRecords(prev, next)` returning puts and removes per Collection. Open Tasks, `lastClosed` and `pendingAsk` stay in memory only
    - _Requirements: 2.4, 3.3, 3.4_

  - [x] 6.4 Write property test for the lineage
    - **Property 5: The lineage is acyclic and every parent exists**
    - `src/core/evolution/lineage.prop.test.ts`: `arbEngineScript` run through `runScript` with a `FakeMutationSource`. After every step the Lineage_Graph is acyclic and every `parents` id names a Specimen in the Population
    - **Validates: Requirements 15.6**

  - [x] 6.5 Write property test for extinction never deleting
    - **Property 6: Extinction never deletes**
    - `src/core/evolution/extinction.prop.test.ts`: a state with several species and scripts of long ticks, Revivals, Reverts and restores. Living_Specimens plus Fossils stay constant, and every Specimen present before a step is present after it with the same genome
    - **Validates: Requirements 14.7**

  - [x] 6.6 Write property test for time recovered
    - **Property 7: Time recovered is never negative and never grows without a Selection**
    - `src/core/evolution/time-recovered.prop.test.ts`: `arbEngineScript` with Tasks around Selections and Undos. `timeRecovered` is at least 0 after every step and changes only on a Selection, a Selection Undo, or the end of a finished Task of a survivor that started after its Selection
    - **Validates: Requirements 18.5**

  - [x] 6.7 Write example tests for the engine, the loop and the records
    - `src/core/evolution/engine.test.ts`: `evolve` leaves its input state unchanged; a live `requestMutation` emits `askMutation` at once; a lock rewrites the Incumbent's `locked` list
    - `src/core/evolution/loop.test.ts`: `runScript` twice on one script and seed gives equal states; proposals arrive only through the injected source; kit inputs are not blocked by a pending proposal
    - `src/core/evolution/records.test.ts`: `toRecords` then `fromRecords` returns the state for a fixture holding every record kind; a corrupt record is skipped; `diffRecords` lists only changed records
    - _Requirements: 2.3, 2.4, 2.5, 3.3, 3.4, 10.6_

- [x] 7. Checkpoint - pure engine
  - `npm test` and `npm run validate` both exit 0; the core boundary and determinism scans pass over `src/core/evolution/` with no scan change.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Define the mutation schemas and the per-kind guards
  - [x] 8.1 Implement the `_mutate` schemas, the cache lookup and the registry entry
    - `src/pages/api/_birth/birth-request.ts`: export `ProfileId` and `CollectionDescriptor` (today module-private) with no behavior change
    - `src/pages/api/_mutate/model-proposal-schema.ts`: the wire `ModelProposalSchema` (`propsJson`, `valueJson`), `MODEL_PROPOSAL_JSON_SCHEMA = z.toJSONSchema(ModelProposalSchema)` as a module constant, and `toProposal(wire)` (parses the JSON strings, enforces the two-element arrays, then `MutationProposalSchema`)
    - `src/pages/api/_mutate/mutation-request.ts`: strict `MutationRequestSchema` and `MAX_MUTATION_BODY_BYTES = 32768`; `FitnessSummarySchema` numbers finite and non-negative, rates at most 1, `taskCount` an integer; `nextVersion` from 2 to 999; `collections` under the Spec 3 Size_Cap
    - `src/pages/api/_mutate/mutation-answer.ts`: `MutatedAnswerSchema`, `NoMutationAnswerSchema` and `MutationAnswerSchema`
    - `src/pages/api/_mutate/mutation-cache.ts`: `MutationCacheEntrySchema`, the `MutationCache` type and `lookupMutationCache(cache, incumbent, ctx)`, which returns a hit only when the Genome_Content_Key matches and `applyMutation` accepts the proposal on the Incumbent
    - `src/pages/api/_mutate/testing/fixture-mutation-cache.ts`: `FIXTURE_MUTATION_CACHE`, one schema-valid `changeProp` entry per distinct Genome_Content_Key of the Demo_Genomes and of the Spec 3 `FIXTURE_CACHE` birth genomes
    - `scripts/validation-registry.ts`: append `src/demo/cache/mutate/**` → `mutation-cache-entry` after the existing entries and widen `BuiltInSchemaName`
    - These modules import only `zod` and `src/core/`, so the registry and the Mutation_Client can import them without the SDK
    - _Requirements: 7.3, 7.5, 8.1, 8.8, 8.10, 9.1, 9.9, 9.10, 9.11_

  - [x] 8.2 Count births and mutations apart and share the HTTP helpers
    - `src/pages/api/_guard/usage-store.ts`: `recordModelBound(profileId, ip, now, kind = "birth")` and `countProfileToday(profileId, now, kind?)` keep a per-kind count beside the total; `kind` omitted returns the total, so the Demo_Daily_Ceiling and the Health_Endpoint read one shared number
    - `src/pages/api/_guard/spend-guard.ts`: `checkModelBound({ kind, ... })` compares an own profile's count of its kind with `BIRTH_DAILY_CAP` or `MUTATION_DAILY_CAP`; `checkBirth(args)` becomes `checkModelBound({ ...args, kind: "birth" })`
    - `src/pages/api/_ai/http.ts`: `readCapped(request, maxBytes)`, `respond` and `typedError`, moved from `handle-birth.ts`, which now imports them
    - The existing Spec 3 guard, birth and health tests pass unchanged
    - _Requirements: 7.8, 7.10, 7.12, 7.15_

  - [x] 8.3 Write example tests for the schemas, the registry entry and the guards
    - `src/pages/api/_mutate/schemas.test.ts`: `MutationRequestSchema` rejects an unknown nested field, `nextVersion` 1 and 1000, a rate of 1.1 and a negative or infinite number; `toProposal` rejects a `mergeBlocks` with three ids and bad `propsJson`; `lookupMutationCache` misses on another key and on a proposal that touches a lock
    - `scripts/validation-registry.test.ts`: `src/demo/cache/mutate/x.json` routes to `mutation-cache-entry` and the existing paths keep their schemas; `scripts/validate.test.ts`: a temp-dir entry without `recordedWith` fails and names the file
    - `src/pages/api/_guard/guards.test.ts`: an own profile's births and mutations are capped apart at 10 and 20; the total stays shared for the demo ceiling
    - _Requirements: 7.3, 7.10, 7.12, 9.10_

- [x] 9. Build the mutation pipeline and the endpoint
  - [x] 9.1 Implement `src/pages/api/_mutate/prompt.ts`
    - `MUTATION_FIXED_PROMPT`, one module constant: the instructions, the seven operators with their arguments and discard rules, the kit pieces with their props (the list exported once and shared with the birth prompt in `_birth/prompt.ts`, whose output stays byte-identical), and the Fitness_Formula in words
    - `buildMutationContext({ genome, fitness, collections })` serializes only those three, with the Internal_Collections removed: no record, no Profile id, no IP address
    - _Requirements: 8.2, 8.3_

  - [x] 9.2 Implement `src/pages/api/_mutate/mutation-pipeline.ts`
    - `runMutation(input, deps)` with `deps` `{ ai, clock, random, cache, fixedPrompt, primaryModel?, timeoutMs = 45000 }`: one generation call with `MODEL_PROPOSAL_JSON_SCHEMA`; `JSON.parse` → `ModelProposalSchema` → `toProposal` → `applyMutation`; any failure leads to one repair call with the reason and the previous output; then an accepted Mutation_Cache hit (origin `cache`); then a No_Mutation_Answer
    - At most two AiProvider calls, each raced against the remaining 45-second budget; every answer passes `MutationAnswerSchema` before it is returned; time only from `clock`, randomness only from `random`
    - Return the Provider_Failure reasons it saw beside the answer, so the endpoint can enter Cache_Only_Mode on `auth` or `spend_limit`
    - _Requirements: 8.1, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.12_

  - [x] 9.3 Implement `handleMutate` and the `/api/mutate` route, updating the build test in the same step
    - `src/pages/api/_mutate/handle-mutate.ts`: `handleMutate(request, deps)` in the design's order: method (405); body over 32 768 bytes (413, before parsing); strict parse (400); for the demo profile, `lookupMutationCache` first, answering origin `cache` with no AiProvider call, no Rate_Limiter check and no counter change; `checkModelBound({ kind: "mutation" })`, where an own profile's `cache_only` or `daily_cap_reached` denial tries the Mutation_Cache before the error; then `recordModelBound(..., "mutation")` and `runMutation`. An `auth`/`spend_limit` failure enters Cache_Only_Mode until the end of the UTC day. Bodies go through `redact`; log lines through `logLine` with `endpoint: "mutate"`, outcome, origin and duration only
    - `src/pages/api/_mutate/cache-files.ts`: the real Mutation_Cache from `import.meta.glob("/src/demo/cache/mutate/*.json", { eager: true })`, each parsed with `MutationCacheEntrySchema`, empty while the folder is empty
    - `src/pages/api/mutate.ts`: `prerender = false`, `POST` wiring `readServerEnv`, the instance `InMemoryUsageStore` from `_guard/instance.ts`, the Anthropic_Adapter, `cache-files.ts`, `systemClock`, a seeded `Random` and `clientAddress`, and `ALL` answering 405
    - `src/pages/os/_index.build.test.ts`: assert `/api/mutate` is a Vercel server function beside the three existing endpoints, so `npm test` stays green
    - _Requirements: 7.1, 7.2, 7.4, 7.5, 7.6, 7.7, 7.9, 7.11, 7.13, 7.14, 7.15, 7.16, 7.17, 8.11, 9.12, 9.13_

  - [x] 9.4 Write example tests for the pipeline
    - `src/pages/api/_mutate/mutation-pipeline.test.ts` with the `FakeAiProvider`: an accepted proposal answers with origin `model`, or `fallback-model` when the fake reports that model; invalid JSON, a schema failure and a discard each trigger one repair carrying the reason; a failed repair falls to an accepted fixture entry, else `none`; never more than two calls; a 201-character Hypothesis and a 25-character Nickname are invalid; a provider that never resolves is cut at 45 seconds with fake timers; the context holds only genome, fitness and collections; `MUTATION_FIXED_PROMPT` is identical across two context builds
    - _Requirements: 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_

  - [x] 9.5 Write example tests for the endpoint
    - `src/pages/api/_mutate/handle-mutate.test.ts`: 405 for GET; 413 at 32 769 bytes before parsing; 400 for an unknown field and a bad `profileId`; the demo cache answers under exhausted usage and Cache_Only_Mode with a fake that throws, and no count moves; the IP limit is shared after 10 births and 10 mutations, with `Retry-After`; an own profile's 21st mutation gets `daily_cap_reached`, and a cache hit still answers; the 151st demo request gets `cache_only`; Cache_Only_Mode with and without a hit; AI_Requests_Today counts the mutation; an `auth` failure enters Cache_Only_Mode; with a failure message embedding a test key, neither the body nor any captured log line holds the key or its variable name
    - _Requirements: 7.1, 7.2, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.11, 7.12, 7.13, 7.14, 7.15, 7.16, 8.11, 9.12, 9.13_

- [x] 10. Checkpoint - mutation endpoint
  - `npm test`, `npm run validate` and `npm run build` all succeed.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Build the Mutation_Client
  - [x] 11.1 Implement the bundled Mutation_Cache and `src/ai/mutation-client.ts`
    - `src/ai/bundled-cache.ts`: add `mutations: MutationCache` from `import.meta.glob` (eager) over `src/demo/cache/mutate/*.json`, parsed with `MutationCacheEntrySchema`, empty while absent
    - `createMutationClient({ fetch, clock, bundled })`: `requestMutation` posts `profileId`, the Incumbent, the Fitness_Summary, the collections without the Internal_Collections and `nextVersion` to `/api/mutate`; aborts after 50 seconds; validates with `MutationAnswerSchema` or `TypedErrorSchema`, else `{ kind: "failed" }`. On a failed call or a non-200 status, a bundled entry that `lookupMutationCache` accepts with the Desktop Clock answers with origin `cache`
    - `src/ai/` imports the pure `_mutate` schema modules and `src/core/`, never `_ai/`, `cache-files.ts` or the SDK
    - _Requirements: 3.2, 9.11, 9.14, 9.15_

  - [x] 11.2 Write example tests for the Mutation_Client
    - `src/ai/mutation-client.test.ts` with a mocked `fetch` and fixture bundled entries: the body excludes the five Internal_Collections; a 50-second abort with fake timers; an answer passing neither schema is a failed call; a 503 for a demo genome answers from the bundled entry stamped with the fixed Clock; a failed call on a non-demo genome stays failed
    - _Requirements: 3.2, 9.14, 9.15_

- [x] 12. Wire evolution and the live trial into the desktop
  - [x] 12.1 Add the evolution strings to `src/i18n/en.json`
    - Every key of the design's catalog table, matching `KEY_PATTERN`, in the voice of `.kiro/steering/voice.md`: `evolution.*` (first nickname, Mutate now and its unavailable reasons, waiting line, dividing, live banner and next turn, meter, early result label, survived per metric plus `kept`, `untested` and `too-few`, selection, extinct, causes, revived, no-mutation, lock), `evolution.error.<code>.title` and `.reason` for each Typed_Error code and for a failed call with hyphens for underscores (the `daily-cap-reached` and `cache-only` reasons say the demo apps and the suggested apps can still mutate), `lab.*` and `topbar.time-recovered`, `.short` and `.seconds`
    - Biology words for Selections, Extinctions, Fossils and mutations; humor only on Extinctions and Fossils. Do not create `es.json`
    - _Requirements: 10.10, 11.8, 12.1, 12.2, 12.3, 12.7, 12.8, 12.9, 13.1, 13.4, 13.9, 14.5, 15.5, 18.2, 18.4, 18.7, 19.1, 19.3, 19.4_

  - [x] 12.2 Implement the Fitness_Recorder and the Desktop Mutation_Source
    - `src/shell/evolution/mutation-source.ts`: `createDesktopMutationSource(client, { profileId, schema })` adapts the Mutation_Client to `MutationSource`, keeping the Typed_Error code or `none` as `why`
    - `src/shell/evolution/fitness-recorder.ts`: `createFitnessRecorder(deps)` holds the Evolution_State, maps each `SinkEvent` and App_Window_Event one to one to an `EvolutionInput`, runs it through `createEvolutionLoop`, applies `diffRecords` puts and removes to `specimens`, `tasks` and `selections` (a failed write keeps the state and retries on the next diff), hands effects to `onEffects`, and notifies subscribers in the same pass
    - _Requirements: 2.3, 3.3, 4.1, 4.2, 12.3, 16.8_

  - [x] 12.3 Add the Mitosis and extinction motion
    - `src/shell/motion/motion.ts`: `animateMitosis(overlay, { durationMs })` tweens the two rounded rects of the SVG overlay apart with core GSAP `attr` tweening while the waist narrows, and `animateExtinction(window, dockTarget)` desaturates to the fossil color and sinks toward the Fossil_Record_Tile; both inside the shared `gsap.matchMedia`, which under Reduced_Motion runs a fade only; durations from the current genome's `motion.durationMs`
    - `src/shell/evolution/MitosisOverlay.tsx`: the absolutely positioned SVG over the App_Window outline, colored with the `accent` and `border` CSS variables
    - _Requirements: 12.5, 12.6, 13.5, 14.4, 19.5_

  - [x] 12.4 Implement the live-trial components
    - `src/shell/evolution/MutateNowButton.tsx`: a 44px control with an accessible name, a visible focus ring and an inline 1.8px stroke icon; unavailable with its reason during a Trial, a pending ask or the Forming_State; shows the waiting line while the ask is pending
    - `LiveTrialBanner.tsx` (banner line and the Hypothesis as plain text), `TrialMeter.tsx` (Task count of 3, median time, median steps and Regret_Signals, read from the recorder state) and `EarlyResultCard.tsx` (both versions' numbers with unit words and `Intl` formatting, the Survival_Sentence, the "Early result (3 tasks each)" label and an Undo)
    - Every color from a CSS variable, font sizes on the scale, spacing in multiples of 4px
    - _Requirements: 12.1, 12.2, 12.3, 12.7, 13.3, 13.4, 13.6, 13.9, 19.2, 19.5, 19.6, 19.7_

  - [x] 12.5 Implement `src/shell/evolution/evolution-effects.ts`
    - Maps engine effects to the Desktop: live `trialStarted` plays Mitosis, opens the Candidate, dispatches `sideBySide` and shows the banner; background `trialStarted` posts "vN is dividing into vM" with "One mutation: <Hypothesis>" and an Undo dispatching `stopTrial`; `turnChanged` focuses the Turn window; live `selected` shows the Early_Result_Card and closes the Fossil's window with `animateExtinction`, and its Undo dispatches `undoSelection` and reopens the other version; background `selected` posts the Selection Notification with Undo; `extinct` closes the species' windows with `animateExtinction` and posts the extinction Notification with Undo → `revive`; `revived` posts with Undo → `restore`; `mutationDiscarded` or a failed live ask posts the outcome's title and reason
    - _Requirements: 10.10, 11.8, 12.5, 12.7, 12.8, 12.9, 13.2, 13.4, 13.5, 13.6, 14.4, 14.5, 15.5_

  - [x] 12.6 Wire the recorder, the Dock and the windows into `Desktop.tsx`
    - On start: define `specimens`, `tasks` and `selections` beside `apps` and `unborn`; load them with `fromRecords`; dispatch `addNewborn` with `evolution.first-nickname` for every Installed_App with no Specimen; dispatch a first `tick`, then a 1-second scheduler dispatches `tick` when the minute changes
    - Pass the recorder's `sink` to the GenomeRenderer in place of the no-op sink; a `useEffect` over the window state sends `opened`/`closed` App_Window_Events for app windows
    - The birth handler's `addApp` also dispatches `addNewborn`, and the birth Undo's `removeApp` dispatches `removeNewborn`
    - Dock tiles: one per species with an Incumbent, in Installed_Apps order; a tile opens `turnOf(species)` during a background Trial, both versions side by side during a Live_Trial, the Incumbent otherwise; extinct species lose their tile and revived ones get it back
    - `WindowFrame`/`TitleBar`: the `MutateNowButton` dispatching `requestMutation { mode: "live" }`, the Survival_Reason from the latest Selection the genome survived, the `TrialMeter` and the next-turn line during a Live_Trial, and `inert` on the non-Turn window's content
    - Closing a Live_Trial window keeps the Trial running. The existing Spec 2 and Spec 3 Desktop tests stay green
    - _Requirements: 3.1, 3.4, 3.5, 3.6, 3.7, 3.8, 4.1, 4.2, 10.8, 11.10, 12.2, 12.3, 12.4, 13.1, 13.2, 13.3, 13.7, 13.8, 14.2, 14.3, 15.2_

  - [x] 12.7 Write example tests for evolution on the desktop
    - `src/shell/evolution/fitness-recorder.test.ts` (in-memory store, `FakeMutationSource`, scripted Clock): a SinkEvent sequence becomes a stored Task_Record; a failed `put` is retried on the next diff; subscribers see each change
    - `src/shell/desktop/Desktop.evolution.test.tsx` (jsdom, `FakeMutationSource`, motion calls stubbed): boot defines the three Collections, adds First draft Specimens and loads saved state; one Dock tile per species with an Incumbent; "Mutate now" through Mitosis, side-by-side windows, the banner, the inert non-Turn window, three Tasks each and the Early_Result_Card with its label and Undo; "Mutate now" unavailable during a Trial; a discarded proposal and a `cache_only` error each post their reason; an extinction removes the tile, posts its Notification, and its Undo revives the app
    - `src/shell/motion/motion.test.ts` (extended): Mitosis and extinction use the genome duration, and a fade only under reduced motion
    - `src/i18n/en.test.ts` (extended): every new key exists, and every Typed_Error code plus the No_Mutation_Answer has a title and a reason
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.8, 4.1, 12.1, 12.2, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 14.3, 14.4, 14.5, 19.3, 19.6_

- [x] 13. Checkpoint - live trial on the desktop
  - `npm test`, `npm run validate` and `npm run build` all succeed; at `/os` "Mutate now" on a demo app reaches `/api/mutate` and either starts a Live_Trial or posts the outcome's reason. The cache-only demo path is checked after task 17 records the real Mutation_Cache.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 14. Build the Evolution_Lab and the Time_Recovered_Counter
  - [x] 14.1 Implement the lab view model
    - `src/shell/evolution-lab/roman.ts`: `toRoman(n)`
    - `src/shell/evolution-lab/lab-model.ts`: `buildLabModel(state, { species, installedOrder, t, now })` returns the plate label, the counts line, the tree (nodes with "vN · <Nickname>" and "Gen N · <status>[ · day D/T] · <median steps> steps", column by `gen − min gen`, row by Specimen_Number, edges from each parent, two-parent nodes allowed), the Specimen_Card rows, the Dividing_Panel data, the Fossil_Record newest death first, and the families for the picker
    - _Requirements: 16.4, 16.5, 17.1, 17.2, 17.5, 17.6, 17.12, 18.1_

  - [x] 14.2 Implement the lab components
    - `EvolutionLab.tsx`, `FamilyTree.tsx`, `SpecimenCard.tsx`, `DividingPanel.tsx`, `FossilRecord.tsx` and `UnbornList.tsx` in `src/shell/evolution-lab/`, after `docs/design/evolution-lab.png` and the museum layer of `design-language.md`: the paper background with the 32px grid of two `linear-gradient`s over `--clay-color-border`; thin ink borders, 4px corners; dashed Fossil cards; mono capitals for labels; the italic display serif for "I think" and the Latin_Name; the Alive, On trial and Fossil legend
    - The family picker is a native labeled `<select>`. The Specimen_Card shows the Latin_Name, Born, Parent, Habitat (`any` as "Every environment"), You asked, "Why it survived", the genome as indented mono JSON in plain text, "Lock a gene" listing `lockablePaths`, "Revert to vN" and Revive. The Dividing_Panel folds on "Let it compete" (UI state only) and dispatches `stopTrial` on "Stop the mutation". The Unborn_Species_List reads `unborn` through the store and its Closest_Request button sends a `suggestion` Request_Event. The Fossil_Record shows its empty line when there is no Fossil
    - Below 640px of Work_Area width, one column in the order Family_Tree, Dividing_Panel, Specimen_Card, Fossil_Record, Unborn_Species_List. Every control has an accessible name, a focus ring and a 44px target; dates and numbers use `Intl`
    - _Requirements: 16.4, 16.5, 16.6, 16.7, 17.1, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.10, 17.11, 17.12, 17.13, 17.14, 18.1, 18.2, 18.3, 19.1, 19.2, 19.5, 19.6, 19.7_

  - [x] 14.3 Implement the Time_Recovered_Counter
    - `src/shell/topbar/time-recovered.ts`: `formatTimeRecovered(ms, narrow, t)` (whole minutes, whole seconds below 1 minute, the short form when narrow, `null` at 0)
    - `src/shell/topbar/TopBar.tsx`: an optional `timeRecovered` label, hidden when absent
    - _Requirements: 18.4, 18.7_

  - [x] 14.4 Wire the lab and the counter into `Desktop.tsx`
    - The `evolution-lab` and `fossil-record` Dock tiles both open the window id `evolution-lab`, which renders `EvolutionLab` instead of the placeholder body; the Fossil_Record_Tile passes `scrollTo: "fossils"`; the lab opens on the Family of the Focused_Window's app, or the first Installed_App
    - The lab subscribes to the recorder, so a Population change shows in the same render pass; Revive, Revert, Lock a gene and Stop dispatch to the recorder; a lock saves the Incumbent and posts `evolution.lock.*` with an Undo dispatching `unlockGene`
    - The Top_Bar gets `formatTimeRecovered(timeRecovered(state, { since: weekStart }), narrow, t)`, with the local Monday 00:00 computed in the shell with `Intl`
    - _Requirements: 16.1, 16.2, 16.3, 16.8, 17.9, 18.4, 18.6_

  - [x] 14.5 Write example tests for the Evolution_Lab
    - `src/shell/evolution-lab/lab-model.test.ts`: the plate label, Roman numeral and counts line for the mockup's Family; tree columns by `gen` and edges from parents, including a two-parent node; the Specimen_Card rows and "Why it survived"; the Fossil_Record order
    - `src/shell/evolution-lab/EvolutionLab.test.tsx` (jsdom): the genome JSON as plain text; Lock a gene lists the lockable paths and posts an Undo; Revive and Revert dispatch; the Dividing_Panel's progress line, fold and stop; the Fossil_Record empty line; the unborn button sends a `suggestion` Request_Event; one column below 640px; the family picker; the Fossil_Record_Tile opens the lab scrolled to the fossils
    - _Requirements: 16.1, 16.3, 16.4, 16.5, 16.7, 17.1, 17.2, 17.3, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11, 17.12, 17.13, 17.14, 18.1, 18.2, 18.3, 19.2, 19.6_

  - [x] 14.6 Write example tests for the Time_Recovered_Counter
    - `src/shell/topbar/time-recovered.test.ts`: `null` at 0; 59 seconds shows seconds and 60 seconds shows "~1 min"; the short form when narrow
    - `src/shell/topbar/TopBar.test.tsx` (extended): the label renders when given and is absent otherwise
    - _Requirements: 18.4, 18.7_

- [x] 15. Extend the cache recording and the demo guard
  - [x] 15.1 Extend `scripts/record-cache.ts` with `recordMutations`
    - After the existing birth loop, read every birth Cache_Entry with `fs` and `CacheEntrySchema` (never `cache-files.ts`); a missing Demo_Path_Request entry is named in the report and makes the exit status non-zero
    - Build the nine Demo_Path_Genomes (the three `DEMO_GENOMES` and each birth genome stamped with `stamp(genome, { request, now: clock.now() })`), group them by `genomeContentKey`, and record each key once
    - For each key, call `runMutation` in-process with the Anthropic_Adapter, `cache: []`, a zero-Task Fitness_Summary, `nextVersion: 2` and the Recording_Store_Schema (`DEMO_STORE_SCHEMA` plus the entry's `newCollection`), around the Mutation_Cache, the Rate_Limiter and every cap
    - A Mutated_Answer with origin `model` or `fallback-model` is written to `src/demo/cache/mutate/<genomeId>-<first 8 hex of the content key>.json` after a `MutationCacheEntrySchema` parse, with `recordedWith` the reported model and `recordedAt` the Clock instant; a No_Mutation_Answer leaves the existing file untouched and makes the exit status non-zero
    - Print one line per Demo_Path_Genome: id, "demo genome" or the request, operator, model, written or not written. `RecordCacheDeps` gains `mutateOutDir`; the key is never printed
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9_

  - [x] 15.2 Write example tests for the mutation recording
    - `scripts/record-cache.test.ts` (extended), with the `FakeAiProvider` and temp directories, never `.env`: nine Demo_Path_Genomes with two sharing a key produce one entry per key with `recordedWith` and `recordedAt`, each passing `MutationCacheEntrySchema`; a missing birth entry and a No_Mutation_Answer each exit non-zero and leave the existing files unchanged; the report lines; the empty-key early exit is unchanged
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_

  - [x] 15.3 Update the demo-keeper agent
    - `.kiro/agents/demo-keeper.md`: add a check after the birth-cache check: `src/demo/cache/mutate/` holds one Mutation_Cache_Entry for each distinct Genome_Content_Key of the nine Demo_Path_Genomes, each passes `npm run validate` and carries a non-empty `recordedWith` and an ISO 8601 UTC `recordedAt`; report FAIL naming each missing genome, with `npm run record-cache` as the fix. Note that `npm run validate` checks only files that exist
    - _Requirements: 9.1, 9.9_

- [x] 16. Final checkpoint - code complete
  - `npm test`, `npm run validate` and `npm run build` all succeed; the seven property tests run at least 100 cases each; `src/core/evolution/` passes the core boundary and determinism scans.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 17. Record the real Mutation_Cache
  - Needs the network and the key in `.env`; run once at the end. Never print, echo or log the key value, and never read `.env` into the conversation
  - Run `npm run record-cache` (it loads `.env` through `tsx --env-file-if-exists`). It records the six birth Cache_Entries first, then the mutations from those entries, as Requirement 9.3 asks. Confirm it wrote one Mutation_Cache_Entry per distinct Genome_Content_Key of the nine Demo_Path_Genomes (the three Demo_Genomes and the six birth genomes) in `src/demo/cache/mutate/`, each with `recordedWith` and `recordedAt`. If a genome ends without an entry, report it; do not hand-write or edit an entry
  - Run `npm run validate` and confirm the new files are listed as validated, then `npm test`
  - _Requirements: 9.1, 9.2, 9.3, 9.6, 9.9, 9.10, 9.15_

## Notes

- Every task is required, tests included, as the user asked: no task carries the optional `*` marker.
- Review gate: task 1 comes first. Tasks 2.2 (Fitness_Config), 3.1 (the seven operators and the Viable_Candidate rules), 4.2 (the Fitness_Formula) and 5.4 (the Time_Recovered formula) start only when `critic-review.md` shows ACCEPT for every item they implement. A REJECT or REVISE goes back to the design with the user before the item is built.
- Testing budget: exactly the seven design properties (tasks 3.2, 3.3, 4.4, 4.5, 6.4, 6.5, 6.6), a few example tests per module, endpoint, client and desktop surface, the registry and guard examples (8.3) and the script tests (15.2). No other property tests. The key-leak check for `/api/mutate` is an example in 9.5, not a new property.
- Tests use the `FakeAiProvider`, the `FakeMutationSource`, `FIXTURE_MUTATION_CACHE` and the Spec 3 `FIXTURE_CACHE`, and never the Anthropic API, `.env` or the files in `src/demo/cache/`. The `record-cache` script stays out of `npm test`; only its `main` is tested, with an empty env and fakes.
- Hooks: `tests-after-task` runs `npm test` after every task, which is why the build test update ships with the route (9.3) and the existing Desktop, birth and guard tests must stay green in 2.1, 8.2 and 12.6. `validate-genomes` runs `npm run validate` on saves under `src/demo/`, so the recorded files are checked as they are written. `no-custom-cursor` checks saved `src/` files.
- Boundaries: `src/core/evolution/` imports only `zod` and `src/core/`. Only `src/pages/api/` imports `@anthropic-ai/sdk` or reads the key. `src/ai/` and `src/shell/` import the pure `_mutate` schema modules, never `_ai/`, `cache-files.ts` or the SDK.
- No deployment, no Vercel project and no Vercel environment variables: those are done by hand later.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "2.2"] },
    { "id": 2, "tasks": ["2.3"] },
    { "id": 3, "tasks": ["2.4", "3.1", "4.1", "4.2"] },
    { "id": 4, "tasks": ["3.2", "3.3", "3.4", "4.3", "5.1", "5.2", "5.3", "5.4"] },
    { "id": 5, "tasks": ["4.4", "4.6", "5.5", "6.1"] },
    { "id": 6, "tasks": ["4.5", "6.2", "6.3"] },
    { "id": 7, "tasks": ["6.4", "6.5", "6.6", "6.7"] },
    { "id": 8, "tasks": ["7"] },
    { "id": 9, "tasks": ["8.1", "8.2"] },
    { "id": 10, "tasks": ["8.3", "9.1"] },
    { "id": 11, "tasks": ["9.2"] },
    { "id": 12, "tasks": ["9.3", "9.4"] },
    { "id": 13, "tasks": ["9.5"] },
    { "id": 14, "tasks": ["10"] },
    { "id": 15, "tasks": ["11.1", "12.1", "12.3"] },
    { "id": 16, "tasks": ["11.2", "12.2", "12.4"] },
    { "id": 17, "tasks": ["12.5"] },
    { "id": 18, "tasks": ["12.6"] },
    { "id": 19, "tasks": ["12.7"] },
    { "id": 20, "tasks": ["13"] },
    { "id": 21, "tasks": ["14.1", "14.3"] },
    { "id": 22, "tasks": ["14.2"] },
    { "id": 23, "tasks": ["14.4"] },
    { "id": 24, "tasks": ["14.5", "14.6"] },
    { "id": 25, "tasks": ["15.1", "15.3"] },
    { "id": 26, "tasks": ["15.2"] },
    { "id": 27, "tasks": ["16"] },
    { "id": 28, "tasks": ["17"] }
  ]
}
```

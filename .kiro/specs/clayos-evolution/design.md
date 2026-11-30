# Design Document

## Overview

This spec (Spec 4) makes ClayOS apps evolve. Every Kit_Event becomes part of a Task stored per genome; each genome gets a Fitness_Score from the formula in `.kiro/steering/genome-format.md`; `POST /api/mutate` asks Claude for exactly one Mutation_Operator; the Evolution_Engine applies it, checks the result, and runs a Trial between the Candidate and the Incumbent; the fitter survives and the other becomes a Fossil with its Cause_Of_Death. Species that go unused go extinct, and any Fossil can be revived. A "Mutate now" control on every App_Window starts a Live_Trial that a judge can finish in under a minute. The Evolution_Lab replaces the Spec 2 placeholder window with the family tree, the Specimen_Card, the Dividing_Panel, the Fossil_Record and the Unborn_Species_List, drawn after `docs/design/evolution-lab.png`. The Top_Bar gains the Time_Recovered_Counter.

Everything stands on Spec 1 (`.kiro/specs/clayos-foundation/`), Spec 2 (`.kiro/specs/clayos-desktop/`) and Spec 3 (`.kiro/specs/clayos-birth/`) and reuses their code unchanged where it can:

- **Spec 1:** `parseAppGenome`, `AppGenomeSchema`, `BlockSchema`, `KIT_TYPES`, `type AppGenome`, `type Block`; the `DataStore` and `CollectionSchema`; `DEMO_PROFILE_ID`; `Clock` (`systemClock`, `fixedClock`, `scriptedClock`) and `Random` (`createRandom`); `VALIDATION_REGISTRY`/`routeFile` in `scripts/validation-registry.ts`; the core boundary and determinism scans in `scripts/scans.ts`; the fast-check arbitraries `arbAppGenome`, `arbKitBlock`, `arbBlock`, `arbProps`, `arbCollectionSchema`.
- **Spec 2:** the `Desktop` island, `windowReducer` and its `sideBySide` action, `WindowFrame`/`TitleBar`, `GenomeRenderer` and its `SinkEvent` (`KitEvent & { genomeId, blockId, at }`), the kit `KitEventType` union (`taskStarted`, `step`, `taskFinished`, `abandoned`, `undo`, `search`), the `useTask` hook, `Dock` and its `PlaceholderFeature` tiles, the `notifications.ts` list helpers and `NotificationCenter`, `TopBar`, `motion.ts` (`currentMotionDurationMs`, `MOTION_EASE`, the shared reduced-motion `matchMedia`), `appTitle`, `generationLabel`, and `createTranslator` over `src/i18n/en.json`.
- **Spec 3:** the `AiProvider` seam and `FakeAiProvider`, the `Anthropic_Adapter`, `readServerEnv`, `redact`, `logLine`, `InMemoryUsageStore` and `instanceUsage`, `checkRateLimit`, `isCacheOnly` and the Spend_Guard caps (`MUTATION_DAILY_CAP = 20` already exists), the `TypedErrorSchema` and `ERROR_CODES`, `isBindableGenome`, `stamp`, the Response_Cache (`CacheEntrySchema`, `lookupCache`, `cacheKey`, `DEMO_PATH_REQUESTS`, `FIXTURE_CACHE`), `DEMO_STORE_SCHEMA`, the Bundled_Cache, the `BirthClient` and birth handler, and `npm run record-cache` in `scripts/record-cache.ts`.

Five commitments shape the design:

1. **The engine is pure and replayable.** All evolution logic lives in `src/core/evolution/` as a reducer `evolve(state, input, ctx) → { state, effects }` that reads time only from the input instants and `ctx.clock`, randomness only from `ctx.random`, and proposals only through a `MutationSource`. It never touches the store, the DOM or the network, so the existing Spec 1 scans keep it framework-free and a later headless `simulate-week` can drive it on a scripted Clock (Requirement 2).
2. **The model proposes, the engine decides.** The model returns a Mutation_Proposal: one operator with its arguments, a Hypothesis and a Nickname. `applyMutation` applies it to the Incumbent and accepts the result only when it is a Viable_Candidate (it validates, is a Bindable_Genome, has distinct block ids, keeps every `reads`/`writes` binding and the `end` condition, and Touches no Locked_Path, which pins both the content and the relative order of the locked blocks). The server, the browser client and the engine all run this same function, so a cached or remote proposal is always re-checked against the real Incumbent (Requirement 6, Properties 1 and 2).
3. **Same guards as birth.** `/api/mutate` follows the `handleBirth` order (method, 413 before parse, strict Zod, cache, Spend_Guard and Rate_Limiter, model) and shares the per-IP limit, the Demo_Daily_Ceiling, Cache_Only_Mode, the redaction and the log rules (Requirement 7).
4. **The demo path never needs the network.** The Mutation_Cache holds one proposal per distinct Genome_Content_Key of the nine Demo_Path_Genomes, recorded from the real model by the extended `npm run record-cache`, never written by hand, and bundled into the client build (Requirement 9).
5. **The immune system reviews first.** The seven operators, the Viable_Candidate rules, the Fitness_Formula, the Fitness_Config values and the Time_Recovered formula go to the `mutation-critic` agent before any of them is implemented. Its verdicts go into `critic-review.md`, and an item marked REJECT or REVISE is implemented only after this design is revised and the item is re-reviewed as ACCEPT (Requirement 1; see "Review gate" below).

### Research summary and decisions

Checked against the installed packages and current docs while writing this design (`tech.md`).

- **Structured output for the proposal.** The mutation reuses the Spec 3 approach unchanged: the wire schema is derived with `z.toJSONSchema` and passed through the `Anthropic_Adapter`, which runs it through the SDK's `transformJSONSchema()`. The API's schema subset has no recursive schemas, no open records, no `minLength`/`maxLength`, and `minItems` of only 0 or 1. So, as in the birth `ModelBlock`, every block's `props` (and `changeProp`'s value) crosses the wire as a JSON string (`propsJson`, `valueJson`). Array lengths of exactly 2 (`mergeBlocks.blockIds`, `splitBlock.blocks`) and the text limits are enforced by Zod after parsing, and a violation sends the pipeline to its one repair call. ([Structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)) Content was rephrased for compliance with licensing restrictions.
- **Prompt caching.** The Mutation_Prompt's Fixed_Prompt is a module constant built once, so it is byte-identical for every request of a build (Requirement 8.3). The `Anthropic_Adapter` already sends the Fixed_Prompt as a cached system block. The mutation's wire schema is also a build-time constant, because a schema change invalidates the prompt cache.
- **Inert content for the waiting version.** React 19 treats `inert` as a boolean prop, so `<div inert={!isTurn}>` makes the non-Turn window's content unfocusable and unclickable with no focus-trap code (Requirement 13.1). ([react#24730](https://github.com/facebook/react/pull/24730), [MDN inert](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/inert))
- **Mitosis with core GSAP only.** The pinch is an absolutely positioned SVG overlay over the App_Window outline: two rounded rects start fully overlapped, and GSAP's built-in attribute tweening (`attr: { x, width, rx }`) separates them while a waist path narrows. Then the Candidate's window moves into the `sideBySide` right half. No plugin is needed. The overlay uses the `accent` and `border` CSS variables, and under Reduced_Motion the shared `gsap.matchMedia` runs a fade only (Requirements 12.5, 12.6).
- **Week boundaries stay out of the core.** Weekly_Time_Recovered needs the local Monday 00:00. The core has no time zone, so the shell computes the week's start instant with `Intl` and passes it to `timeRecovered(state, { since })`. The core stays deterministic and time-zone-free.
- **Hashing the Genome_Content_Key.** The key is FNV-1a 64-bit (two 32-bit lanes, pure arithmetic) over a canonical JSON of `{ blocks, end }` with sorted object keys, written as `gck-<16 hex>`. It is synchronous, so it works in the core, the server, the browser and the scripts. A collision could only make a cached proposal be tried on the wrong genome, and `applyMutation` would still have to accept it on the actual Incumbent, so a collision can never produce an invalid or lock-touching Candidate.

## Architecture

### Module map (structure.md boundaries)

```
src/
  core/
    genome/
      bindable.ts                (moved here from pages/api/_birth) isBindableGenome + INTERNAL_COLLECTIONS
    evolution/                   pure: no React, DOM, fetch, store, shell/kit/ai/pages import
      fitness-config.ts          FITNESS_CONFIG: the only file with constants, windows, thresholds (Req 5.4)
      types.ts                   Specimen, TaskRecord, OpenTask, Trial, Selection, EvolutionState, inputs, effects
      text-rules.ts              oneSentence(max), shortName(max): shared one-line text refinements
      proposal.ts                MutationProposalSchema (canonical, Zod) + MutationOperator union
      content-key.ts             genomeContentKey(genome) → "gck-<16 hex>"
      paths.ts                   valueAt(genome, path), touches(a, b, path), lockablePaths(genome)
      mutation-apply.ts          applyMutation(incumbent, proposal, ctx) → Candidate | discarded   (Props 1, 2)
      tasks.ts                   kit/window events → open Tasks → Task_Records; idle limit; Reopen
      fitness.ts                 summarize(records) → Fitness_Summary; fitnessScore(summary)
      selection.ts               select(trial, records, ctx) → Selection + statuses; survivalSentence  (Props 3, 4)
      trials.ts                  thresholds, Trial_Window, Turn
      extinction.ts              extinction check, revive, revert, restore   (Prop 6)
      lineage.ts                 lineageGraph(population), parentsOf, isAcyclic   (Prop 5)
      time-recovered.ts          timeRecovered(state, { since? })   (Prop 7)
      latin-name.ts              latinName(species, version)
      engine.ts                  evolve(state, input, ctx) → { state, effects }: composes the modules above
      loop.ts                    createEvolutionLoop(ctx, source): serial input queue + async MutationSource
      records.ts                 toRecords(state), fromRecords(collections), diffRecords(prev, next)
      testing/arbitraries.ts     arbProposal, arbLockedGenome, arbTaskRecordPair, arbEngineScript
      testing/fake-mutation-source.ts
  pages/api/
    _mutate/
      model-proposal-schema.ts   wire schema (propsJson/valueJson) + MODEL_PROPOSAL_JSON_SCHEMA + toProposal()
      mutation-request.ts        MutationRequestSchema, MAX_MUTATION_BODY_BYTES = 32768
      mutation-answer.ts         MutatedAnswerSchema, NoMutationAnswerSchema, MutationAnswerSchema
      mutation-cache.ts          MutationCacheEntrySchema, MutationCache, lookupMutationCache(cache, incumbent, ctx)
      cache-files.ts             MUTATION_CACHE_ENTRIES via import.meta.glob (server only)
      prompt.ts                  MUTATION_FIXED_PROMPT, buildMutationContext(request)
      mutation-pipeline.ts       runMutation(input, deps): generate → apply → one repair → cache → none
      handle-mutate.ts           handleMutate(request, deps): endpoint order, every dependency injected
      testing/fixture-mutation-cache.ts
    _guard/
      usage-store.ts             (edited) per-profile counts split by kind: birth | mutation
      spend-guard.ts             (edited) checkModelBound({ kind, ... }); checkBirth kept as a wrapper
    mutate.ts                    POST /api/mutate (prerender = false)
  ai/
    mutation-client.ts           MutationClient.requestMutation(...) + bundled Mutation_Cache fallback
    bundled-cache.ts             (edited) adds `mutations: MutationCache`
    birth-client.ts              (edited) imports INTERNAL_COLLECTIONS from core
  shell/
    evolution/
      fitness-recorder.ts        createFitnessRecorder(deps): Kit_Event_Sink + App_Window_Events + persistence
      mutation-source.ts         createDesktopMutationSource(client, ...): MutationSource over MutationClient
      evolution-effects.ts       maps engine effects to notifications, window actions and motion
      MutateNowButton.tsx        the 44px control in the title bar
      LiveTrialBanner.tsx        "Try both. I'll keep the one that gets you out faster." + Hypothesis
      TrialMeter.tsx             per-window "Task 2 of 3 · 6 s · 3 steps · 0 regrets"
      EarlyResultCard.tsx        both versions' numbers, Survival_Sentence, "Early result (3 tasks each)"
      MitosisOverlay.tsx         SVG overlay animated by motion.animateMitosis
    evolution-lab/
      lab-model.ts               pure view model: plate label, counts, tree layout, card rows
      roman.ts                   toRoman(n)
      EvolutionLab.tsx FamilyTree.tsx SpecimenCard.tsx DividingPanel.tsx FossilRecord.tsx UnbornList.tsx
    topbar/
      time-recovered.ts          formatTimeRecovered(ms, narrow, t) (pure)
      TopBar.tsx                 (edited) shows the Time_Recovered_Counter
    motion/motion.ts             (edited) animateMitosis, animateExtinction
    desktop/Desktop.tsx          (edited) wiring below
  demo/cache/mutate/*.json       one Mutation_Cache_Entry per distinct Genome_Content_Key (record-cache only)
  i18n/en.json                   (edited) evolution strings
scripts/
  record-cache.ts                (edited) records the mutations after the births
  validation-registry.ts         (edited) adds src/demo/cache/mutate/**
.kiro/specs/clayos-evolution/critic-review.md   written by the mutation-critic agent (Requirement 1)
```

Dependency rule, enforced by the existing scans in `scripts/scans.ts`: `src/core/evolution/` imports only `zod` and other `src/core/` modules; it is covered by `findCoreBoundaryViolations` and `findDeterminismViolations` with no scan change. `src/pages/api/_mutate/` may import `src/core/`. `src/ai/` and `src/shell/` import schema modules from `src/pages/api/_mutate/`, the same way `birth-client.ts` imports `_birth/birth-answer.ts`, but never the SDK or `cache-files.ts`. Only `src/pages/api/` imports `@anthropic-ai/sdk`.

**Why `isBindableGenome` moves to the core.** `applyMutation` must check that a Candidate is a Bindable_Genome (Viable_Candidate definition), and the core may not import from `src/pages/`. The function is already pure and imports only `src/core/`, so it moves to `src/core/genome/bindable.ts` with `INTERNAL_COLLECTIONS`. `src/pages/api/_birth/bindable.ts` becomes a one-line re-export, so no Spec 3 import changes. `INTERNAL_COLLECTIONS` grows to `["apps", "unborn", "specimens", "tasks", "selections"]` (Requirement 3.2). The duplicate list in `src/ai/birth-client.ts` is replaced by the core import, so the Birth_Client and the Mutation_Client never send the new Collections.

### How evolution is wired

```mermaid
flowchart TD
  KP[Kit_Piece] -->|KitEvent| GR[GenomeRenderer]
  GR -->|SinkEvent genomeId, blockId, at| FR[Fitness_Recorder]
  D[Desktop] -->|App_Window_Event open/close| FR
  D -->|tick on each minute change| FR
  D -->|Mutate now, stop, revive, revert, lock, undo| FR
  FR -->|EvolutionInput| LOOP[createEvolutionLoop core]
  LOOP -->|evolve state, input, ctx| ENG[Evolution_Engine core]
  ENG -->|effects| LOOP
  LOOP -->|askMutation| MS[MutationSource]
  MS -->|Desktop impl| MC[Mutation_Client src/ai]
  MC -->|POST /api/mutate| EP[Mutation_Endpoint]
  MC -.->|failed call, Genome_Content_Key match| BC[Bundled Mutation_Cache]
  MS -->|proposal or none| LOOP
  LOOP -->|new state + effects| FR
  FR -->|diffRecords → put/remove| ST[(specimens, tasks, selections)]
  FR -->|effects| FX[evolution-effects: notifications, windows, Mitosis, extinction motion]
  FR -->|state| LAB[Evolution_Lab, Dock, Time_Recovered_Counter, TrialMeter]
```

The Fitness_Recorder is the shell's one evolution host. It holds the Evolution_State in memory, turns each Desktop event into an `EvolutionInput`, runs it through the core loop, writes the record diff to the store, and hands the effects to `evolution-effects.ts`. Every React surface (Dock, Evolution_Lab, TrialMeter, Time_Recovered_Counter) subscribes to the recorder's state, so a Population change shows in the same render pass, well inside the 1 second of Requirement 16.8.

### The engine as a reducer

```ts
// core/evolution/engine.ts
export interface EngineContext {
  clock: Clock;                         // stamping instants, idle and window checks
  random: Random;                       // record ids only
  config: FitnessConfig;                // FITNESS_CONFIG unless a test injects another
  runMode: "interactive" | "compressed";
  fitnessMode: FitnessMode;             // "focused" by default; Spec 6 wires the user setting
  schema: readonly CollectionSchema[];  // Store_Schema, Internal_Collections excluded
  t: Translate;                         // (key, values?) => string, for sentences
}
export function evolve(
  state: EvolutionState,
  input: EvolutionInput,
  ctx: EngineContext,
): { state: EvolutionState; effects: EvolutionEffect[] };
```

`evolve` never mutates its arguments and never awaits. Asking for a proposal is an effect (`askMutation`); the answer comes back as a later input (`mutationAnswered`). This keeps the reducer synchronous and deterministic: the same state, inputs, Clock instants, seed and Mutation_Source answers give the same state (Requirement 2.5).

`createEvolutionLoop(ctx, source)` in `loop.ts` is the small async part, still pure TypeScript:

- `dispatch(input)` queues inputs and applies them one at a time, so two Desktop events can never interleave inside one `evolve`.
- For each `askMutation` effect it calls `source.propose(...)` and, when that resolves, queues `mutationAnswered`. Kit events are not blocked while a proposal is in flight. A `pendingAsk` per species in the state blocks a second ask for the same species.
- `runScript(inputs)` awaits each proposal before the next input. `simulate-week` (Spec 7) and the engine tests use it to get a fully deterministic run on a `scriptedClock`.

```ts
// core/evolution/types.ts
export interface MutationSource {
  propose(input: {
    species: string; mode: TrialMode;
    incumbent: AppGenome; fitness: FitnessSummary;
    schema: readonly CollectionSchema[]; nextVersion: number;
  }): Promise<{ proposal: MutationProposal; origin: MutationOrigin } | { proposal: null; why: NoProposalWhy }>;
}
```

### The mutation path

```mermaid
flowchart TD
  A[askMutation effect] --> MS[MutationSource.propose]
  MS --> MC[Mutation_Client]
  MC -->|POST| H{handleMutate}
  H -->|405 / 413 / 400| TE[Typed_Error]
  H -->|demo profile| C1{Mutation_Cache hit accepted on Incumbent?}
  C1 -->|yes| CA[Mutated_Answer origin cache]
  C1 -->|no| G{Spend_Guard + Rate_Limiter}
  H -->|own profile| G
  G -->|deny cache_only / daily_cap_reached| C2{cache hit accepted?}
  C2 -->|yes| CA
  C2 -->|no| TE
  G -->|rate_limited| TE
  G -->|allow| P[runMutation]
  P -->|AiProvider| M[(Claude)]
  P -->|toProposal → applyMutation, 1 repair| R{accepted?}
  R -->|yes| MA[Mutated_Answer origin model / fallback-model]
  R -->|no| C3{cache hit accepted?}
  C3 -->|yes| CA
  C3 -->|no| NM[No_Mutation_Answer]
  MA & CA & NM & TE --> MC
  MC -->|status ≠ 200 or failed, key in bundled cache| BL[apply bundled proposal locally]
  MC --> MS
  MS -->|proposal| AN[mutationAnswered input]
  AN -->|engine re-runs applyMutation on its Incumbent| T{Viable?}
  T -->|yes| TR[Trial starts: background or live]
  T -->|no| DS[mutationDiscarded effect]
```

A proposal is checked by `applyMutation` three times on the way: by the server pipeline, by the Mutation_Client when it falls back to the bundled cache, and by the engine on the Incumbent it actually holds (Requirement 12.4). The last check is the one that decides. It uses the current `locked` list, so a gene the judge locked after the server answered is still respected.

### Review gate (Requirement 1)

The first implementation task invokes the `mutation-critic` agent (`.kiro/agents/mutation-critic.md`) on the "Mutation operators" table, the "Viable_Candidate rules", the "Fitness formula and config", and the "Time recovered" sections of this document. The agent writes `.kiro/specs/clayos-evolution/critic-review.md` with one row per reviewed item: the item, its verdict (ACCEPT, REJECT or REVISE) and one line of reasoning. The items are the seven operators, the Viable_Candidate rules, the Fitness_Formula, each Fitness_Config value, and the Time_Recovered formula. The tasks that implement `mutation-apply.ts`, `fitness.ts`, `fitness-config.ts` and `time-recovered.ts` depend on that file showing ACCEPT for every item they implement. A REVISE or REJECT sends the item back to this design, and the item is re-reviewed before it is built.

These points are flagged for the critic's attention so the review is not a formality:

1. Time_Recovered counts only Selections the Candidate wins (the Fossil is the replaced Incumbent), and each survivor Task counts once. A survivor's credit interval ends only at the next Selection of that species with a different survivor, or at a revert or extinction of the survivor; a Selection that keeps the same survivor does not cut it. Tasks inside Trial windows are deliberately not counted.
2. A no-op proposal (`moveBlock` to the same index, `changeProp` to the same value) is discarded as `no-change`, so a Trial never compares a version with itself.
3. A lock pins the content and the relative order of the locked blocks. `moveBlock` and `addBlock` may shift a locked block's index by moving unlocked blocks around it, but any change to the locked blocks' relative order Touches the lock and is discarded, like `swapType`, `removeBlock`, `mergeBlocks` and `splitBlock` on a locked block.
4. `removeBlock` and `mergeBlocks` are the operators most likely to hide information. Three guards defend: the regret signals at `regretPenalty = 60` per unit rate; the `lost-binding` rule, which discards a Candidate that drops the only writer of a collection or any `reads` binding the `end` condition needs; and the merged block carrying the union of the pair's `reads` and `writes`.
5. After a Selection that keeps the Incumbent, the next background ask waits another full threshold of Tasks, and `askAfter` returns to the mode's threshold after every Trial, so evolution doesn't chain mutations on an app the user is happy with and earlier `null` answers do not stretch the wait.

## Components and Interfaces

### Mutation operators (`core/evolution/proposal.ts`, `mutation-apply.ts`)

```ts
export type MutationOperator =
  | { op: "addBlock";    at: number; block: Block }
  | { op: "removeBlock"; blockId: string }
  | { op: "moveBlock";   blockId: string; to: number }
  | { op: "changeProp";  blockId: string; key: string; value?: Json }   // absent value deletes the key
  | { op: "swapType";    blockId: string; type: string; props: Record<string, Json> }
  | { op: "mergeBlocks"; blockIds: [string, string]; block: Block }
  | { op: "splitBlock";  blockId: string; blocks: [Block, Block] };

export const MutationProposalSchema = z.strictObject({
  operator: MutationOperatorSchema,            // discriminated on `op`; blocks parse with BlockSchema
  hypothesis: oneSentence(200),                // trimmed, non-empty, ≤ 200 chars, no line break
  nickname: shortName(24),                     // trimmed, non-empty, ≤ 24 chars, no line break
});
export type MutationProposal = z.infer<typeof MutationProposalSchema>;
```

The canonical schema accepts any `Block` (including `custom`) and any integer position, so the type the engine receives can express every bad proposal. `applyMutation` rejects the bad ones with a reason, which is what Property 1 quantifies over.

| Operator | Applied as (B = Incumbent's blocks, n = B.length) | Discarded when |
|---|---|---|
| `addBlock` | insert `block` at index `at`, `0 ≤ at ≤ n` | `at` outside `[0, n]`; `block.id` already in B; n + 1 > 12 |
| `removeBlock` | remove the block with `blockId` | unknown id; n − 1 < 1; the removal drops the only writer of a collection or a `reads` binding (`lost-binding`); it changes the relative order of the locked blocks or removes a locked block (`touches-lock`) |
| `moveBlock` | remove the block, insert it so its final index is `to`, `0 ≤ to ≤ n − 1`; content untouched | unknown id; `to` outside range; final order equals B (`no-change`); the relative order of the locked blocks changes (`touches-lock`). Moving an unlocked block around locked ones is fine while their relative order holds |
| `changeProp` | set `props[key] = value`, or delete `key` when `value` is absent | unknown id; deleting an absent key or setting an equal value (`no-change`) |
| `swapType` | replace `type` and `props`; keep `id`, `reads`, `writes` | unknown id; `type` not in `KIT_TYPES` or equal to the current type |
| `mergeBlocks` | replace both blocks with `block` at the lower of their two indexes; `block` must carry the union of the pair's `reads` and `writes` | either id unknown; the ids are equal; `block.id` collides with a block outside the pair; `block` lacks any `reads` or `writes` of the pair, which includes a pair that read (or wrote) two different collections, because one block binds one collection (`lost-binding`) |
| `splitBlock` | replace the block with `blocks[0], blocks[1]` at its index | unknown id; the two ids are equal or collide with a block outside the replaced one; n + 1 > 12 |

Every operator then goes through the shared viability check, so a newly added `custom` block (added, merged, split or swapped in) is discarded there. A `custom` block the Incumbent already has is preserved: the Candidate may hold it only unchanged (same id, deep-equal content), so any operator that edits or removes it is discarded as `custom-type` (Requirement 6.11). To let `isBindableGenome` accept those preserved blocks, it gains an optional last parameter `preservedCustomIds: ReadonlySet<string>` (default empty): a block whose id is in it skips the kit-type check, but its `reads` and `writes` are still checked against the Store_Schema.

```ts
export type Discarded = { kind: "discarded"; reason: DiscardReason; detail: string };
export type DiscardReason =
  | "unknown-block" | "bad-position" | "custom-type" | "block-count"
  | "duplicate-id" | "no-change" | "invalid-genome" | "not-bindable" | "lost-binding" | "touches-lock";

export function applyMutation(
  incumbent: AppGenome,
  proposal: MutationProposal,
  ctx: { schema: readonly CollectionSchema[]; version: number; now: Date },
): { kind: "candidate"; candidate: AppGenome } | Discarded;
```

### Viable_Candidate rules

After the operator builds the new block list, `applyMutation` builds the Candidate with Mutation_Stamping and accepts it only if every rule holds, in this order (the first failure is the reason):

1. **Shape:** 1 to 12 blocks, block ids pairwise distinct, no newly added `custom` block. Every `custom` block of the Candidate must exist unchanged (same id, deep-equal) in the Incumbent, and every `custom` block of the Incumbent must still be there unchanged.
2. **Stamping:** `format: 1`, `id: "<species>-v<version>"`, `gen: incumbent.gen + 1`, `parents: [incumbent.id]`, `born: now.toISOString()`, `hypothesis: proposal.hypothesis`. `species`, `purpose`, `request`, `environments`, `end` and `locked` are copied from the Incumbent (Requirement 6.12).
3. **Valid:** `parseAppGenome(candidate).ok`.
4. **Bindable:** `isBindableGenome(candidate, ctx.schema, undefined, preservedCustomIds)` where `preservedCustomIds` is the ids of the Incumbent's `custom` blocks: no New_Collection at mutation time, only Store_Schema collections, never writes a system source, never names an Internal_Collection.
5. **Bindings:** let `bindings(g)` be the set of `reads:<collection>` and `writes:<collection>` pairs over the blocks of `g`. `bindings(incumbent)` must be a subset of `bindings(candidate)`, so no mutation drops the only writer of a collection or a collection the app reads. `end` is copied unchanged by rule 2, and because its `when` text is free-form the engine treats the Incumbent's `reads` bindings as the blocks the `end` condition needs; keeping every binding therefore keeps `end` evaluable. A merged block thus carries the union of the pair's bindings.
6. **Locks:** for every path `p` in `incumbent.locked`, `touches(incumbent, candidate, p)` is false (the value at `p` is deep-equal), and `lockedOrderChanged(incumbent, candidate)` is false: the blocks named by the Incumbent's locked paths keep their relative order. Unlocked blocks may move around them.
7. **Change:** the Candidate's `blocks` differ from the Incumbent's.

When a proposal fails more than one rule, the first rule in this order names the reason. So a `removeBlock` of a locked sole writer is reported as `lost-binding` (rule 5), never as `touches-lock` (rule 6), and tests expect that.

`lockedOrderChanged(a, b)` takes the ids of the blocks named by the `blocks.<id>…` Locked_Paths of `a` that exist in `a`, lists them in `a`'s block order and in `b`'s block order (ids missing from `b` are skipped, because their absence already Touches the lock), and is true when the two lists differ. This is the order half of the "touches" check, so `moveBlock` cannot reorder locked blocks. `paths.ts` resolves a Locked_Path segment by segment. After `blocks`, the next segment names a block by its `id`; the other segments are object keys or array indexes. `valueAt` returns `undefined` when a segment is missing. `touches(a, b, p)` is true when the values at `p` are not deep-equal, which covers "differs at `p` or under it" and "exists in only one of them" in one comparison. `lockablePaths(genome)` lists `blocks.<id>` and `blocks.<id>.props.<key>` for the "Lock a gene" control (Requirement 17.8).

### Fitness formula and config (`core/evolution/fitness.ts`, `fitness-config.ts`)

```ts
export const FITNESS_CONFIG = {
  stepWeight: 2,          // seconds of effort one step costs
  abandonPenalty: 30,     // seconds added at an abandon rate of 1 (a lost task)
  regretPenalty: 60,      // seconds added per unit of (undoRate + reopenRate + searchRate)
  taskIdleLimitMs: 600_000,
  reopenIntervalMs: 120_000,
  mutationThreshold: { "real-use": 20, pilot: 5, compressed: 5 },
  trialWindow: {
    "real-use": { tasksEach: 20, maxDays: 7, minTasksOnDayLimit: 5 },  // per version; fewer at 7 days keeps the Incumbent
    pilot:      { tasksEach: 5 },
    live:       { tasksEach: 3 },
    compressed: { tasksEach: 5, maxDays: 1 },
  },
  extinctionWindowDays: { "real-use": 14, pilot: 3, compressed: 2 },
} as const;
export type FitnessConfig = typeof FITNESS_CONFIG;
```

```ts
export interface FitnessSummary {
  taskCount: number; medianSeconds: number; medianSteps: number;
  abandonRate: number; undoRate: number; reopenRate: number; searchRate: number;
}
export function summarize(records: readonly TaskRecord[]): FitnessSummary;
export type FitnessMode = "focused" | "free";
export function fitnessScore(s: FitnessSummary, config: FitnessConfig, mode: FitnessMode = "focused"): number | null; // null when taskCount = 0
```

- `fitnessScore` in `focused` mode (the default) is `medianSeconds + stepWeight × medianSteps + abandonPenalty × abandonRate + regretPenalty × (undoRate + reopenRate + searchRate)`, exactly the `genome-format.md` formula (Requirement 5.2). In `free` mode it ignores duration and measures effort only: `stepWeight × medianSteps + abandonPenalty × abandonRate + regretPenalty × (undoRate + reopenRate + searchRate)`. This spec only plumbs the `mode` parameter: nothing reads a user setting, so every caller passes `focused` through `EngineContext.fitnessMode` (default `focused`). Spec 6 adds the Focused / Free setting.
- `medianSeconds` is the median of `durationMs / 1000`; the median of an even count is the mean of the two middle values (Requirement 5.6).
- `undoRate` is the share of Tasks with at least one undo, `reopenRate` the share of Reopened Tasks, `searchRate` the share with a search, `abandonRate` the share of abandoned Tasks. Each lies in `[0, 1]` (Requirement 5.1).
- With an empty set every number is 0 and `fitnessScore` returns `null` (Requirement 5.5).

Why these values: in the mockup, v1 takes 14 s and 4 steps (score 22) and v2 takes 5 s and 2 steps (score 9), so v2 gains 9 s of duration and 13 points of score. With `regretPenalty = 60`, one regretful Task in five (rate 0.2) adds 12 s, which outweighs the 9 s duration gain and leaves the score gain at 1 point. One Reopen in three Tasks (rate 0.33) adds 20 s and overturns the whole 13-point gain. So a mutation that hides information still wins by 1 point at one regretful Task in five (13 − 12) and loses from one in three. An abandoned Task at rate 1 adds 30 s, about twice the 14 s that v1 takes, so one abandon in five Tasks (rate 0.2) adds 6 s. On the mockup numbers a version people give up on loses only above an abandon rate of about 0.43 (13 / 30). These are the numbers the critic reviews.

### Tasks (`core/evolution/tasks.ts`)

- `taskStarted` for a genome with no open Task opens one at the event's `at`, tagged with the species' running Trial id if any (Requirements 4.3, 4.12). `step` adds one step, `undo` one undo, `search` sets `searched`; each updates `lastEventAt` (4.4–4.6). `taskFinished`/`abandoned` end the Task with `durationMs = at − startedAt` (4.7, 4.8). With no open Task, the other five event types are ignored (4.11).
- On every input, open Tasks whose `lastEventAt` is at least `taskIdleLimitMs` before the input's instant end as abandoned at `lastEventAt` (Requirement 4.9).
- `window opened` for a species within `reopenIntervalMs` after that species' last `window closed` marks the last ended Task of the closed window's genome as Reopened (Requirement 4.10). The recorder then re-puts that Task_Record.
- A Task_Record is created only by ending a Task inside ClayOS, so Time_Recovered counts only Tasks inside ClayOS (Requirement 18.6).

### Trials (`core/evolution/trials.ts`)

- **Background asks.** After each ended Task, if the species has an Incumbent, no Trial, no pending ask, and the Incumbent's ended Tasks since `askFrom` (the later of becoming Incumbent and the end of its last Trial) reach `askAfter`, the engine emits `askMutation` with the background Trial_Mode: `compressed` when `runMode` is compressed, otherwise `pilot` under Pilot_Mode and `real-use` without it (Requirements 10.3–10.5). `askAfter` starts at the mode's threshold and returns to it after every Trial (a Selection, a stopped Trial or an extinction ending it), so earlier `null` answers do not stretch the next wait. A `null` answer adds another threshold to `askAfter` and emits nothing (Requirement 10.9).
- **Live.** `requestMutation { species, mode: "live" }` emits `askMutation` at once, whatever the counts (Requirement 10.6).
- **Start.** `mutationAnswered` with a proposal runs `applyMutation` on the current Incumbent with the next Version_Number. If the result is accepted, the Candidate enters the Population as `on trial` and a Trial starts (Requirements 10.1, 10.2). Otherwise the engine emits `mutationDiscarded`, which the shell shows only for a live ask (Requirement 12.8).
- **Turn.** The version with fewer Tasks in the Trial gets the next Task, and the Candidate on a tie. `turnOf(state, species)` gives the Desktop the genome id to open from the App_Tile (Requirement 10.8).
- **Window.** On every input the engine checks each running Trial: both versions have `tasksEach` Trial Tasks, or `maxDays` have passed since `startedAt` for a day-limited mode. When the window is reached it runs the Selection (Requirement 10.7). In `real-use` the window is 20 Tasks per version or 7 days. A day-limited Selection needs at least `minTasksOnDayLimit` (5) Tasks per version; otherwise the Incumbent stays with the `too-few` reason (or `untested` when a version has 0 Tasks, which wins over `too-few`) and the Candidate becomes a Fossil. Reaching 20 Tasks each always has enough.

### Selection (`core/evolution/selection.ts`)

```ts
export function decide(
  incumbent: FitnessSummary, candidate: FitnessSummary, config: FitnessConfig, mode: FitnessMode = "focused",
): "incumbent" | "candidate";
// candidate only when both scores exist and candidateScore < incumbentScore (Requirements 11.2, 11.3, 11.5)
```

- The Selection summarizes each version over the Task_Records tagged with that Trial (Requirement 11.1), calls `decide`, sets the survivor `alive` (Incumbent) and the loser `fossil` with a Cause_Of_Death, and appends a Selection record (Requirement 11.4).
- **Survival_Sentence** (Requirement 11.7): among median steps, median time (skipped in `free` mode, which ignores duration), abandoned Tasks and Regret_Signals, pick the metric with the largest relative difference `(loser − survivor) / loser` in the survivor's favor. Ties between metrics go in that order. The sentence is `t("evolution.survived.<metric>", { survivor, other })`, for example "This version survived: 2 steps instead of 5." When no metric favors the survivor (equal scores, or a version with no Task), the sentence uses `evolution.survived.kept` ("This version stayed: the new one wasn't better."), `evolution.survived.untested` (a version with no Task; checked first, so it wins over `too-few`) or `evolution.survived.too-few` (a real-use day limit reached with 1 to 4 Tasks for a version and none with 0). The Selection stores the structured reason `{ metric, survivor, other }` and the sentence, so a later language can re-word it.
- **Undo** (Requirement 11.9): `undoSelection { selectionId, at }` swaps the two Specimen_Statuses and Causes_Of_Death back and removes the Selection record. It does nothing unless all of these hold: the Selection is the species' latest, the species has no running Trial, the survivor is still `alive`, and the loser is still a `fossil` with a `lost` cause. So a Revert, an extinction or a later Selection after the Selection can never be silently overturned, and the species is never left with two living versions or a Fossil inside a Trial. When it applies it also restores each version's previous `diedAt` (the loser's `diedAt` set by the Selection is cleared, so the restored Incumbent's Time_Recovered interval is no longer cut; `timeRecovered` returns to its value from before the Selection), and it resets the restored Incumbent's `askFrom` to the Undo instant (`at`) and its `askAfter` to the mode's threshold, so Tasks done during the Trial cannot trigger a background ask at once.
- **`diedAt` lifecycle.** A Specimen's `diedAt` is set whenever it stops being the living version: a lost Selection (the loser), a Revert, being replaced by a Revival, and extinction. It ends the survivor's Time_Recovered credit interval. `revive`, `restore(token)` and Selection Undo clear it or restore the value the `UndoToken` holds.

### Extinction, revival, revert (`core/evolution/extinction.ts`)

- On `tick` (sent by the Desktop at start and on each minute change, Requirement 14.2), a species with an Incumbent goes extinct when no Task of the species ended in the Extinction_Window before the tick. The window is counted from the later of its last Task's end and the instant its Incumbent entered the Population. Every Living_Specimen becomes `extinct` with a Cause_Of_Death naming the days, and any running Trial ends (Requirement 14.1). The Demo_Genomes enter the Population when the Desktop first starts (Requirement 3.5), so a judge opening the demo weeks after the genomes' `born` date does not find them extinct.
- `revive { genomeId }`: when the species has no Living_Specimen, the Fossil becomes the `alive` Incumbent. Otherwise the running Trial's Candidate becomes a `fossil`, the Incumbent becomes a `fossil` with a Cause_Of_Death naming the revived version, and the Fossil becomes the Incumbent (Requirements 15.1, 15.3). The id, Specimen_Number and lineage node stay (Requirement 15.4).
- `revert { species }` revives the Incumbent's parent (Requirement 17.10).
- Every status change that a Notification can undo returns an `UndoToken` (the affected Specimens' statuses, causes and death instants before the change, and the Trial that ended, if any). `restore { token }` writes them back. No step in this module adds or removes a Specimen; it only changes statuses, which is the basis of Property 6.
- `removeNewborn { genomeId }` applies only to the birth Undo (Requirement 3.7). It is the one operation that deletes a Specimen; Fossils are never deleted otherwise, as `genome-format.md` says, and no other input type removes a Specimen. It removes the newborn's Specimen together with every Specimen descending from it and their Task_Records, Trials and Selections. Descendants exist only if the judge mutated the app before pressing the birth Undo. Removing them keeps every remaining `parents` id in the Population (Property 5).

### Lineage and names (`lineage.ts`, `latin-name.ts`)

- `lineageGraph(specimens)` builds nodes from genome ids and edges from each id in `parents` to its child. A node may have 0, 1 or 2 parents (Requirement 15.7), as `AppGenomeSchema` already allows `parents.max(2)`.
- Version_Number: one more than the highest `version` among the species' Specimens (Requirement 15.8), so `<species>-v<N>` never repeats within a Profile. The id keeps the Version_Number (`<species>-v<n>`), never `gen`; `genome-format.md` and `structure.md` say so explicitly. The comment above `id` in `src/core/genome/schema.ts` now says `<species>-v<n>` with the Version_Number (a comment-only edit). Specimen_Number comes from a never-decreasing counter in the meta record, so it is never reused, even after a birth Undo.
- `latinName(species, version)`: the genus comes from a fixed word table for known stems (`spending` → "Pecunia", `workout` → "Exercitium", `news` → "Nuntius", `water` → "Aqua", `stretch` → "Tensio"), otherwise from FNV-1a of the species into a 32-name genus list. The epithet is `EPITHETS[(version − 1) mod EPITHETS.length]` with `EPITHETS = ["prima", "celeris", "parva", "nova", "lucida", …]`. So `spending` v2 is "Pecunia celeris", as in the mockup. It is pure and depends on nothing else (Requirement 17.15).

### Time recovered (`core/evolution/time-recovered.ts`)

```ts
export function timeRecovered(state: EvolutionState, opts?: { since?: Date }): number; // milliseconds
```

Only a Selection the Candidate wins counts (`s.survivorId === s.candidateId`), because only then did the user get something better than what they had. The Fossil is the replaced Incumbent, so for each such Selection `s` in the Profile: `term = max(0, s.incumbentSummary.medianSeconds − s.candidateSummary.medianSeconds) × 1000 × count`. `count` is the number of finished Task_Records of the survivor that started at or after `s.at` (and at or after `since` when given) and strictly before `s.end`, the end of the survivor's credit interval. `s.end` is the earliest of: the instant of the next Selection of the same species whose survivor differs from `s.survivorId`; the survivor's `diedAt` (set when it stops being the living version: revert, replaced by a Revival, extinction); and no bound when neither exists. A later Selection that keeps the same survivor (an Incumbent win, a `too-few` or `untested` result, or a free-mode Selection) does not end the interval, so Tasks of a survivor still in use keep being credited. Each survivor Task is counted once: a species runs one Trial at a time, so the intervals of one survivor never overlap, and a version that wins two Selections in a row is credited from the first Selection only (the second adds nothing, as the Incumbent wins). Tasks inside Trial windows (before `s.at`) are deliberately not counted, so the estimate is conservative. Selections decided in `free` mode (`s.fitnessMode === "free"`) add nothing, because duration was not measured. The result is the sum of the terms (Requirement 18.5). The shell calls it with `since` set to the local Monday 00:00 for the Weekly_Time_Recovered.

### Mutation endpoint (`pages/api/_mutate/`, `pages/api/mutate.ts`)

```ts
export const MAX_MUTATION_BODY_BYTES = 32_768;
export const MutationRequestSchema = z.strictObject({
  profileId: ProfileId,                                   // Spec 3 rule, shared from birth-request.ts
  genome: AppGenomeSchema,
  fitness: FitnessSummarySchema,                          // finite, ≥ 0, rates ≤ 1, taskCount int
  collections: z.array(CollectionDescriptor).max(MAX_COLLECTIONS),
  nextVersion: z.int().min(2).max(999),
});
```

`ProfileId` and `CollectionDescriptor` are exported from `_birth/birth-request.ts` (today they are module-private) so both endpoints share one rule. `handleMutate(request, deps)` reuses `readCapped`, `respond` and `typedError` from `handle-birth.ts`, which move to `_ai/http.ts` and take the body cap as a parameter. The order is:

1. Method → `method_not_allowed` 405. Body over 32 768 bytes → `too_large` 413, before parsing. Invalid JSON or schema → `invalid_input` 400 (Requirements 7.1–7.5).
2. **Demo profile:** `lookupMutationCache` first (Requirement 7.6). A hit whose proposal `applyMutation` accepts on the request's genome (with `nextVersion` and the request's collections) answers `origin: "cache"` with no AiProvider call, no Rate_Limiter check and no counter change (Requirements 7.7, 9.12).
3. `checkModelBound({ kind: "mutation", ... })`: Cache_Only_Mode → `cache_only` 503; demo profile at the shared Demo_Daily_Ceiling of 150 → `cache_only` 503; own profile at 20 mutations today → `daily_cap_reached` 429; IP at 20 Model_Bound_Requests in the rolling hour → `rate_limited` 429 with `Retry-After` (Requirements 7.8–7.14). For an own profile, a `cache_only` or `daily_cap_reached` denial tries the Mutation_Cache before answering the error (Requirements 7.11, 9.13).
4. `usage.recordModelBound(profileId, ip, now, "mutation")`, then `runMutation`. An `auth` or `spend_limit` failure enters Cache_Only_Mode until the end of the UTC day (Requirements 7.15, 8.11).

Every body goes through `redact`, and every log line goes through `logLine` with `endpoint: "mutate"`, the outcome, the origin and the duration, never the genome, the profile id or the IP (Requirement 7.16). `mutate.ts` exports `prerender = false`, a `POST` that composes the real dependencies (as `birth.ts` does), and an `ALL` 405 (Requirement 7.17).

**Usage_Store change.** `recordModelBound(profileId, ip, now, kind = "birth")` and `countProfileToday(profileId, now, kind?)` keep a per-kind count beside the existing total. `kind` omitted returns the total, so the Demo_Daily_Ceiling and the Health_Endpoint keep reading one shared number. `checkModelBound` compares an own profile's count of its own `kind` with `BIRTH_DAILY_CAP` or `MUTATION_DAILY_CAP`, so births and mutations are capped apart (Requirement 7.10). `checkBirth(args)` becomes `checkModelBound({ ...args, kind: "birth" })`, and its existing tests pass unchanged.

### Mutation pipeline (`pages/api/_mutate/mutation-pipeline.ts`)

```ts
export interface MutationDeps {
  ai: AiProvider; clock: Clock; random: Random;
  cache: MutationCache; fixedPrompt: string; primaryModel?: string; timeoutMs?: number; // 45 000
}
export function runMutation(
  input: { genome: AppGenome; fitness: FitnessSummary; collections: readonly CollectionSchema[]; nextVersion: number },
  deps: MutationDeps,
): Promise<{ answer: MutationAnswer; failures: ProviderFailureReason[] }>;
```

The ladder follows `runBirth` exactly: at most two `ai.complete` calls, each raced against the remaining 45 s budget (Requirements 8.7, 8.9). Each output goes through `JSON.parse` → `ModelProposalSchema` → `toProposal` (parse `propsJson`/`valueJson`, check the two-element arrays) → `MutationProposalSchema` (Hypothesis and Nickname rules, Requirement 8.8) → `applyMutation`. Any failure produces a list of problems for the single repair call, which carries the reason and the previous output (Requirement 8.5). A Provider_Failure, a timeout or a failed repair falls to the Mutation_Cache (only when `applyMutation` accepts its proposal on this Incumbent) and otherwise to a No_Mutation_Answer (Requirement 8.6). Every answer is parsed with `MutationAnswerSchema` before it is returned (Requirement 8.10). Time comes from `deps.clock` and randomness from `deps.random` (Requirement 8.12).

`buildMutationContext` serializes only `{ genome, fitness, collections }` (Requirement 8.2). The genome holds no store record, the Fitness_Summary holds only numbers, and `collections` is the descriptor list the client already filtered. `MUTATION_FIXED_PROMPT` holds the instructions, the seven operators with their arguments and discard rules, the kit pieces with their props (shared with the birth prompt through one exported constant), and the Fitness_Formula in words: "lower is better; time, steps, abandons and regret (undo, reopen within 2 minutes, search) all count; never hide what the user needs".

### Mutation cache (`pages/api/_mutate/mutation-cache.ts`)

```ts
export const MutationCacheEntrySchema = z.strictObject({
  contentKey: z.string().regex(/^gck-[0-9a-f]{16}$/),
  genomeId: z.string().min(1),
  proposal: MutationProposalSchema,
  recordedWith: z.string().min(1),
  recordedAt: z.iso.datetime(),
});
export type MutationCache = readonly MutationCacheEntry[];
export function lookupMutationCache(
  cache: MutationCache, incumbent: AppGenome,
  ctx: { schema: readonly CollectionSchema[]; version: number; now: Date },
): { entry: MutationCacheEntry; candidate: AppGenome } | null;  // key match AND applyMutation accepts
```

The endpoint, the pipeline and the Mutation_Client all receive the cache as an injected argument (Requirement 9.11). `cache-files.ts` (server, `import.meta.glob`) and `bundled-cache.ts` (client) are the only modules that read `src/demo/cache/mutate/`. Tests use `FIXTURE_MUTATION_CACHE`: one schema-valid entry per distinct Genome_Content_Key of the Demo_Genomes and of the `FIXTURE_CACHE` birth genomes, each holding a `changeProp` proposal that `applyMutation` accepts.

### Record-cache extension (`scripts/record-cache.ts`)

After the existing birth loop, `main` runs `recordMutations`:

1. Read every file under the birth output directory with `fs` and `CacheEntrySchema` (never `cache-files.ts`, which needs Vite). For each Demo_Path_Request, find its entry with `lookupCache`. A missing entry is named in the report and makes the exit status non-zero (Requirement 9.5).
2. Build the nine Demo_Path_Genomes: the three `DEMO_GENOMES`, and each birth entry's genome stamped with `stamp(genome, { request, now: clock.now() })` (Requirement 9.3). Group them by `genomeContentKey`; each key is recorded once (Requirement 9.4).
3. For each key, call `runMutation` in-process with the `Anthropic_Adapter`, `cache: []`, a zero-Task Fitness_Summary, `nextVersion: 2`, and the Recording_Store_Schema (`DEMO_STORE_SCHEMA` plus the entry's `newCollection`). The call goes around the Mutation_Cache, the Rate_Limiter and every cap (Requirement 9.2).
4. A Mutated_Answer with origin `model` or `fallback-model` is written to `src/demo/cache/mutate/<genomeId>.json` with `recordedWith` (the model the adapter reported) and `recordedAt` (`clock.now()`), after a `MutationCacheEntrySchema` parse (Requirement 9.6). A No_Mutation_Answer leaves the existing file alone and makes the exit status non-zero (Requirement 9.7).
5. Report one line per Demo_Path_Genome: `<id> | <"demo genome" or the request> | <operator> | <model> | written/not written` (Requirement 9.8).

`RecordCacheDeps` gains `mutateOutDir` and keeps `ai`, `clock` and `print`, so the test drives both loops with a `FakeAiProvider` and temporary directories. Because only this script writes the directory, and only from model output, the Mutation_Cache is never hand-written (Requirement 9.9).

### Mutation_Client and Desktop Mutation_Source (`src/ai/`, `src/shell/evolution/`)

```ts
export interface MutationClient {
  requestMutation(input: {
    profileId: string; incumbent: AppGenome; fitness: FitnessSummary;
    collections: readonly CollectionSchema[]; nextVersion: number;
  }): Promise<MutationAnswer | TypedError | { kind: "failed" }>;
}
```

It sends the body with `INTERNAL_COLLECTIONS` filtered out, aborts at 50 s, validates the answer with `MutationAnswerSchema` or `TypedErrorSchema`, and treats anything else as failed. When the call fails or the status is not 200 and the Incumbent's Genome_Content_Key is in the bundled `mutations`, it runs `lookupMutationCache` with the Desktop Clock and answers `origin: "cache"` (Requirements 9.14, 9.15). `createDesktopMutationSource` adapts it to `MutationSource` and keeps the Typed_Error code or "none" so the live-ask Notification can name the outcome (Requirements 12.8, 12.9).

### Fitness_Recorder (`src/shell/evolution/fitness-recorder.ts`)

```ts
export interface FitnessRecorder {
  sink: (event: SinkEvent) => void;                            // the GenomeRenderer's Kit_Event_Sink (Req 4.1)
  windowEvent: (e: { action: "opened" | "closed"; genomeId: string; species: string; at: Date }) => void;
  dispatch: (input: EvolutionInput) => void;                   // Mutate now, stop, revive, lock, undo…
  state: () => EvolutionState;
  subscribe: (listener: (s: EvolutionState) => void) => () => void;
}
export function createFitnessRecorder(deps: {
  store: DataStore; profileId: string; clock: Clock; random: Random; t: Translate;
  source: MutationSource; initial: EvolutionState; onEffects: (effects: EvolutionEffect[]) => void;
}): FitnessRecorder;
```

After each input it computes `diffRecords(prev, next)` and applies the puts and removes to `specimens`, `tasks` and `selections` (Requirement 3.3). A failed write keeps the in-memory state and is retried on the next diff, so a slow IndexedDB never loses an event.

### Desktop wiring (edits to Specs 2 and 3)

- **Startup** (Requirements 3.1, 3.4, 3.5, 14.2): define `specimens`, `tasks`, `selections` beside `apps`/`unborn`; read the three Collections and the meta record into `fromRecords`; dispatch `addNewborn` for every Installed_App with no Specimen (Nickname `evolution.first-nickname`); dispatch a first `tick`. A 1 s scheduler dispatches `tick` when the minute of `clock.now()` changes.
- **Births** (Requirements 3.6, 3.7): the birth handler's `addApp` also dispatches `addNewborn`; the birth Undo's `removeApp` also dispatches `removeNewborn`.
- **Dock** (Requirement 3.8): tiles come from the Installed_Apps order, one per species with an Incumbent, opening `turnOf(species)` during a background Trial, both versions side by side during a Live_Trial (Requirement 13.8), and the Incumbent otherwise. A species that goes extinct loses its tile; a Revival brings it back (Requirements 14.3, 15.2).
- **Windows:** a `useEffect` over `state.windows` sends `opened`/`closed` App_Window_Events for app windows (Requirement 4.2). The `WindowFrame` gets the `MutateNowButton`, shown unavailable with a reason during a Trial, a pending ask, or the Forming_State (Requirements 12.1, 12.2), and the Survival_Reason from the latest Selection its genome survived (Requirement 11.10).
- **Effects** (`evolution-effects.ts`): `trialStarted` (live) plays Mitosis, opens the Candidate and dispatches `sideBySide`, then shows the `LiveTrialBanner` (Requirements 12.5–12.7); `trialStarted` (background) posts "vN is dividing into vM" with "One mutation: <Hypothesis>" and an Undo that dispatches `stopTrial` (Requirement 10.10); `turnChanged` focuses the Turn window and sets `inert` on the other (Requirements 13.1, 13.2); `selected` (live) shows the `EarlyResultCard` and closes the Fossil's window with `animateExtinction` (Requirements 13.4, 13.5); `selected` (background) posts the Selection Notification with Undo (Requirement 11.8); `extinct` closes the species' windows with `animateExtinction` and posts "<App_Title> vN went extinct" with Undo → `revive` (Requirements 14.4, 14.5); `revived` posts with Undo → `restore` (Requirement 15.5); `mutationDiscarded` or a failed live ask posts the outcome's title and reason (Requirements 12.8, 12.9).
- **Evolution_Lab:** the Dock's `evolution-lab` and `fossil-record` tiles both open the window id `evolution-lab`. The Desktop renders `EvolutionLab` for that id instead of the placeholder body, and the `fossil-record` tile also passes `scrollTo: "fossils"` (Requirements 16.1, 16.3). The window manager is unchanged.
- **Top_Bar:** `TopBar` gains an optional `timeRecovered` label from `formatTimeRecovered(timeRecovered(state, { since: weekStart }), narrow, t)`, hidden when the value is 0 (Requirements 18.4, 18.7).

### Evolution_Lab (`src/shell/evolution-lab/`)

`lab-model.ts` is a pure function `buildLabModel(state, { species, installedOrder, t, now })` returning everything the components draw, so the layout is tested as data:

- `plate`: `PLATE <Roman(index + 1)> · THE <APP_TITLE> FAMILY` with the species' place in the Installed_Apps; `counts`: "3 alive · 2 fossils · 1 unborn" (alive includes on-trial versions; the text is the `lab.counts` key) (Requirement 16.4).
- `tree`: one node per Specimen (`vN · <Nickname>`, `Gen N · <status>[ · day D/T] · <median steps> steps`), column = `gen − min gen`, row = order of Specimen_Number within the column; edges from each parent. Hybrid nodes simply have two incoming edges (Requirements 17.1–17.3).
- `card`: the Specimen_Card rows for the selected node (Requirements 17.5–17.11).
- `dividing`: present while the Family has a Trial (Requirement 17.12).

Components follow `design-language.md`'s museum layer: the paper background with a 32 px grid drawn by a `background-image` of two `linear-gradient`s over `--clay-color-border` (no hex); thin ink borders; 4 px corners on specimen cards; dashed `fossil`-colored Fossil cards with `muted`/`ink` labels; mono capitals for labels; the italic display serif for "I think" and the Latin_Name (Requirement 16.6). Font sizes come only from the scale (12–60), and spacing is in multiples of 4 px. Below 640 px of Work_Area width a single column stacks Family_Tree, Dividing_Panel, Specimen_Card, Fossil_Record and Unborn_Species_List (Requirement 16.7). The family picker is a native `<select>` labeled from `en.json` (Requirement 16.5). "Let it compete" folds the Dividing_Panel locally (UI state only, Requirement 17.13); "Stop the mutation" dispatches `stopTrial` (Requirement 17.14). The Unborn_Species_List reads the `unborn` Collection through the store and its Closest_Request button calls the Desktop's Request_Handler with `source: "suggestion"` (Requirement 18.3).

## Data Models

### Evolution_State

```ts
export type SpecimenStatus = "alive" | "on trial" | "fossil" | "extinct";
export type TrialMode = "real-use" | "pilot" | "live" | "compressed";

export interface Specimen {
  id: string;                     // = genome.id
  species: string;
  genome: AppGenome;              // locked list edits rewrite this field in place
  status: SpecimenStatus;
  number: number;                 // Specimen_Number, shown "Nº 0042"
  version: number;                // Version_Number
  nickname: string;               // ≤ 24 chars
  enteredAt: string;              // ISO; extinction counts from here or the last Task
  incumbentSince: string | null;  // set when it becomes alive
  askFrom: string | null;         // background-ask counting starts here
  askAfter: number;               // ended Tasks since askFrom before the next ask
  trial?: Trial;                  // on the Candidate while it is on trial
  cause?: CauseOfDeath;           // Fossils only
  diedAt?: string;                // set when it stops being the living version; cleared/restored by revive, restore, Selection Undo
}
export interface Trial { id: string; mode: TrialMode; incumbentId: string; candidateId: string; startedAt: string; hypothesis: string }
export type CauseOfDeath =
  | { kind: "lost"; sentence: string }                 // lost a Selection
  | { kind: "stopped"; sentence: string }              // "Stop the mutation" or the Undo of a background Trial
  | { kind: "replaced"; by: string; sentence: string } // a Revival replaced it
  | { kind: "extinct"; days: number; sentence: string };

export interface TaskRecord {
  id: string; genomeId: string; species: string;
  startedAt: string; durationMs: number; steps: number;
  outcome: "finished" | "abandoned"; undos: number; reopened: boolean; searched: boolean;
  trialId: string | null;
}
export interface OpenTask { genomeId: string; species: string; startedAt: string; lastEventAt: string; steps: number; undos: number; searched: boolean; trialId: string | null }

export interface Selection {
  id: string; species: string; mode: TrialMode; at: string;
  incumbentId: string; candidateId: string; survivorId: string; fossilId: string;
  incumbentSummary: FitnessSummary; candidateSummary: FitnessSummary;
  fitnessMode: FitnessMode;       // "focused" unless a caller passes free
  reason: { metric: "steps" | "time" | "abandoned" | "regret" | "kept" | "untested" | "too-few"; survivor: number; other: number };
  sentence: string;               // the Survival_Sentence
}

export interface EvolutionState {
  specimens: readonly Specimen[];
  tasks: readonly TaskRecord[];
  openTasks: Readonly<Record<string, OpenTask>>;            // by genome id; memory only
  selections: readonly Selection[];
  pilotMode: boolean;
  nextSpecimenNumber: number;
  lastClosed: Readonly<Record<string, { genomeId: string; at: string }>>; // by species; memory only
  pendingAsk: Readonly<Record<string, TrialMode>>;          // by species; memory only
}
```

Derived, never stored: the Incumbent (`status === "alive"`), running Trials (`trial` on an `on trial` Specimen), Living_Specimens and Fossils, the Lineage_Graph.

### Inputs and effects

```ts
export type EvolutionInput =
  | { kind: "kit"; type: "taskStarted" | "step" | "taskFinished" | "abandoned" | "undo" | "search"; genomeId: string; at: Date }
  | { kind: "window"; action: "opened" | "closed"; genomeId: string; species: string; at: Date }
  | { kind: "tick"; at: Date }
  | { kind: "addNewborn"; genome: AppGenome; nickname: string; at: Date }
  | { kind: "removeNewborn"; genomeId: string }
  | { kind: "requestMutation"; species: string; mode: "live" }
  | { kind: "mutationAnswered"; species: string; mode: TrialMode; proposal: MutationProposal | null; why?: NoProposalWhy }
  | { kind: "stopTrial"; species: string; at: Date }
  | { kind: "revive"; genomeId: string; at: Date }
  | { kind: "revert"; species: string; at: Date }
  | { kind: "undoSelection"; selectionId: string; at: Date }   // `at` resets askFrom; see Selection Undo
  | { kind: "restore"; token: UndoToken }
  | { kind: "lockGene" | "unlockGene"; genomeId: string; path: string }
  | { kind: "setPilotMode"; on: boolean };

export type EvolutionEffect =
  | { kind: "askMutation"; species: string; mode: TrialMode; incumbent: AppGenome; fitness: FitnessSummary; nextVersion: number }
  | { kind: "trialStarted"; trial: Trial; fromVersion: number; toVersion: number }
  | { kind: "mutationDiscarded"; species: string; mode: TrialMode; reason: DiscardReason | NoProposalWhy }
  | { kind: "turnChanged"; species: string; genomeId: string }
  | { kind: "selected"; selection: Selection; token: UndoToken }
  | { kind: "extinct"; species: string; formerIncumbentId: string; days: number; token: UndoToken }
  | { kind: "revived"; genomeId: string; token: UndoToken }
  | { kind: "trialStopped"; species: string; candidateId: string };
```

The core's `kit` input lists the six event names itself, because the core may not import `src/kit/types.ts`. The Fitness_Recorder maps a `SinkEvent` to it one to one.

### Store records

| Collection | Record | Fields (`CollectionSchema.fields`) |
|---|---|---|
| `specimens` | one per Specimen, `id = genome id` | `kind`, `species`, `genome`, `status`, `number`, `version`, `nickname`, `enteredAt`, `incumbentSince`, `askFrom`, `askAfter`, `trial`, `cause`, `diedAt` |
| `specimens` | one meta record, `id = "evolution-meta"`, `kind: "meta"` | `pilotMode`, `nextSpecimenNumber` |
| `tasks` | one per Task_Record | the `TaskRecord` fields |
| `selections` | one per Selection | the `Selection` fields |

The `specimens` record schema is a Zod discriminated union on `kind` (`"specimen" | "meta"`). Requirement 3.2 fixes the Internal_Collections at five, so Pilot_Mode and the Specimen_Number counter live in one reserved record rather than a sixth Collection. `fromRecords` parses every record with its strict schema and skips any that fail, so one corrupt record never blocks the Desktop. Open Tasks, `lastClosed` and `pendingAsk` are memory only: on reload, the renderer's unmount has already emitted `abandoned` for any Task left open in a closed window.

### Mutation wire, answer and cache files

```ts
// pages/api/_mutate/model-proposal-schema.ts
const WireBlock = z.strictObject({ id: z.string(), type: z.enum(KIT_TYPES), propsJson: z.string(),
  reads: z.string().exactOptional(), writes: z.string().exactOptional() });
export const ModelProposalSchema = z.strictObject({
  operator: z.discriminatedUnion("op", [
    z.strictObject({ op: z.literal("addBlock"), at: z.int(), block: WireBlock }),
    z.strictObject({ op: z.literal("removeBlock"), blockId: z.string() }),
    z.strictObject({ op: z.literal("moveBlock"), blockId: z.string(), to: z.int() }),
    z.strictObject({ op: z.literal("changeProp"), blockId: z.string(), key: z.string(), valueJson: z.string().exactOptional() }),
    z.strictObject({ op: z.literal("swapType"), blockId: z.string(), type: z.enum(KIT_TYPES), propsJson: z.string() }),
    z.strictObject({ op: z.literal("mergeBlocks"), blockIds: z.array(z.string()), block: WireBlock }),
    z.strictObject({ op: z.literal("splitBlock"), blockId: z.string(), blocks: z.array(WireBlock) }),
  ]),
  hypothesis: z.string(),
  nickname: z.string(),
});
export const MODEL_PROPOSAL_JSON_SCHEMA = z.toJSONSchema(ModelProposalSchema);   // Requirement 8.1
export function toProposal(wire: ModelProposal): { ok: true; proposal: MutationProposal } | { ok: false; errors: string[] };

// pages/api/_mutate/mutation-answer.ts
export const MutatedAnswerSchema = z.strictObject({
  kind: z.literal("mutated"),
  proposal: MutationProposalSchema,           // operator, Hypothesis, Nickname
  candidate: AppGenomeSchema,
  origin: z.enum(["model", "fallback-model", "cache"]),
});
export const NoMutationAnswerSchema = z.strictObject({ kind: z.literal("none") });
export const MutationAnswerSchema = z.discriminatedUnion("kind", [MutatedAnswerSchema, NoMutationAnswerSchema]);
```

The validation registry gains one entry, appended after the existing ones so no path changes its schema (Requirement 9.10):

```
{ pattern: "src/demo/cache/mutate/**", schemaName: "mutation-cache-entry", schema: MutationCacheEntrySchema }
```

It does not overlap `src/demo/cache/birth/**` or `src/demo/genomes/**`. `BuiltInSchemaName` gains `"mutation-cache-entry"`.

### I18n catalog growth (`src/i18n/en.json`)

New keys follow the flat dotted convention. Biology words come from `voice.md`, and humor appears only on extinctions and fossils (Requirements 19.3, 19.4):

| Key | English |
|---|---|
| `evolution.first-nickname` | First draft |
| `evolution.mutate-now` / `.mutate-now.busy` / `.mutate-now.forming` | Mutate now / Already dividing. / Still forming. |
| `evolution.mutate-now.waiting` | Looking for one small change… |
| `evolution.dividing.title` | v{from} is dividing into v{to} |
| `evolution.dividing.reason` | One mutation: {hypothesis} |
| `evolution.live.banner` | Try both. I'll keep the one that gets you out faster. |
| `evolution.live.next-turn` | Your next task goes to the other one. |
| `evolution.live.meter` | Task {n} of 3 · {time} · {steps} steps · {regrets} regrets |
| `evolution.early-result.label` | Early result (3 tasks each) |
| `evolution.survived.steps` / `.time` / `.abandoned` / `.regret` | This version survived: {survivor} steps instead of {other}. (and the matching wording per metric) |
| `evolution.survived.kept` / `.untested` / `.too-few` | This version stayed: the new one wasn't better. / This version stayed: the new one was never tried. / This version stayed: the new one had too few tasks to judge. |
| `evolution.selection.title` | v{version} survived |
| `evolution.extinct.title` / `.reason` | {app} v{version} went extinct / No one opened it for {days} days. Natural selection was not kind. It rests in the fossil record. |
| `evolution.cause.lost` / `.stopped` / `.replaced` / `.extinct` | Lost to v{other}: {sentence} / You stopped this mutation. / Stepped aside when v{other} came back. / {days} days without use. |
| `evolution.revived.title` / `.reason` | v{version} is back / You brought it back from the fossil record. |
| `evolution.no-mutation.title` / `.reason` | No mutation this time / I couldn't find a small change worth trying. Try again later. |
| `evolution.error.<code>.title` / `.reason` | for each Typed_Error code; `daily_cap_reached` and `cache_only` add "The demo apps and the suggested apps can still mutate." |
| `evolution.lock.title` / `.reason` | Gene locked / {path} will never mutate. Undo anytime. |
| `lab.title`, `lab.plate`, `lab.counts`, `lab.i-think`, `lab.legend.*`, `lab.family-picker` | Evolution lab, PLATE {n} · THE {family} FAMILY, … |
| `lab.card.*` | SPECIMEN Nº, ALIVE · DOMINANT, Born, Parent, First of its species, Habitat, Every environment, You asked, Why it survived, Fitness = how fast you finish. Measured over {n} uses., Steps to finish, Time to finish, Left halfway, Genome, Lock a gene, Revert to v{n}, Revive |
| `lab.dividing.*` | NOW DIVIDING, TRIAL DAY {d} OF {total}, {a} of {b} tasks, Let it compete, Stop the mutation |
| `lab.fossils.empty` | No fossils yet. Everything you grew is still alive. |
| `lab.unborn.*` | the Unborn_Species_List heading and empty line |
| `topbar.time-recovered` / `.short` / `.seconds` | ClayOS gave you back ~{n} min this week (estimate) / ~{n} min back (estimate) / ClayOS gave you back ~{n} s this week (estimate) |

The mockup's "Taps to log an expense" becomes "Steps to finish", following the requirements' decision to say "steps". Spanish stays absent (Spec 8).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

This spec has exactly seven property-shaped acceptance criteria, fixed by the requirements at 6.9, 6.10, 11.5, 11.6, 15.6, 14.7 and 18.5. Every other criterion is a fixed-shape endpoint behavior, a wiring step, a UI state, a boundary or a review item, and is covered by example tests or review. After the prework the seven stay separate. Properties 1 and 2 share generators but check different rules: validity, and locks. Property 4 follows from Property 3 plus the formula, but it states the anti-hiding guarantee directly with a targeted generator, as the requirements ask. Properties 5 and 6 drive the same engine scripts but check different invariants.

### Property 1: Every mutation result is a valid genome or is discarded

*For any* valid App_Genome as Incumbent, *any* Store_Schema, *any* Version_Number and *any* Mutation_Proposal of any of the seven Mutation_Operators with any arguments (including unknown block ids, out-of-range positions, `custom` blocks, duplicate ids and block counts outside 1 to 12), `applyMutation` returns either `discarded` with a reason, or a Candidate that passes `parseAppGenome`, is a Bindable_Genome for that Store_Schema with no New_Collection, has pairwise distinct block ids, carries the Mutation_Stamping (`gen` = Incumbent `gen` + 1, `parents` = [Incumbent `id`], `id` = `<species>-v<version>`), and keeps the Incumbent's `species`, `purpose`, `request`, `environments`, `end` and `locked` unchanged.

**Validates: Requirements 6.9**

### Property 2: No accepted mutation changes a locked path

*For any* valid App_Genome with *any* `locked` list (paths drawn from its lockable paths, paths naming absent blocks or keys, and arbitrary strings), *any* Store_Schema and *any* Mutation_Proposal, whenever `applyMutation` returns a Candidate, the value at every path in the Incumbent's `locked` list is deep-equal in the Incumbent and the Candidate, including the case where it is absent from both, and the blocks named by the locked paths keep their relative order.

**Validates: Requirements 6.10**

### Property 3: Selection keeps the lower score, and ties keep the Incumbent

*For any* pair of Task_Record sets for an Incumbent and a Candidate (either set possibly empty), the Selection keeps the Candidate as the Incumbent exactly when both sets are non-empty and the Candidate's Fitness_Score is strictly lower than the Incumbent's; in every other case, including equal scores and an empty set on either side, the Incumbent survives.

**Validates: Requirements 11.5**

### Property 4: A faster version with more regret can lose

*For any* pair of non-empty Task_Record sets in which the Candidate's median duration is lower than the Incumbent's and `regretPenalty × (Candidate regret rate − Incumbent regret rate)` exceeds the Candidate's advantage in the duration, steps and abandon terms of the Fitness_Formula, the Selection keeps the Incumbent and makes the Candidate a Fossil.

**Validates: Requirements 11.6**

### Property 5: The lineage is acyclic and every parent exists

*For any* starting Population and *any* sequence of births, birth Undos, accepted mutations, Selections, Selection Undos, stopped Trials, Extinctions, Revivals, Reverts and restores run through `evolve`, after every step the Lineage_Graph of the Population has no cycle, and every id named in the `parents` of each Specimen's genome is the id of a Specimen in the Population.

**Validates: Requirements 15.6**

### Property 6: Extinction never deletes

*For any* Evolution_State and *any* sequence of ticks that cause Extinctions, Revivals, Reverts and restores of their Undo tokens, the number of Living_Specimens plus the number of Fossils after each step equals that number before the step, and every Specimen present before a step is present after it with the same genome.

**Validates: Requirements 14.7**

### Property 7: Time recovered is never negative and never grows without a Selection

*For any* sequence of engine inputs (Task events, ticks, accepted mutations, Selections, Selection Undos, Extinctions and Revivals), `timeRecovered(state)` is at least 0 after every step, and it differs from its value before the step only when the step is a Selection, a Selection Undo, or the end of a finished Task of a Selection's survivor that started after that Selection.

**Validates: Requirements 18.5**

## Error Handling

ClayOS treats a bad proposal, a failed call or an unused app as a normal event. It never shows raw model text or a stack trace, and it always offers Undo where it changed something.

- **Bad proposals.** Every path to a Candidate goes through `applyMutation`, which returns `discarded` with a `DiscardReason` instead of throwing. In the pipeline a discard triggers the one repair call, then the cache, then a No_Mutation_Answer. In the engine a discard becomes `mutationDiscarded`. A background discard is dropped silently (`genome-format.md`), and a live one posts `evolution.no-mutation.*` (Requirement 12.8).
- **Endpoint input and limits.** `method_not_allowed` 405, `too_large` 413 before parsing, `invalid_input` 400, `rate_limited` 429 with `Retry-After`, `daily_cap_reached` 429, `cache_only` 503. Each body has a `code` and a friendly message, goes through `redact`, and never echoes the genome (Requirements 7.1–7.16).
- **Provider failures.** The Spec 3 adapter maps SDK errors to Provider_Failures. `transient` failures try the Fallback_Model inside the adapter. `auth`/`spend_limit` failures put the instance in Cache_Only_Mode until the end of the UTC day (Requirement 8.11). The pipeline then answers from an accepted cache entry or with a No_Mutation_Answer. A timeout at 45 s does the same (Requirement 8.9).
- **Client failures.** A network error, an abort at 50 s, a non-200 status or an answer that fails its schema becomes `{ kind: "failed" }` or the Typed_Error. A bundled cache entry the local `applyMutation` accepts answers instead when the Genome_Content_Key matches (Requirement 9.14). The live Notification names the outcome, and for `daily_cap_reached`/`cache_only` it says the demo and suggested apps can still mutate (Requirement 12.9).
- **Late answers.** If a proposal arrives after the species has started a Trial, gone extinct, or had its Incumbent replaced, the engine re-runs `applyMutation` on the current Incumbent. If the species has a Trial or no Incumbent it drops the answer, so a stale proposal never starts a second Trial (Requirement 10.2).
- **Store failures.** A failed `put`/`remove` keeps the in-memory Evolution_State and is retried on the next diff. A record that fails its schema on load is skipped. Evolution keeps working in memory when the store is the in-memory fallback of Spec 2.
- **Record-cache failures.** A missing birth entry, a No_Mutation_Answer, a schema failure or a write error is named in the report, leaves the existing file untouched, and makes the exit status non-zero. An empty `ANTHROPIC_API_KEY` exits before any request, as today (Requirements 9.5, 9.7).
- **Secrets and privacy.** The Mutation_Request carries only the genome, aggregated numbers and the Store_Schema: no Task_Record, store record, IP or Internal_Collection, and the profile id is used only for counting, never sent to the model (Requirement 8.2). Log lines carry endpoint, outcome, origin, model and duration only.

## Testing Strategy

Tests live next to the code as `*.test.ts`/`*.test.tsx` and `*.prop.test.ts` (`structure.md`) and run with `npm test` (`vitest run`). No test calls the Anthropic API: server tests use the Spec 3 `FakeAiProvider`, engine tests use `FakeMutationSource`, and no test reads `src/demo/cache/mutate/` (fixtures come from `FIXTURE_MUTATION_CACHE`, Requirement 9.11). Each behavior is tested in one place. The seven properties are not repeated as examples, and the examples below pin exact semantics or wiring that the properties do not check.

### Property-based tests (fast-check, ≥ 100 runs each)

Each property is one fast-check test with `{ numRuns: 100 }` or more, tagged `// Feature: clayos-evolution, Property {n}: {property text}`. Shared generators live in `src/core/evolution/testing/arbitraries.ts`. They build on the Spec 1 `arbAppGenome`, `arbKitBlock`, `arbBlock`, `arbProps` and `arbCollectionSchema`, and add `arbProposal(genome)` (half the time naming real block ids and in-range positions, so accepted Candidates are common, otherwise arbitrary), `arbLockedGenome`, `arbTaskRecordPair` and `arbEngineScript` (input sequences on a scripted Clock, with a `FakeMutationSource` that answers from `arbProposal`).

| Property | File | What is generated | What is asserted |
|---|---|---|---|
| 1 | `src/core/evolution/mutation-apply.prop.test.ts` | genome, Store_Schema built so the genome's own bindings exist (plus random extras), version, proposal of any operator | `discarded`, or Candidate parses, is bindable, has distinct ids, stamped fields, preserved fields |
| 2 | `src/core/evolution/locked.prop.test.ts` | genome with a `locked` list from `lockablePaths` ∪ absent paths ∪ random strings, proposal | for accepted Candidates, `valueAt` deep-equal on every locked path and `lockedOrderChanged` false |
| 3 | `src/core/evolution/selection.prop.test.ts` | two Task_Record sets, either possibly empty, including equal-score pairs | survivor = Candidate iff both scored and Candidate score < Incumbent score |
| 4 | `src/core/evolution/selection.prop.test.ts` | pairs built to satisfy the condition: Candidate faster, extra regret rate × `regretPenalty` > its other-term advantage | Incumbent kept, Candidate a Fossil |
| 5 | `src/core/evolution/lineage.prop.test.ts` | `arbEngineScript` with births, birth Undos, mutations, Selections, Undos, stops, ticks, Revivals, Reverts, restores | after each step: acyclic, every `parents` id in the Population |
| 6 | `src/core/evolution/extinction.prop.test.ts` | a state with several species, scripts of long ticks, Revivals, Reverts, restores | living + fossils constant; same ids and genomes before and after each step |
| 7 | `src/core/evolution/time-recovered.prop.test.ts` | `arbEngineScript` with Tasks around Selections and Undos | ≥ 0 after every step; changes only on the allowed step kinds |

### Example and integration tests (a few per surface)

- **Operators** (`mutation-apply.test.ts`): one example per operator on `spending-v1` checking the exact block list (Requirements 6.2–6.8); one example per `DiscardReason`, including a `moveBlock` that reorders two locked blocks, a `removeBlock` of the only writer and a `mergeBlocks` of two blocks reading different collections as `lost-binding`, and an Incumbent `custom` block that is preserved while a newly added one is `custom-type` (6.11); stamping values for version 3 (6.12); `swapType` keeps `id`/`reads`/`writes`.
- **Fitness** (`fitness.test.ts`): the mockup numbers give scores 22 and 9 (5.2); `free` mode drops the duration term and a one-in-five regret Task adds 12 (5.7); a hand-computed summary over four records (5.1); empty set gives no score (5.5); `[1, 2, 3, 10]` has median 2.5 (5.6); an injected config changes the score (5.3).
- **Tasks** (`tasks.test.ts`): one scripted sequence through open, step, undo, search and finish (4.3–4.8); idle abandon at 9:59 vs 10:00 (4.9); Reopen at 1:59 vs 2:01 (4.10); ignored events with no open Task (4.11); Trial tagging (4.12).
- **Trials and Selection** (`trials.test.ts`, `selection.test.ts`): thresholds 20/5/5 by mode and Pilot_Mode (10.3–10.5); a `null` answer backs off by one threshold and `askAfter` returns to the threshold after a Trial (10.9); Turn order (10.8); day-limited windows, including a real-use day limit with 4 Tasks on one side keeping the Incumbent (10.7); Survival_Sentence metric choice and wording, with `untested` winning over `too-few` for a version with 0 Tasks (11.7); Selection Undo swaps back for the latest Selection and is a no-op for an older one or with a running Trial (11.9).
- **Extinction, revival, lineage, names** (`extinction.test.ts`, `lineage.test.ts`, `latin-name.test.ts`): the 14-day boundary and the window counted from `enteredAt` (14.1); revive with and without an Incumbent (15.1, 15.3); revert (17.10); birth Undo with a descendant (3.7); a two-parent node (15.7); distinct ids after a lost Trial and a revert (15.8); "Pecunia celeris" for `spending` v2 and the same name on repeat calls (17.15).
- **Engine and loop** (`engine.test.ts`, `loop.test.ts`): `evolve` leaves its input state unchanged (2.4); `runScript` twice on one script gives equal states (2.5); proposals arrive only through the injected source (2.3).
- **Records and time recovered** (`records.test.ts`, `time-recovered.test.ts`): `toRecords` → `fromRecords` returns the state for a fixture holding every record kind, and a corrupt record is skipped (3.3, 3.4); a hand-computed Weekly_Time_Recovered with `since`, a Selection the Incumbent wins adding nothing, and a survivor kept by a later Incumbent-win, `too-few` or free-mode Selection still crediting its later Tasks, an interval cut by a Selection with a different survivor and by a revert, and Trial-window Tasks not counted (18.4).
- **Endpoint and guards** (`handle-mutate.test.ts`, `guards.test.ts`): 405; 413 at 32 769 bytes before parsing; strict-schema 400s; the demo cache answers under exhausted usage with a throwing provider and no counter change (7.6, 7.7, 9.12); shared IP limit after 10 births and 10 mutations (7.8, 7.9); own-profile caps counted apart (7.10, 7.11); demo ceiling shared (7.12, 7.13); Cache_Only_Mode with and without a cache hit (7.14, 9.13); AI_Requests_Today (7.15); the body and log lines contain no key (7.16, through the existing Spec 3 secret property's sink).
- **Pipeline** (`mutation-pipeline.test.ts`): an accepted proposal (8.4); invalid JSON, schema failure and discard each trigger one repair with the reason (8.5); a failed repair falls to an accepted cache entry, else none (8.6); at most two calls (8.7); a 201-character Hypothesis and a 25-character Nickname are invalid (8.8); the 45 s budget on a scripted clock (8.9); the context holds only genome, fitness and collections (8.2); `MUTATION_FIXED_PROMPT` is identical across two builds of the context (8.3); `auth` enters Cache_Only_Mode (8.11).
- **Record-cache** (`scripts/record-cache.test.ts`, extended): with a `FakeAiProvider` and temporary directories, nine Demo_Path_Genomes with two sharing a key produce one entry per key with `recordedWith`/`recordedAt` (9.1–9.4, 9.6); a missing birth entry and a No_Mutation_Answer each exit non-zero and leave the files untouched (9.5, 9.7); the report lines (9.8); the empty-key early exit is unchanged.
- **Validation registry** (`scripts/validation-registry.test.ts`, extended): `src/demo/cache/mutate/x.json` routes to `mutation-cache-entry`, and existing paths keep their schemas (9.10).
- **Mutation_Client** (`src/ai/mutation-client.test.ts`): the body excludes Internal_Collections (3.2); the answer is validated; a failed call on a demo key answers from the bundled cache with the Desktop Clock (9.14).
- **Shell** (jsdom, `FakeMutationSource`, in-memory store): Desktop boot defines the collections, adds First draft Specimens and loads saved state (3.1, 3.4, 3.5); the renderer's sink is the recorder (4.1); the Dock shows one tile per species with an Incumbent (3.8); "Mutate now" through Mitosis (motion calls stubbed), side-by-side windows, the banner, the inert non-Turn window, three Tasks each and the Early_Result_Card with its label and Undo (12.1–12.7, 13.1–13.6); a failed live ask posts the outcome's reason (12.8, 12.9); Reduced_Motion uses the fade (12.6); an extinction removes the tile and posts its Notification, and the Undo revives it (14.3–14.5).
- **Evolution_Lab** (`lab-model.test.ts`, `EvolutionLab.test.tsx`): plate label, Roman numeral and counts line for the mockup's Family (16.4); tree columns by `gen` and edges from parents (17.1–17.3); the Specimen_Card rows, "Why it survived" and the genome JSON as plain text (17.5–17.7, 19.2); "Lock a gene" lists `lockablePaths` and posts an Undo (17.8, 17.9); Revive and Revert controls (17.10, 17.11); the Dividing_Panel's progress line, fold and stop (17.12–17.14); the Fossil_Record order and empty line (18.1, 18.2); the Unborn_Species_List button sends a `suggestion` Request_Event (18.3); one column below 640 px (16.7); the family picker (16.5).
- **Top_Bar** (`time-recovered.test.ts` in `shell/topbar`): hidden at 0; 59 s shows seconds and 60 s shows "~1 min"; the short form below 640 px (18.4, 18.7).
- **Catalog and accessibility** (`en.test.ts`, extended): every new key exists, and every Typed_Error code plus the No_Mutation_Answer has a title and a reason (19.1, 19.3). Accessible-name queries in the shell tests cover "Mutate now", the lab controls and the Revive buttons (19.6).
- **Smoke:** `npm run validate` keeps the core boundary and determinism scans, the cursor scan, the contrast checks and the new registry entry green (2.1, 2.2, 19.5). The kit gallery and the mockup review cover the museum styling (16.6, 19.4, 19.5).

### Why only seven properties

Applying an operator, deciding a Selection, keeping the Lineage_Graph whole, never deleting a Specimen, and keeping Time_Recovered honest each hold over a large input space: every genome, lock list, proposal, Task_Record pair and input sequence. Generated cases find the broken branch there that a hand-written example misses. Everything else is endpoint logic of fixed shape (already proven in Spec 3 with the same helpers), wiring, UI state or configuration, best pinned by a few examples with a `FakeAiProvider` or `FakeMutationSource`. Adding properties there would repeat those examples without exploring a larger space, so none are added, as the requirements direct.

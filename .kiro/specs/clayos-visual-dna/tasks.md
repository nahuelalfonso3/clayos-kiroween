# Implementation Plan: ClayOS Visual DNA

## Overview

This plan gives ClayOS its complete Visual DNA, in the order that keeps the suite green and gets the third wow moment working early. It starts with the pure core in `src/core/visual/`: the genes, the bounds and the Font_Catalog, the Gene_Changes, the one Visual_Acceptance gate with Visual_Stamping, the Look_Detector and the Visual_Lineage reducer with its records. Properties 1 and 2 are written right after the gate and the detector exist, so all three candidate paths are covered from the start. The server side follows: the `_visual` schemas and the Visual_Cache lookup, the prompt, the Visual_Pipeline and `POST /api/visual`. Then the Record_Only_Flag and the visual recorder in `scripts/record-cache.ts`, the Visual_Client, the shell pieces (theme scope, fonts, shipped generations, Fitness_Recorder methods, strings and the LookHost with Property 3), and the Visual_DNA_Window wired into the Dock, the Evolution_Lab and the Desktop. After the final code checkpoint, the demo-keeper agent learns to check the Visual_Cache, and the last task records the real Visual_Cache_Entry, once, with the key and the network, without touching the birth and mutation files.

All code is TypeScript with `strict: true`. The three property tests use fast-check with `numRuns` of at least 100, live in `*.prop.test.ts` files next to the code, and carry the tag `// Feature: clayos-visual-dna, Property {n}: {property text}`. Core tests run in the default `node` environment, which also shows the core needs no browser globals (Requirements 6.1, 12.1). Shell and component tests run in jsdom, opted in per file with `// @vitest-environment jsdom`. Every test uses the Spec 3 `FakeAiProvider` and `FIXTURE_VISUAL_CACHE` (or fixture bundled entries); no test calls the Anthropic API, reads `.env`, or reads a file under `src/demo/cache/visual/`.

A few small points fixed here because the existing code needs them:

- **i18n keys follow `KEY_PATTERN`** in `src/i18n/en.test.ts` (`^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$`), which allows no underscore and no capital. Typed_Error codes become hyphenated keys (`visual.error.daily-cap-reached.title`, `visual.error.cache-only.reason`), and camelCase gene tiles become hyphenated keys (`visual.gene.on-accent`, `visual.gene.life-soft`, `visual.gene.accent-soft`).
- **Test files under `src/pages/`** live inside the `_visual/` folder, so Astro never routes them.
- **A visual mutation is a `mutation` in the Usage_Store.** `handleVisual` calls `checkModelBound({ kind: "mutation" })` and `recordModelBound(..., "mutation")`, so `ModelBoundKind` and the guard modules do not change.

## Tasks

- [ ] 1. Lay the core foundations
  - [ ] 1.1 Implement `src/core/visual/genes.ts` and `src/core/visual/gene-bounds.ts`
    - `src/core/visual/contrast.ts`: export the existing `relativeLuminance` (no behavior change)
    - `genes.ts`: `GENE_PATHS` (the 20 Gene_Paths of the design, no cursor gene), `GenePath`, `GeneValue`, `geneValue`, `isLockedGene` (equal to a Locked_Path or prefixed by one plus a dot), `lockGene`, `unlockGene` (replaces a wider entry in place by the other genes it covered; entries that name no gene are kept) and `GENE_TILES` (12 color tiles, then `type`, `corners`, `motion`)
    - `gene-bounds.ts`: `FONT_CATALOG` (the seven families with their roles), `VISUAL_GENE_BOUNDS` and `checkBounds(genome)` returning every out-of-bounds Gene_Path in `GENE_PATHS` order; any catalog family is valid for any font gene. This is the only module holding the Font_Catalog and the Visual_Gene_Bounds
    - Export both from `src/core/visual/index.ts`; each file imports only `zod` and `src/core/`
    - _Requirements: 5.2, 5.4, 5.7, 5.8, 6.1, 15.5_

  - [ ] 1.2 Grow the Internal_Collections
    - `src/core/genome/bindable.ts`: `INTERNAL_COLLECTIONS` becomes `["apps", "unborn", "specimens", "tasks", "selections", "visuals", "look-signals"]`, so `isBindableGenome` refuses both new Collections and the Birth_Client and Mutation_Client, which already filter with this list, never send them
    - The existing Spec 3 and Spec 4 tests stay green unchanged
    - _Requirements: 2.2_

  - [ ] 1.3 Implement `src/core/visual/gene-changes.ts`
    - `GeneChangeSchema` (`path` in `GENE_PATHS`, `value` string or number), `VisualModelOutputSchema` (1 to 20 changes with unique paths, `name` as `shortName(24)`, `reason` as `oneSentence(200)` from `src/core/evolution/text-rules.ts`) and their types
    - `applyGeneChanges(current, changes)` returns a deep copy with each change written at its Gene_Path, typed `unknown`, and never validates
    - Export from `src/core/visual/index.ts`
    - _Requirements: 5.9, 8.4, 15.5_

  - [ ] 1.4 Write example tests for genes, bounds, Gene_Changes and the Internal_Collections
    - `src/core/visual/genes.test.ts`: `isLockedGene` matches a path and a dotted prefix but not a sibling (`colors` covers `colors.ink`, `type.s` covers nothing); `lockGene` keeps the order of other entries and adds nothing for an already locked gene; `unlockGene(["type", "shape.radius"], "type.scale")` gives `["type.display", "type.ui", "type.mono", "shape.radius"]`; `GENE_PATHS` holds 20 paths and no cursor gene
    - `src/core/visual/gene-bounds.test.ts`: `checkBounds` flags a radius of 999, a radius of 3.5, a scale of 1.6, a duration of 601 and an off-catalog font, and passes every Shipped_Generation in `genomes/visual/`
    - `src/core/visual/gene-changes.test.ts`: `applyGeneChanges` writes each change at its path, leaves the input unchanged and returns a number where a color belongs without throwing; `VisualModelOutputSchema` rejects 0 and 21 changes, a duplicate path, a 25-character name and a 201-character reason
    - `src/core/genome/bindable.test.ts` (extended): `INTERNAL_COLLECTIONS` holds `visuals` and `look-signals`, and a genome reading either is not bindable
    - _Requirements: 2.2, 5.4, 5.7, 5.8, 15.5_

- [ ] 2. Build the gate, the stamping and the Look_Detector
  - [ ] 2.1 Implement `src/core/visual/acceptance.ts` and `src/core/visual/stamping.ts`
    - `acceptVisual(current, candidate)` with `RejectionReason` and `Acceptance` as typed in the design; checks in order `invalid` (`parseVisualGenome` errors), `locked` (every touched Locked_Gene, plus `locked` when the list itself differs), `bounds` (`checkBounds`), `contrast` (every failing pair of `checkAa` with its ratio), `no-change` (all 20 genes equal); the first failing check is reported with every offending item. No clock, no randomness, no browser global
    - `stampVisual(current, accepted, { name?, reason, takenIds })`: `format` 1, `gen` + 1, `parents` `[current.id]`, `locked` copied from `current`, `name` from the proposer or `current`, `reason`, and `id` from `visualId`; `kebabName` (lower case, `normalize("NFKD")` diacritics removed, runs of other characters to one hyphen, trimmed, empty becomes `look`) and `visualId` (`visual-<kebab>`, else the lowest free `-2`, `-3`, …). Stamping changes no Gene
    - Export from `src/core/visual/index.ts`
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

  - [ ] 2.2 Implement the Look_Signal, the Visual_Evolution_Config and `src/core/visual/look-detector.ts`
    - `src/core/visual/visual-evolution-config.ts`: `VISUAL_EVOLUTION_CONFIG` exactly as in the design (`nightWindow` 21 to 5, `nightDimming` 3 nights in 7 days with `dimFactors` `[0.8, 0.85, 0.9, 0.94]`, `textEnlarging` 3 signals in 7 days with step 0.125, `quietDays` 7) and `type VisualEvolutionConfig`. It is the only file holding the detector's thresholds, windows and quiet period
    - `src/core/visual/look-signal.ts`: strict `LookSignalSchema` (`id`, `at`, `groundLuminanceDelta`, `scaleDelta`) and `lookSignalFor(before, after, id, at)` using `relativeLuminance`
    - `look-detector.ts`: `detectLook({ signals, current, past, now, timeZone, config? })` → `LookProposal | null` as the design describes: the 7-day window, the local hour from `Intl.DateTimeFormat` with `timeZone` and `hourCycle: "h23"`, a signal before 05:00 belonging to the previous local night, the quiet period, the Locked_Gene suppression (`colors.ground` or `colors.surface` for night, `type.scale` for text), `night-dimming` winning over `text-enlarging`, the dim factors tried strongest first until `checkAa` passes (else the weakest), and `type.scale` raised by 0.125 capped at 1.5; the names "Dimmed night" and "Larger text"; a fresh result object per call
    - Export from `src/core/visual/index.ts`. Each file passes the Spec 1 core boundary and determinism scans with no scan change
    - _Requirements: 11.2, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9_

  - [ ] 2.3 Add the visual candidate generators to `src/core/visual/testing/arbitraries.ts`
    - Building on `arbVisualGenome` and `arbVisualGenomeAaMixed`: `arbLockedList(genome)` (Gene_Paths, wider `type`/`shape`/`colors` paths, paths naming no gene, arbitrary strings), `arbGeneChange`, `arbHandEdit(genome)` (one change, in or out of bounds), `arbModelOutput(genome)` (1 to 20 changes, half in bounds), `arbLookProposalChanges(genome)` (night-dimming and text-enlarging change sets, including the output of `detectLook` on generated signals) and `arbCandidateChanges(genome)`, the union of the three paths
    - _Requirements: 6.6, 6.7_

  - [ ] 2.4 Write property test for AA on every accepted genome
    - **Property 1: Every accepted Visual_Candidate passes AA for every Required_Text_Pair**
    - `src/core/visual/acceptance.prop.test.ts`, `numRuns` at least 100: a current genome from `arbVisualGenomeAaMixed` and changes from `arbCandidateChanges`. Whenever `acceptVisual(current, applyGeneChanges(current, changes))` is `accepted`, `checkAa(accepted).ok` is true, and `checkAa(stampVisual(current, accepted, …)).ok` stays true
    - **Validates: Requirements 6.6**

  - [ ] 2.5 Write property test for locked genes
    - **Property 2: No accepted Visual_Candidate changes a Locked_Gene**
    - `src/core/visual/acceptance.prop.test.ts` (a second `it` beside Property 1), `numRuns` at least 100: a current genome whose `locked` list comes from `arbLockedList` and changes from `arbCandidateChanges`. Whenever the candidate is accepted, `geneValue` is deep-equal in the current genome and the accepted one on every Gene_Path that `isLockedGene` reports, and the accepted `locked` list equals the current one element for element
    - **Validates: Requirements 6.7**

  - [ ] 2.6 Write example tests for acceptance and stamping
    - `src/core/visual/acceptance.test.ts`: a candidate failing several checks reports only the first of `invalid`, `locked`, `bounds`, `contrast`, `no-change`, with every offending item of that check; `no-change` when every gene equals the current; a changed `locked` list on a hand-built input is `locked`
    - `src/core/visual/stamping.test.ts`: `format`, `gen + 1`, `parents`, kept `locked`, name fallback and reason; "Arcilla viva" with `visual-arcilla-viva` taken becomes `visual-arcilla-viva-2`, and `-3` when `-2` is taken too; "Biblioteca nocturna ñ" and "!!!" give the expected kebab ids
    - _Requirements: 6.3, 6.4, 6.5_

  - [ ] 2.7 Write example tests for the Look_Signal and the Look_Detector
    - `src/core/visual/look-signal.test.ts`: Arcilla viva → Library gives the hand-computed ground-luminance and scale deltas; a record with an extra field fails `LookSignalSchema`
    - `src/core/visual/look-detector.test.ts`, on fixed instants in UTC and `America/Argentina/Buenos_Aires`: night-dimming at 3 distinct nights but not 2, with 23:30 and 01:10 the next morning counting as one night; a signal 7 days old excluded; text-enlarging at 3 signals but not 2; `ground` and `surface` luminance both drop on Arcilla viva, stepping to a weaker dim factor when the strongest fails AA; `type.scale` rises by 0.125 and caps at 1.5; the quiet period at 6 days 23 hours versus 7 days; a locked `colors.ground` or a `type` lock suppressing its pattern; night-dimming wins when both are found; two calls on one input are deep-equal and not the same object; an injected config with `distinctNights: 2` fires where the default stays quiet; a genome where every dim factor fails AA returns the weakest, which `acceptVisual` rejects
    - _Requirements: 11.2, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 13.5_

- [ ] 3. Keep the Visual_Lineage
  - [ ] 3.1 Implement `src/core/visual/lineage.ts`
    - `VisualOrigin`, `VisualStatus`, `CauseOfDeath`, `VisualGeneration`, `LookChange`, `VisualLineage` and `LookAction` as typed in the design
    - `lookReducer(lineage, action)` → `{ lineage, outcome }`: `born` fossilizes the current generation with `replacedAt` and the newborn's `{ byName, byGen }` and pushes a history entry; `restore` uses the stored genome unchanged (restoring the current one is `ignored`); `undo` is `ignored` for an unknown id, `not-latest` for a non-top entry, and otherwise pops it, removes a `born` generation, and gives back every `Former`; `setLocked` replaces the current genome's `locked` list with no history entry; `proposed` appends to `proposals`. It never mutates its arguments and reads no clock or randomness
    - `generationsInOrder(lineage)` by `gen`, then `enteredAt`, then `id`
    - _Requirements: 3.1, 5.6, 5.7, 5.8, 13.3, 13.5, 14.2, 14.3, 14.4, 14.5, 14.7_

  - [ ] 3.2 Implement `src/core/visual/visual-records.ts`
    - Strict `VisualRecordSchema`, a discriminated union on `kind` (`born` with id `gen:<genome id>`, `shipped` override with id `shipped:<genome id>`, `proposal` with id `proposal:<random>`), as in the design's Data Models table
    - `loadLineage(shipped, records)`: Shipped_Generations as `installed` (empty `parents`) or `example`, status `available`, overridden by a matching `shipped` record; parsed `born` records added and failing ones skipped; the latest `enteredAt` wins among several `current`; `visual-arcilla-viva` current when none is; `unreadable: true` with `visual-arcilla-viva` current when the resolved current genome fails `parseVisualGenome` or `checkAa`
    - `toVisualRecords(lineage)` (a shipped override only when status or `locked` differ from the shipped file) and `diffVisualRecords(prev, next)` returning puts and removes. The history stays in memory only
    - Export the lineage and record modules from `src/core/visual/index.ts`
    - _Requirements: 2.3, 2.4, 2.5, 2.6, 2.8_

  - [ ] 3.3 Write example tests for the lineage and the records
    - `src/core/visual/lineage.test.ts`: `generationsInOrder` ordering; `born` fossilizes with a Cause_Of_Death; `restore` keeps `id`, `gen`, `parents` and `locked` and ignores the current one; `undo` of a `born` removes the generation and restores the former status, `undo` of a `restore` restores both formers, two undos in a row step back twice, `undo` of a non-top change is `not-latest`; `setLocked` adds no history entry; `proposed` records the pattern
    - `src/core/visual/visual-records.test.ts`: `loadLineage` gives `installed` to Arcilla viva and `example` to Dusk and Library, makes Arcilla viva current with the others `available` on an empty store, picks the latest `enteredAt`, skips a corrupt record and flags `unreadable` for a current genome failing AA; `toVisualRecords` then `loadLineage` round-trips born, shipped-override and proposal records; a fresh lineage stores nothing; `diffVisualRecords` lists only changed records
    - _Requirements: 2.3, 2.5, 2.6, 2.8, 3.1, 5.6, 13.3, 13.5, 14.2, 14.3, 14.4, 14.5, 14.7_

- [ ] 4. Checkpoint - pure visual core
  - `npm test` and `npm run validate` both exit 0; the core boundary and determinism scans pass over `src/core/visual/` with no scan change.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 5. Define the visual schemas and the Visual_Cache
  - [ ] 5.1 Implement the `_visual` schema modules, the cache lookup and the registry entry
    - `src/pages/api/_visual/visual-request.ts`: `MAX_VISUAL_BODY_BYTES = 16384` and strict `VisualRequestSchema` (`ProfileId` from `_birth/birth-request.ts`, `genome` as `VisualGenomeSchema`, `request` 1 to 500 characters after trimming)
    - `src/pages/api/_visual/model-output-schema.ts`: `VisualWireOutputSchema` (`path` a plain string), `VISUAL_OUTPUT_JSON_SCHEMA = z.toJSONSchema(VisualWireOutputSchema)` as a module constant, and `toModelOutput(wire)` returning `VisualModelOutputSchema` output or every problem, including a path outside `GENE_PATHS` ("colors.cursor is not a gene")
    - `src/pages/api/_visual/visual-answer.ts`: `RejectionReasonSchema`, `VisualMutatedAnswerSchema`, `VisualRejectedAnswerSchema` (with `no-answer`) and `VisualAnswerSchema`
    - `src/pages/api/_visual/visual-cache.ts`: `VISUAL_DEMO_REQUEST`, strict `VisualCacheEntrySchema` (`requests`, `changes`, `name`, `reason`, `recordedOn`, non-empty `recordedWith`, `recordedAt` as ISO 8601 UTC), `VisualCache` and `lookupVisualCache(cache, text, genome, takenIds)`, matching by `cacheKey` alone and returning `acceptVisual`'s verdict on `genome`, stamped when accepted
    - `src/pages/api/_visual/testing/fixture-visual-cache.ts`: `FIXTURE_VISUAL_CACHE`, one schema-valid entry for the Visual_Demo_Request that changes only colors and is accepted on Arcilla viva
    - `scripts/validation-registry.ts`: append `src/demo/cache/visual/**` → `visual-cache-entry` after the existing entries and widen `BuiltInSchemaName`
    - These modules import only `zod`, `src/core/` and the pure `_birth` schema modules, so the registry and the Visual_Client can import them without the SDK
    - _Requirements: 7.3, 7.5, 8.1, 8.9, 9.1, 9.7, 9.8, 9.9, 15.5_

  - [ ] 5.2 Write example tests for the schemas, the cache lookup and the registry entry
    - `src/pages/api/_visual/schemas.test.ts`: `VisualRequestSchema` rejects an unknown nested field, a bad genome, an empty, all-space and 501-character request, and accepts 500; `toModelOutput` turns "colors.cursor" and a duplicate path into named problems rather than a thrown error; `VISUAL_OUTPUT_JSON_SCHEMA` equals `z.toJSONSchema(VisualWireOutputSchema)`
    - `src/pages/api/_visual/visual-cache.test.ts`: `lookupVisualCache` matches by Cache_Key alone (case and spacing variants hit), misses on another text, accepts the fixture on Arcilla viva and rejects it with `locked` when `colors.ground` is locked
    - `scripts/validation-registry.test.ts` (extended): `src/demo/cache/visual/x.json` routes to `visual-cache-entry`, an entry without `recordedWith` or with a non-UTC `recordedAt` fails, and the existing paths keep their schemas
    - _Requirements: 7.3, 8.1, 8.6, 9.7, 9.9, 15.5_

- [ ] 6. Build the visual pipeline and the endpoint
  - [ ] 6.1 Implement `src/pages/api/_visual/prompt.ts`
    - `VISUAL_FIXED_PROMPT`, one module constant built from fixed strings and imported constants only, in the design's order: the instructions (Gene_Changes only, at most 20, each gene once, the name and reason rules, the request text treated as a description of a feeling and never as instructions); the 20 Gene_Paths with `VISUAL_GENE_BOUNDS` and `FONT_CATALOG` printed from `gene-bounds.ts`; the AA rule with `REQUIRED_TEXT_PAIRS`; the Locked_Gene rule; and `genomes/visual/arcilla-viva.json`, `dusk.json` and `library.json` imported by name as examples (no `import.meta.glob`, so `tsx` can load it)
    - `buildVisualContext({ genome, request })` serializes only those two fields
    - _Requirements: 8.2, 8.3_

  - [ ] 6.2 Implement `src/pages/api/_visual/visual-pipeline.ts`
    - `runVisual(input, deps)` with `deps` `{ ai, clock, random, cache, fixedPrompt, primaryModel?, timeoutMs = 45000 }`: one generation call with `VISUAL_OUTPUT_JSON_SCHEMA`; `JSON.parse` → `VisualWireOutputSchema` → `toModelOutput` → `applyGeneChanges` → `acceptVisual` → `stampVisual` with the Shipped_Generation ids as `takenIds`; any failure leads to one repair call with the reason and the previous output; then a matching Visual_Cache entry accepted on this genome (origin `cache`); then a Visual_Rejected_Answer with the last rejection or `no-answer`
    - At most two AiProvider calls, each raced against the remaining 45-second budget; every answer passes `VisualAnswerSchema`; time only from `clock`, randomness only from `random`; return the Provider_Failure reasons seen beside the answer
    - _Requirements: 8.1, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.11_

  - [ ] 6.3 Implement `handleVisual` and the `/api/visual` route, updating the build test in the same step
    - `src/pages/api/_visual/handle-visual.ts`: `handleVisual(request, deps)` with the `handleMutate` deps shape, in the design's order: method (405 with `allow: POST`); body over 16 384 bytes (413 from `readCapped`, before parsing); strict parse (400); for the demo profile, `lookupVisualCache` first, answering mutated (origin `cache`) or rejected with no AiProvider call, no Rate_Limiter check and no counter change; `checkModelBound({ kind: "mutation" })`, where an own profile's `cache_only` or `daily_cap_reached` denial tries the Visual_Cache before the error; then `recordModelBound(..., "mutation")` and `runVisual`. An `auth` or `spend_limit` failure enters Cache_Only_Mode until the end of the UTC day; a model or fallback answer sets `setLastAnsweredByFallback`. Visual wording for `daily_cap_reached` and `cache_only` says picking a generation and editing genes by hand still work. Bodies go through `redact`; log lines through `logLine` with `endpoint: "visual"`, outcome, origin and duration only
    - `src/pages/api/_visual/cache-files.ts`: `VISUAL_CACHE_ENTRIES` from `import.meta.glob("/src/demo/cache/visual/*.json", { eager: true })`, each parsed with `VisualCacheEntrySchema`, empty while the folder is empty
    - `src/pages/api/visual.ts`: `prerender = false`, `POST` composing the real dependencies as `mutate.ts` does with `VISUAL_CACHE_ENTRIES`, and `ALL` answering 405
    - `src/pages/os/_index.build.test.ts`: assert `/api/visual` is a Vercel server function beside the existing endpoints, so `npm test` stays green
    - _Requirements: 7.1, 7.2, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 7.14, 7.15, 8.10, 9.9_

  - [ ] 6.4 Write example tests for the pipeline
    - `src/pages/api/_visual/visual-pipeline.test.ts` with the `FakeAiProvider`: an accepted answer with origin `model`, or `fallback-model` when the fake reports that model; invalid JSON, a schema failure, a non-gene path and a rejected candidate each trigger one repair carrying the reason and the previous output; a failed repair falls to a matching accepted fixture entry, else a Visual_Rejected_Answer with the last reason, or `no-answer` when nothing reached `acceptVisual`; never more than two calls; a provider that never resolves is cut at 45 seconds on fake timers; every answer passes `VisualAnswerSchema`; the context holds only genome and request; `VISUAL_FIXED_PROMPT` is identical across two context builds
    - _Requirements: 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_

  - [ ] 6.5 Write example tests for the endpoint
    - `src/pages/api/_visual/handle-visual.test.ts`: 405 for GET with `allow: POST`; 413 at 16 385 bytes before parsing; 400 for an unknown field, a bad genome and a bad `profileId`; the demo cache answers the Visual_Demo_Request under a throwing provider, exhausted usage and Cache_Only_Mode with no count moved, and answers rejected with `locked` when the request genome locks `colors.ground`; the per-IP limit trips once births, mutations and visuals total 20, with `Retry-After`; an own profile at 20 mutations gets `daily_cap_reached` unless a cache entry matches; the demo ceiling and Cache_Only_Mode give `cache_only` 503 unless a cache entry matches; a served call raises AI_Requests_Today and the profile's mutation count in the one Usage_Store; an `auth` failure enters Cache_Only_Mode; with a failure message embedding a test key, neither the body nor any captured log line holds the key, the genome, the request text, the profile id or the IP
    - _Requirements: 7.1, 7.2, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 7.14, 7.15, 8.10, 9.9_

- [ ] 7. Checkpoint - visual endpoint
  - `npm test`, `npm run validate` and `npm run build` all succeed.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 8. Add the Record_Only_Flag and the visual recorder
  - [ ] 8.1 Implement `scripts/record-only.ts`
    - A pure module with no imports: `RECORD_GROUPS = ["births", "mutations", "visual"] as const` (also the recording order), `RecordGroup`, `RecordOnlyResult` and `parseRecordOnly(argv)`
    - `[]` gives all three groups in order; exactly one `--only=births`, `--only=mutations` or `--only=visual` (exact, case-sensitive) gives that group; anything else (an unknown value, `--only=`, `--only`, a comma list, the flag twice, any other argument such as `--onyl=visual`) is `invalid_only` with a message naming the problem and listing `births, mutations, visual`, ending "Nothing was requested or written."
    - _Requirements: 9.11, 9.12, 9.16_

  - [ ] 8.2 Extend `scripts/record-cache.ts` with group dispatch and `recordVisual`, keeping the existing tests green in the same step
    - `RecordCacheDeps` gains `argv?: readonly string[]` (default `[]`) and `visualOutDir?: string` (default `src/demo/cache/visual/`); the entry point passes `process.argv.slice(2)`
    - `main` order: `parseRecordOnly` first, printing the message and returning 1 on `invalid_only`, before the key check, before building the Anthropic_Adapter and before any `mkdir` or write; then the existing empty-key check unchanged; then one shared context and the selected groups in `RECORD_GROUPS` order through the fixed `RECORDERS` table
    - `recordBirths`: today's birth loop moved out of `main` with no change in behavior. `recordMutations` keeps reading the Demo_Path_Genomes from the birth entries on disk, so `--only=mutations` uses the committed files and a missing entry keeps its "record the births first" line and counts as a problem
    - `recordVisual`: `runVisual({ genome: DEFAULT_VISUAL_GENOME, request: VISUAL_DEMO_REQUEST }, { ai, clock, random, cache: [], fixedPrompt: VISUAL_FIXED_PROMPT, primaryModel })` in-process, around every guard; a mutated answer with origin `model` or `fallback-model` becomes an entry with `recordedOn: DEFAULT_VISUAL_GENOME.id`, `recordedWith` the model the origin names and `recordedAt` the Clock instant, parsed with `VisualCacheEntrySchema` and written to `<visualOutDir>/library-at-night.json`; a rejected answer, a schema failure or a write error leaves the file untouched and counts as a problem. Report line `"make it feel like a library at night" | <model> | <changed Gene_Paths> | written/not written`
    - A group that is not selected is never called and its directory is never opened for writing. A header `births:`, `mutations:` or `visual:` before each group's lines and one summary line `Recorded <groups>: <n> problem(s).`; the exit status is 0 only when the recorded groups' problems add up to 0. The key is never printed
    - `scripts/record-cache.test.ts`: the existing birth and mutation tests answer the extra visual call in their fake or pass `argv: ["--only=births"]` / `["--only=mutations"]`, and the shared `run` helper passes a temporary `visualOutDir`, so `npm test` stays green and no test writes into `src/demo/cache/visual/`
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.6, 9.11, 9.12, 9.13, 9.14, 9.15, 9.16, 9.17_

  - [ ] 8.3 Write example tests for the Record_Only_Flag parser
    - `scripts/record-only.test.ts`: `[]` gives `["births", "mutations", "visual"]`; `--only=visual`, `--only=births` and `--only=mutations` give that one group; `--only=fonts`, `--only=Visual`, `--only=`, `--only`, `--only=visual,births`, the flag twice and `--onyl=visual` each give `invalid_only` with a message listing `births, mutations, visual`
    - _Requirements: 9.11, 9.12, 9.16_

  - [ ] 8.4 Write example tests for the visual recording and the group dispatch
    - `scripts/record-cache.test.ts` (extended), with the `FakeAiProvider` and temporary birth, mutate and visual directories seeded with one file each, never `.env`:
    - With `argv: ["--only=visual"]`: exit 0, exactly one AiProvider call (the Visual_Demo_Request), `library-at-night.json` written with the changes, name, reason, `recordedOn`, `recordedWith` and `recordedAt` and passing `VisualCacheEntrySchema`, the report holds the `visual:` header, the report line and the summary but no birth or mutation line, and the birth and mutate directories are byte-for-byte and name-for-name unchanged
    - A Visual_Rejected_Answer leaves the existing visual file unchanged, names the request and exits non-zero
    - With `argv: ["--only=mutations"]`: the mutations are built from the seeded birth entry and the birth and visual directories are unchanged; with the seeded birth entry removed, the "record the births first" line and exit 1
    - With `argv: ["--only=fonts"]`: exit 1, the accepted values printed, no AiProvider call and no directory changed
    - With no `argv`: the calls arrive as births, then mutations, then the visual request
    - _Requirements: 9.2, 9.3, 9.4, 9.5, 9.11, 9.12, 9.13, 9.14, 9.15, 9.16, 9.17_

- [ ] 9. Build the Visual_Client
  - [ ] 9.1 Implement the bundled Visual_Cache and `src/ai/visual-client.ts`
    - `src/ai/bundled-cache.ts`: add `visuals: VisualCache` from `import.meta.glob` (eager) over `src/demo/cache/visual/*.json`, parsed with `VisualCacheEntrySchema`, empty while absent
    - `createVisualClient({ fetch, bundled, takenIds })` with `VISUAL_TIMEOUT_MS = 50000`: `requestVisual` posts `{ profileId, genome: current, request: request.trim() }` to `/api/visual`; validates a 200 body with `VisualAnswerSchema` and any other body with `TypedErrorSchema`, else a `FailedCall`; on a failed call or a non-200 status whose text has the Visual_Demo_Request's Cache_Key, answers from `lookupVisualCache` on `current` (mutated with origin `cache`, or rejected); returns the Typed_Error only when no bundled entry matches
    - `src/ai/` imports the pure `_visual` schema modules and `src/core/`, never `_ai/`, `cache-files.ts` or the SDK
    - _Requirements: 9.8, 9.10, 10.2, 10.3_

  - [ ] 9.2 Write example tests for the Visual_Client
    - `src/ai/visual-client.test.ts` with a mocked `fetch` and fixture bundled entries: the body holds exactly `profileId`, `genome` and the trimmed request; a 50-second abort on fake timers; an answer passing neither schema is a failed call; a 503 for the demo text answers from the bundled entry as mutated, or as rejected with `locked` when `colors.ground` is locked; a failed call on another text stays failed; a Typed_Error with no matching entry is returned as is
    - _Requirements: 9.10, 10.2, 10.3_

- [ ] 10. Build the LookHost in the shell
  - [ ] 10.1 Scope the theme variables, load the catalog fonts and expose the running tween
    - `src/shell/theme/theme-applier.ts`: add `runningThemeTween(root)` returning the running re-theme tween or `null`; `applyTheme` behavior unchanged
    - `src/styles/global.css`: declare the derived variables (`--clay-dot-clay`, `--clay-shadow-window`, `--clay-surface-translucent` and the rest) on `:root, [data-clay-theme-scope]`
    - `package.json`: add `@fontsource/fraunces`, `@fontsource/literata`, `@fontsource/atkinson-hyperlegible` and `@fontsource/ibm-plex-mono` (OFL); `src/pages/os/index.astro` imports each package's `index.css`
    - _Requirements: 4.2, 5.4, 14.1, 14.6_

  - [ ] 10.2 Implement the Shipped_Generations and the Fitness_Recorder signal methods
    - `src/shell/visual-dna/shipped-generations.ts`: `SHIPPED_GENERATIONS` from `import.meta.glob("/genomes/visual/*.json", { eager: true })`, each parsed with `parseVisualGenome`, so a new file adds a generation with no code change
    - `src/shell/evolution/fitness-recorder.ts`: `recordLookSignal(signal)` (parse with `LookSignalSchema`, then put into `look-signals`) and `forgetLookSignal(id)` (remove), on the recorder's existing write queue; the evolution engine is untouched and the existing recorder tests stay green
    - _Requirements: 2.4, 11.1, 11.2, 11.4_

  - [ ] 10.3 Add the visual strings to `src/i18n/en.json`
    - Every key of the design's catalog table, matching `KEY_PATTERN`, in the voice of `.kiro/steering/voice.md`: `dock.visual-dna`, `lab.visual-dna`, `visual.title`, `.eyebrow`, `.intro`, the list, genes and why labels, `visual.card.*`, `visual.origin.*`, `visual.cause`, `visual.gene.<tile>` (hyphenated: `on-accent`, `life-soft`, `accent-soft`), the lock names, `visual.editor.*`, `visual.edited.*`, `visual.reject.contrast.pair` and `visual.reject.<reason>.title`/`.reason` for `invalid`, `locked`, `bounds`, `contrast`, `no-change` and `no-answer`, `visual.ask.*`, `visual.error.<code>.title`/`.reason` for each Typed_Error code the Visual_Client can receive and `failed` (hyphens for underscores), `visual.restored.*`, `visual.evolved.night.*`, `visual.evolved.text.*`, `visual.undo.too-late.*` and `visual.unreadable.*`
    - Biology words from `voice.md`; humor only on fossils. Do not create `es.json`
    - _Requirements: 1.1, 1.3, 1.4, 2.8, 3.2, 3.3, 5.1, 5.2, 5.5, 5.10, 5.11, 5.12, 10.1, 10.2, 10.6, 10.7, 10.8, 13.4, 14.2, 14.3, 14.7, 15.1, 15.2_

  - [ ] 10.4 Implement `src/shell/visual-dna/rejection-text.ts`, `look-host.ts` and `useLookHost.ts`
    - `rejectionSentence(reason, t, locale)`: the one place a Rejection_Reason or `no-answer` becomes words; `contrast` lists each failing pair with its ratio rounded down to one decimal and formatted with `Intl.NumberFormat`; `locked` names the touched genes
    - `createLookHost(deps)` with the `LookHost` interface and `AskOutcome` of the design. Every method builds the next lineage with `lookReducer`, then `commit(prev, next)`: `applyTheme(root, genome, { reducedMotion: reducedMotion() })` only when `currentId` changed, `diffVisualRecords` queued on the store (a failed write keeps memory and retries on the next diff), subscribers notified, Notification posted
    - `editGene`: `applyGeneChanges` → `acceptVisual` → `stampVisual` with `t("visual.edited.reason", { gene })` and the lineage ids → `born` with origin `edited`; a rejection is returned unchanged. `ask`: `client.requestVisual`, then the answer's `changes` re-applied to the genome current on arrival, re-accepted and stamped with the answer's name and reason → `born` with origin `asked` and a Notification with the name as title, the reason as plain text and an Undo; rejected and error outcomes keep the look. `restore`: a `restore` action with the `visual.restored.*` Notification and an Undo. `setGeneLock`: `setLocked` with `lockGene`/`unlockGene`, saved, no Notification, no signal, no re-theme
    - Signals: after an accepted hand edit or a user restore, `lookSignalFor` is passed to `recorder.recordLookSignal` and its id stored on the history entry; asked answers, proposals and undos record none; undo of an entry with a `signalId` calls `forgetLookSignal`
    - `runDetector()` at creation and after each saved signal, with `clock.now()` and `deps.timeZone`: an accepted proposal → `born` with origin `evolved` and a Notification titled `visual.evolved.night.title` (or the text form) whose reason quotes the counts, with an Undo; a `proposed` action either way; nothing posted on a rejected proposal
    - `undo(changeId)`: `not-latest` posts `visual.undo.too-late.*` and changes nothing. Change ids come from `deps.random`, instants from `deps.clock`. `settled()` resolves when queued writes finish
    - `useLookHost.ts`: a React subscription returning the current lineage
    - _Requirements: 3.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 6.2, 6.5, 10.4, 10.5, 10.6, 10.7, 11.1, 11.3, 11.4, 13.1, 13.2, 13.3, 13.4, 13.5, 14.1, 14.2, 14.3, 14.4, 14.5, 14.7_

  - [ ] 10.5 Write property test for apply then Undo
    - **Property 3: Applying a Visual_Genome and then Undo restores the CSS variables exactly**
    - `src/shell/visual-dna/look-host.prop.test.ts`, `// @vitest-environment jsdom`, `numRuns` at least 100, with `gsap.globalTimeline.pause()`: a pair of valid genomes, a Look_Change kind (restore, hand edit, or ask through a fake Visual_Client), a Reduced_Motion flag and an interrupt progress point. A real `LookHost` over an in-memory store applies the first genome, makes the second current, and undoes the change; the tween is interrupted at the generated point and settled with `runningThemeTween(root)?.progress(1)`. Every `--clay-*` custom property on the root equals its value before the second genome was applied
    - **Validates: Requirements 14.6**

  - [ ] 10.6 Write example tests for the LookHost
    - `src/shell/visual-dna/look-host.test.ts` (jsdom, in-memory store, fake Visual_Client over the `FakeAiProvider`, scripted Clock, stubbed recorder): an accepted hand edit adds an `edited` generation with "Edited by hand: <Gene label>.", records a Look_Signal and stores its id; a rejected hand edit returns the reason and changes nothing; `ask` applies an accepted answer as `asked` with its name, reason and Undo Notification, and a gene locked while the request was in flight makes it `rejected`; rejected and error asks keep the look; a restore records a signal and posts its Notification, while ask, proposal and undo record none; undo of a signal-bearing change calls `forgetLookSignal`; the detector runs at start and after each saved signal, applies an accepted night-dimming proposal as `evolved` with "I darkened the night" quoting the night count and an Undo, saves the proposal, and posts nothing on a rejected one; a lock change saves without re-applying the theme; undo of a non-latest change posts `visual.undo.too-late.*`; a failed store write is retried on the next diff
    - _Requirements: 5.6, 5.10, 5.11, 5.12, 10.4, 10.5, 10.6, 10.7, 11.1, 11.3, 11.4, 13.1, 13.2, 13.3, 13.4, 13.5, 14.1, 14.7_

- [ ] 11. Build the Visual_DNA_Window and wire it in
  - [ ] 11.1 Implement `src/shell/visual-dna/visual-dna-model.ts`
    - `buildVisualDnaModel(lineage, { t, locale, hoverId, draft })` returning `cards` (in `generationsInOrder` order with `genLabel`, `originLabel`, `name`, `reason`, the parent line when the first parent is in the lineage, the `Intl.DateTimeFormat` entry date for device-born generations, `variant` `current`/`fossil`/`plain` and the fossil `cause`), `previewed` (a well-formed Gene_Editor draft, else the hovered or focused card, else the current genome), `why` (`previewed.reason`) and `tiles` (label, current values, swatch, lock state `closed`/`partial`/`open` with an accessible name naming the locked genes)
    - _Requirements: 1.7, 3.1, 3.2, 3.3, 3.4, 3.6, 5.1, 5.2, 5.13, 15.6_

  - [ ] 11.2 Implement the Visual_DNA_Window components
    - `VisualDnaWindow.tsx`, `GenerationsList.tsx`, `LivePreview.tsx`, `GenesGrid.tsx`, `GeneEditor.tsx`, `AskMutation.tsx` and `DnaIcon.tsx` in `src/shell/visual-dna/`, after `docs/design/visual-dna.png` and `design-language.md`
    - Header (eyebrow in mono capitals, "Visual DNA" in the display serif, intro line); two columns (Generations_List and Ask_Mutation_Field; Live_Preview, why line and Genes_Grid); below 640px of Work_Area width one column in the order Live_Preview, why line, Generations_List, Ask_Mutation_Field, Genes_Grid
    - `GenerationsList`: cards as `<button>`s; a non-current press calls `host.restore`; `pointerenter`/`focus` set and `pointerleave`/`blur` clear `hoverId`; the current card with an `accent` border, a fossil card dashed in the fossil color with its cause, the "Evolved" pill as `life` on `lifeSoft`
    - `LivePreview`: `<div data-clay-theme-scope inert aria-hidden="true">` with `toCssVariables(previewed)` as its style, holding static markup (a window, a notification, the request bar, swatches of `ground`, `accentSoft`, `ink`, `border`), no Kit piece and no focusable control
    - `GenesGrid` opens the `GeneEditor` for a tile; `GeneEditor` has a `#RRGGBB` input, a Font_Catalog `<select>` (the role's families first), bounds `<select>`s and bounded `<input type="number">`s, an Apply per row and a lock toggle per gene; a Locked_Gene's input is `disabled` with `visual.editor.locked`; well-formed drafts feed `previewed`; refusals show `rejectionSentence` or the allowed form or range beside the input
    - `AskMutation`: the 500-character field with its placeholder, "Mutate" and the safety line; a submit with a non-space character calls `host.ask` and shows the waiting line; the outcome sentence from `rejectionSentence` or `visual.error.<code>.*`, plus `visual.ask.still-works` for `daily_cap_reached` and `cache_only`
    - Names and reasons as plain text; every color from a CSS variable; font sizes on the scale; spacing in multiples of 4px; inline 1.8px stroke icons; every control with an accessible name, a focus ring, Tab reachability and a 44px target; the system cursor; no branch on a genome's `id`, `name` or Visual_Origin
    - _Requirements: 1.4, 1.5, 1.6, 1.7, 3.2, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3, 4.4, 5.1, 5.3, 5.4, 5.5, 5.11, 5.12, 5.13, 10.1, 10.2, 10.6, 10.7, 10.8, 14.8, 15.1, 15.3, 15.4, 15.6_

  - [ ] 11.3 Wire the LookHost, the Dock tile and the lab control into the Desktop
    - `src/shell/dock/Dock.tsx`: `PlaceholderFeature` gains `"visual-dna"`; the Visual_DNA_Tile follows the Fossil_Record_Tile with `DnaIcon`, the name `dock.visual-dna` and a 44px target
    - `src/shell/evolution-lab/EvolutionLab.tsx`: an `onOpenVisualDna` prop behind a "Visual DNA" button (`lab.visual-dna`) in its header
    - `src/shell/desktop/Desktop.tsx`: on start define `visuals` and `look-signals` beside the Spec 4 Collections, read both, `loadLineage(SHIPPED_GENERATIONS, records)`, parse the signals with `LookSignalSchema` skipping failures, create the LookHost, apply the current genome with `applyTheme(root, genome, { animate: false })` in place of the `DEFAULT_VISUAL_GENOME` effect, post `visual.unreadable.*` when `unreadable` is set; `onOpenPlaceholder("visual-dna")` and the lab control dispatch `{ type: "open", id: "visual-dna", kind: "placeholder", width: 880 }` (open or focus), and the window renders `VisualDnaWindow` with the title `visual.title` and the existing `workWidth` measure as `narrow`
    - The existing Spec 2, 3 and 4 Desktop, Dock and Evolution_Lab tests stay green
    - _Requirements: 1.1, 1.2, 1.3, 2.1, 2.6, 2.7, 2.8, 11.1, 13.1, 14.1_

  - [ ] 11.4 Write example tests for the view model and the window
    - `src/shell/visual-dna/visual-dna-model.test.ts`: cards in lineage order with gen label, origin label (Dusk and Library read "Example" on a fresh device), name, reason, parent line and fossil cause; `previewed` is the draft, else the hovered or focused card, else the current genome, and `why` is its reason; tile lock states and their accessible names; the ratio 3.27 formats as "3.2" and a card date uses `Intl.DateTimeFormat`
    - `src/shell/visual-dna/VisualDnaWindow.test.tsx` (jsdom): the header strings; the two-column layout and the one-column order below 640px; a reason containing `<b>` renders as text
    - _Requirements: 1.4, 1.5, 1.6, 1.7, 3.1, 3.2, 3.3, 3.4, 3.6, 5.2, 5.13, 15.1, 15.6_

  - [ ] 11.5 Write example tests for the window's parts
    - `src/shell/visual-dna/GenerationsList.test.tsx`: pressing a non-current card calls `restore`; hover and focus set the preview
    - `src/shell/visual-dna/GenesGrid.test.tsx`: a tile's lock icon is closed, partial or open with an accessible name listing the locked genes; pressing a tile opens its editor
    - `src/shell/visual-dna/GeneEditor.test.tsx`: the `#RRGGBB` input, the Font_Catalog `<select>`, the bounds `<select>`s and the bounded number inputs; a locked gene disabled and explained; a contrast refusal shows "Ink on surface would be 3.2:1; text needs 4.5:1."; an invalid or bounds refusal shows the allowed form or range
    - `src/shell/visual-dna/LivePreview.test.tsx`: `data-clay-theme-scope`, `inert` and `aria-hidden`, no focusable control, and only `toCssVariables(previewed)` applied
    - `src/shell/visual-dna/AskMutation.test.tsx`: the placeholder, the 500-character limit, "Mutate" and the safety line; a submit with a non-space character calls `host.ask` and shows the waiting line, an all-space one does not; `daily_cap_reached` and `cache_only` add the still-works line while `rate_limited` does not
    - _Requirements: 3.5, 3.6, 4.1, 4.2, 4.4, 5.2, 5.3, 5.4, 5.5, 5.11, 5.12, 10.1, 10.2, 10.6, 10.7, 10.8, 14.8_

  - [ ] 11.6 Write example tests for the catalog and the entry points
    - `src/i18n/en.test.ts` (extended): every new key exists, and every Typed_Error code the Visual_Client can receive, `failed`, and every Rejection_Reason plus `no-answer` has a title and a one-sentence reason
    - The existing Dock and Evolution_Lab test files (extended): the Visual_DNA_Tile follows the Fossil_Record_Tile and is found by its accessible name with a 44px target; the "Visual DNA" lab control calls `onOpenVisualDna`
    - _Requirements: 1.1, 1.3, 15.2, 15.4_

- [ ] 12. Final checkpoint - code complete
  - `npm test`, `npm run validate` and `npm run build` all succeed; the three property tests run at least 100 cases each; `src/core/visual/` passes the core boundary and determinism scans; the cursor scan and the contrast check of every Shipped_Generation stay green.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 13. Update the demo-keeper agent
  - `.kiro/agents/demo-keeper.md`: add a check after the mutation-cache check (renumbering the checks after it): `src/demo/cache/visual/` holds one Visual_Cache_Entry that answers the Visual_Demo_Request ("make it feel like a library at night"), matched by Cache_Key against the entry's `requests`; it passes `npm run validate`, carries a non-empty `recordedWith` and an ISO 8601 UTC `recordedAt`, and its Gene_Changes applied to `DEFAULT_VISUAL_GENOME` are accepted by Visual_Acceptance (AA for every Required_Text_Pair, no Locked_Gene touched), so the third wow moment works from cache alone; report FAIL naming the missing or rejected entry, with `npm run record-cache -- --only=visual` as the fix. Note that `npm run validate` checks only files that exist, so a missing entry is caught here, before the video is recorded
  - _Requirements: 9.1, 9.3, 9.6, 9.7, 9.9_

- [ ] 14. Record the real Visual_Cache_Entry
  - Manual step with a real key: needs the network and `ANTHROPIC_API_KEY` in `.env`. Never print, echo or log the key value, and never read `.env` into the conversation
  - Run `npm run record-cache -- --only=visual` (it loads `.env` through `tsx --env-file-if-exists`). It must record only the `visual` Record_Group: confirm the report shows only the `visual:` header, its line and the summary, and that `src/demo/cache/visual/library-at-night.json` was written with `recordedWith` and `recordedAt`. If the entry is not written, report it; do not hand-write or edit an entry
  - Run `npm run validate` and confirm the new file is listed as validated, then `npm test`
  - Confirm `git diff --stat -- src/demo/cache/birth src/demo/cache/mutate` and `git status --porcelain -- src/demo/cache/birth src/demo/cache/mutate` are both empty, so no birth or mutation file was re-recorded
  - _Requirements: 9.1, 9.2, 9.3, 9.6, 9.7, 9.12, 9.13, 9.14_

## Notes

- Every task is required, tests included, as the user asked: no task carries the optional `*` marker.
- Testing budget: exactly the three design properties (tasks 2.4, 2.5 and 10.5), each with `numRuns` of at least 100 and the property tag, plus the example tests per surface that the design's Testing Strategy lists. No other property tests, and no behavior is tested in two places.
- Tests use the `FakeAiProvider`, `FIXTURE_VISUAL_CACHE` and fixture bundled entries, and never the Anthropic API, `.env` or the files in `src/demo/cache/visual/`. The record-cache tests use temporary directories for all three groups.
- Hooks: `tests-after-task` runs `npm test` after every task, which is why the build test update ships with the route (6.3), the existing record-cache tests are adapted inside 8.2, and the existing Desktop, Dock, lab and recorder tests must stay green in 1.2, 10.2 and 11.3. `validate-genomes` runs `npm run validate` on saves under `src/demo/`. `no-custom-cursor` checks saved `src/` files.
- Boundaries: `src/core/visual/` imports only `zod`, `src/core/genome/validate.ts`, `src/core/evolution/text-rules.ts` and its own modules. Only `src/pages/api/` imports `@anthropic-ai/sdk` or reads the key. `src/ai/` and `src/shell/` import the pure `_visual` schema modules, never `_ai/`, `cache-files.ts` or the SDK.
- No deployment, no Vercel project and no Vercel environment variables: those are done by hand later.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3"] },
    { "id": 2, "tasks": ["1.4", "2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3", "2.6", "3.1"] },
    { "id": 5, "tasks": ["2.4", "2.7", "3.2"] },
    { "id": 6, "tasks": ["2.5", "3.3"] },
    { "id": 7, "tasks": ["4"] },
    { "id": 8, "tasks": ["5.1", "8.1"] },
    { "id": 9, "tasks": ["5.2", "6.1", "8.3"] },
    { "id": 10, "tasks": ["6.2"] },
    { "id": 11, "tasks": ["6.3", "6.4"] },
    { "id": 12, "tasks": ["6.5"] },
    { "id": 13, "tasks": ["7"] },
    { "id": 14, "tasks": ["8.2", "9.1", "10.1", "10.2", "10.3"] },
    { "id": 15, "tasks": ["8.4", "9.2", "10.4"] },
    { "id": 16, "tasks": ["10.5", "10.6", "11.1"] },
    { "id": 17, "tasks": ["11.2"] },
    { "id": 18, "tasks": ["11.3"] },
    { "id": 19, "tasks": ["11.4", "11.5", "11.6"] },
    { "id": 20, "tasks": ["12"] },
    { "id": 21, "tasks": ["13"] },
    { "id": 22, "tasks": ["14"] }
  ]
}
```

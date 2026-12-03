# Implementation Plan: ClayOS Extras

## Overview

This plan builds the five extras in the order of Requirement 1.1: Reproduction, Bilingual_UI, Voice_Requests, Custom_Pieces and Live_Phone. Each extra lands its pure core first, then its shell surface, its catalog keys and its tests, and ends with a checkpoint that runs `npm test`, `npm run validate` and `npm run build` before the next extra starts (Requirement 1.2). The control that makes an extra visible on `/os` (the Cross_Control, the Language_Setting, the Voice_Button, "Try growing it" and the piece Suggestion_Chip, "Pair a phone") is wired in the last implementation task of its extra, after the code behind it works and is tested, so stopping after any extra leaves no half-built control on screen (Requirement 1.3). The plan closes with the README sections for the five extras, a Demo_Keeper_Run with every FAIL fixed, and a final checkpoint with no environment variables set.

All code is TypeScript with `strict: true`. The four property tests use fast-check with `numRuns` of at least 100, live in `*.prop.test.ts` files next to the code they test, and carry the tag `// Feature: clayos-extras, Property {n}: {property title}`. Core tests run in the default `node` environment; shell tests opt into jsdom per file with `// @vitest-environment jsdom`. Every test uses fakes: the Spec 3 `FakeAiProvider`, `createInMemoryStore`, `fixedClock` or `scriptedClock`, `createRandom(seed)`, `fake-indexeddb`, `createMemoryRoomStore`, a fake `SpeechAdapter`, a mocked `@vercel/blob` module and fixture Pieces under `src/core/pieces/testing/`. No test calls the Anthropic API or Vercel Blob, reads `.env`, or reads the recorded files in `src/demo/cache/`.

A few points fixed here because the existing code needs them:

- **Reproduction strings are English-only until the Bilingual_UI lands.** `es.json` does not exist before task 4.2, so the Reproduction keys go into `en.json` in task 1.1 and get their Spanish strings in task 4.2. From task 4.2 onward every task that adds a key adds it to both catalogs in the same change, and Property 2 enforces it.
- **`ModelBoundKind` is `"birth" | "mutation"` today** in `src/pages/api/_guard/usage-store.ts`; task 11.1 widens it with `"piece"` so the daily cap of 5 is counted apart from births and mutations.
- **`RECORD_GROUPS` keeps its default.** `scripts/record-only.ts` gains `"pieces"`, but a run without `--only` still records births, mutations and visual only, so an all-groups run never spends on pieces by surprise.
- **Recording and deploying are done by hand.** `npm run record-cache -- --only=pieces` is implemented and tested with the `FakeAiProvider`; running it against the real model, creating the Vercel Blob store and setting `BLOB_READ_WRITE_TOKEN` in Vercel are manual steps for the user.

## Tasks

- [x] 1. Build the Crossover (Reproduction core)
  - [x] 1.1 Add the Reproduction strings to `src/i18n/en.json`
    - Every Reproduction key of the design's catalog table, flat and dotted, matching the `KEY_PATTERN` of `src/i18n/en.test.ts`, in the voice of `.kiro/steering/voice.md`: `hybrid.title` (`{a}`, `{b}`), `hybrid.reason` (`{a}`, `{b}`, `{aTypes}`, `{bTypes}`), `hybrid.request` (`{a}`, `{b}`), `hybrid.born.title`, `hybrid.born.failed`, `hybrid.type.<type>` for the 8 kit types and `custom`, `hybrid.list-separator`, `hybrid.from`; `lab.cross.open`, `lab.cross.pick`, `lab.cross.from-a`, `lab.cross.from-b`, `lab.cross.accept`, `lab.cross.dismiss`, `lab.cross.none.same-species`, `lab.cross.none.not-alive`, `lab.cross.none.no-valid-cut`; `lab.card.parents`, `lab.card.hybrid-reason`
    - Each reason is one sentence; no Spanish file yet
    - _Requirements: 3.3, 4.2, 4.3, 4.7, 17.1_

  - [x] 1.2 Implement `src/core/evolution/hybrid-text.ts`
    - `HYBRID_KEYS`, `hybridSpecies(a, b, population)` returning `<a>-<b>`, then `<a>-<b>-2`, `-3`, … until no Specimen of the Population (Fossils and extinct ones included) has that species
    - `HybridReasonValues` and `hybridReasonValues(a, b, origins, blocks, t)`: the parents' `appTitle(species)` and the taken block types as words from `hybrid.type.<type>` joined with `hybrid.list-separator`
    - Imports only `zod` and `src/core/` (move or re-export `appTitle` into `src/core/` if it lives in `src/shell/` today, leaving a one-line re-export so no existing import changes)
    - _Requirements: 2.1, 3.2, 3.3_

  - [x] 1.3 Implement `src/core/evolution/crossover.ts`
    - `CrossoverInput`, `CutPair`, `HybridProposal`, `NoHybridCode`, `CrossoverResult`, `CutRejection`, `crossover`, `cutPairs`, `childOf` and `cutRejection` as typed in the design
    - Check order: `same-species`, then `not-alive` (either id not an `alive` Specimen of the Population), then every Cut_Pair once in a Fisher–Yates order over `random.nextInt`, returning the first with no `cutRejection`, else `no-valid-cut`
    - `childOf` deep-copies each taken block whole (`id`, `type`, `props`, `reads`, `writes`, and `piece` for `custom`)
    - `cutRejection` applies the design's rule table in order: `block-count` (1 to 12), `duplicate-id`, `unbound`, `collection-conflict`, `splits-locked-run` (Locked_Runs as maximal runs of blocks named by `blocks.<id>…` lock paths), `lock-changed` (`valueAt` + `deepEqual` on kept non-block lock paths), `invalid-genome` (`parseAppGenome`), `not-bindable` (`isBindableGenome`)
    - Builds the Hybrid as the design says: `parents: [a.id, b.id]`, `gen: max + 1`, species from `hybridSpecies`, `id: <species>-v1`, `request` from `hybrid.request`, `purpose` from Parent_A, `born` from `at`, the `environments` rule, the `locked` merge, the `end` rule over `END_NEEDS` (`timerDone` needs a `timer` block, `allRead` a `cards` block with `reads`; an unknown `when` never fits), `hypothesis` from `hybrid.reason`
    - Reads no clock, store or network and draws only from `random`; imports only `zod` and `src/core/`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

  - [x] 1.4 Write property test for the Crossover
    - **Property 1: Every hybrid is a valid app with exactly two parents and an acyclic family**
    - `src/core/evolution/crossover.prop.test.ts`, `numRuns` at least 100: Spec 1 genome arbitraries constrained to bindable genomes over a generated Collection set, two distinct species, a Population mixing `alive`, on-trial, fossil and extinct Specimens, locks drawn from `lockablePaths`, and a seed; whenever `crossover` returns a Hybrid_Proposal, the Hybrid passes `parseAppGenome`, the schema of `routeFile("genomes/apps/x.json")` and `isBindableGenome(hybrid, proposal.collections, undefined, takenCustomIds)`, its `parents` deep-equal `[a.id, b.id]`, and `isAcyclic(lineageGraph([...population, hybridSpecimen]))` is true
    - **Validates: Requirements 3.8, 3.7, 3.1**

  - [x] 1.5 Write example tests for the Crossover and the hybrid text
    - `src/core/evolution/crossover.test.ts`: each No_Hybrid code; `cutPairs(3, 2)` lists all 6 pairs once; the same seed, parents and Population give a deep-equal result twice; a `custom` block keeps its `piece` and every key; `gen` is the larger plus 1; a collection conflict rejects the cut that needs both definitions; Parent_A's End_Condition kept, Parent_B's used when A's doesn't fit, none when neither fits; a cut inside a Locked_Run is rejected and a cut at its edge keeps the run and its lock; a kept non-block lock path whose value changes rejects the cut
    - `src/core/evolution/hybrid-text.test.ts`: `-2` and `-3` suffixes when a Fossil or an extinct Specimen holds the name; the English title "Spending × Dev News" and reason built from the catalog
    - `scripts/scans.test.ts` (extended): the core boundary and determinism scans report nothing for `crossover.ts` and `hybrid-text.ts`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 2. Show hybrids in the Evolution lab (Reproduction shell)
  - [x] 2.1 Add the `hybrids` Collection
    - `src/core/genome/bindable.ts`: `INTERNAL_COLLECTIONS` gains `hybrids`, so it is never bindable and never sent to the model
    - `src/shell/profile/shell-collections.ts`: `SHELL_COLLECTIONS` gains `hybrids` with the fields `genomeId`, `parents`, `parentSpecies`, `titleValues`, `reasonValues`, `cut`, `bornAt`
    - The existing Spec 3 to 7 tests stay green unchanged
    - _Requirements: 4.4, 4.7_

  - [x] 2.2 Implement `src/shell/hybrids/hybrid-birth.ts`
    - `HybridBirthDeps`, `bornHybrid(proposal, deps)` and `HybridHandle` as in the design: write the `apps` record a Spec 3 birth writes and the `hybrids` record (raw block types in `reasonValues`), feed `addNewborn` with the `latinName` nickname, add the Dock tile, open the window, and post a Notification titled `hybrid.born.title` with the Hybrid_Reason and an Undo
    - On a failed store write, roll back the records already written, post `hybrid.born.failed` and leave the parents unchanged
    - `handle.store`: a `DataStore` view that logs the earlier value (or absence) of each `(collection, id)` before its first `put` or `remove` (the Hybrid_Write_Log)
    - `undo()`: `removeNewborn`, remove the `apps` and `hybrids` records and the Dock tile, close the window, restore every logged record and delete the ones that were absent; the Undo is withdrawn once the Hybrid's species has a second Specimen
    - _Requirements: 4.4, 4.5, 4.8_

  - [x] 2.3 Extend `src/shell/evolution-lab/lab-model.ts` for two parents
    - `LabNode.foreign?: { species, title }`: one column-0 node per parent id of another species, labeled with its species and version ("Dev News v1"), with its edge to the child kept
    - On a Specimen with two parents, a `parents` row ("Spending v2 × Dev News v1") and a `hybridReason` line rendered from the `hybrids` record with the current translator
    - _Requirements: 4.6, 4.7_

  - [x] 2.4 Write example tests for hybrid birth and the lab model
    - `src/shell/hybrids/hybrid-birth.test.ts` (in-memory store, fixed Clock): accepting writes one `apps` and one `hybrids` record, adds the Dock tile, opens the window and posts the Notification with the reason and Undo; a Hybrid write that edits a parent's record is restored by Undo and a newly created record is deleted, leaving both parents' records deep-equal to before; a failing `put` rolls back; the Undo is withdrawn after the first mutation
    - `src/shell/evolution-lab/lab-model.test.ts` (extended): a Hybrid's Family has two foreign parent nodes labeled with their own species, each linked to the Hybrid; the card rows name both parents and show the reason
    - `src/core/evolution/` engine test (extended): a Hybrid added as a newborn goes through one mutation and a Selection, and is extinguished like any species when unused
    - _Requirements: 4.4, 4.5, 4.6, 4.7, 4.8_

  - [x] 2.5 Implement `src/shell/evolution-lab/CrossControl.tsx` and wire it in
    - Shown on the Specimen_Card of a living Incumbent only when the Population holds another living species; "Cross with…" lists the other living species by App_Title
    - Picking one calls `crossover` with a seed drawn once per opening from the shell's edge entropy and kept while open, and shows either each child block's type word with a mono "FROM <PARENT>" label, the Hybrid_Reason, "Let it be born" and "Not now", or one sentence from `lab.cross.none.<code>` and no birth button
    - Museum layer of `design-language.md`: 4 px corners, thin ink borders, mono capitals, 44 px targets, visible focus ring, CSS variable colors only
    - `SpecimenCard.tsx`, `EvolutionLab.tsx` and `ProfileDesktop.tsx`: render the control, pass the Population, the parents' Collection schemas and `bornHybrid`; selecting a foreign node in the `FamilyTree` opens that species' Family
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.6, 17.2, 17.3_

  - [x] 2.6 Write example tests for the Cross_Control on the Desktop
    - `src/shell/evolution-lab/CrossControl.test.tsx` (jsdom): hidden when no other living species exists; the list shows titles; a proposal shows each block's parent and the reason before any birth; a No_Hybrid shows its sentence and no birth button; picking the same partner twice shows the same proposal; keyboard reaches every control
    - `src/shell/desktop/Desktop.evolution.test.tsx` (extended): cross two demo apps, accept, see the Dock tile, the window and the Notification; press Undo and see the Hybrid gone and the parents unchanged; open the Hybrid's Family and select a parent node to open the parent's Family
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6_

- [x] 3. Checkpoint - Reproduction
  - `npm test`, `npm run validate` and `npm run build` all exit 0; Property 1 runs at least 100 cases; the core boundary and determinism scans pass over the new core files with no scan change.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2_

- [x] 4. Write the Spanish catalog (Bilingual_UI core)
  - [x] 4.1 Implement `src/i18n/index.ts`
    - `UI_LANGUAGES`, `UiLanguage`, `LanguageSetting`, `resolveUiLanguage(setting, navigatorLanguage)` (`es` when the navigator language starts with `es`, case-insensitive; `en` otherwise), `localeFor(lang, purpose)` (`en`, `en-GB` for `clock`, `en-US` for `us`; `es-419` for every Spanish purpose), `placeholders(text)` with the translator's own regex (a plural form counts as a Placeholder of its name), `catalogDrift(a, b)`
    - Add the `settings.language.label`, `settings.language.system`, `settings.language.en` ("English") and `settings.language.es` ("Español") keys to `en.json`
    - _Requirements: 5.2, 5.4, 6.1, 6.3_

  - [x] 4.2 Write `src/i18n/es.json`
    - One string for every key of `en.json` (landing keys and the Reproduction keys included) and no other key, in neutral Latin American Spanish with `tú` forms in the voice of `voice.md`, using *nace, mutación, sobrevivió, extinta, fósil, especie, generación*
    - Same Placeholders as the English string, plural forms in the same `{name:one|other}` shape with Spanish words; `settings.language.en` is "English" and `settings.language.es` is "Español"
    - `src/i18n/index.ts`: add `CATALOGS = { en, es }` once `es.json` exists, so no import points at a missing file
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 6.1_

  - [x] 4.3 Write property test for the catalogs
    - **Property 2: The Spanish catalog mirrors the English one, key by key and placeholder by placeholder**
    - `src/i18n/catalogs.prop.test.ts`: `fc.constantFrom(...Object.keys(en))` with `numRuns` of at least `max(100, key count)`, plus an exhaustive loop over every key in the same test; `es` holds the key and the sorted `placeholders(es[key])` equals `placeholders(en[key])`
    - **Validates: Requirements 5.6, 5.1, 5.2, 5.4**

  - [x] 4.4 Write example tests for the language helpers
    - `src/i18n/index.test.ts`: `catalogDrift` reports a key added to one doctored catalog (missing and extra) and a placeholder mismatch, and reports nothing for the real catalogs (no extra key in `es.json`); `resolveUiLanguage` for `system` with `es-AR`, `ES`, `en-US`, `fr` and `undefined`, and for explicit settings; `localeFor` for both languages and every purpose
    - `src/i18n/en.test.ts` (extended): `es.json` matches the same key pattern
    - _Requirements: 5.1, 5.5, 6.1, 6.3_

- [x] 5. Switch the language live (Bilingual_UI shell)
  - [x] 5.1 Add `language` to the Device_Record
    - `src/shell/profile/device-record.ts`: `DeviceRecordSchema` gains `language: z.enum(["system", "en", "es"]).exactOptional()` (absent means `system`); a record written before this spec still parses
    - _Requirements: 6.2_

  - [x] 5.2 Implement `src/shell/i18n/I18nProvider.tsx`
    - `I18nValue`, `I18nProvider` and `useI18n()` as in the design: read the Device_Record's `language` once at boot, build the translator with `createTranslator(CATALOGS[lang])` in a `useMemo`, set `document.documentElement.lang` and `document.title` on every change, and `setSetting` writes the Device_Record and updates state; a failed write keeps the language for the session
    - `src/shell/desktop/Desktop.tsx`: wrap the island in `I18nProvider` with `navigator.language`
    - _Requirements: 6.2, 6.3_

  - [x] 5.3 Replace the module-level translators and hard-coded locales
    - `GenomeRenderer`, `RequestBar`, `NotificationCenter`, `JudgeTourCard`, `TimeSlider`, `slider-model`, `ProfileDesktop` and `src/kit/gallery.tsx` take `t` from `useI18n()` (or from the caller for non-React modules); components that already take `t` or `locale` props keep them, fed by `ProfileDesktop` from the context
    - `lab-model.ts`, `generation-label.ts`, `time-recovered.ts`, `clock-format.ts` and the `locale="en"` props in `ProfileDesktop` take `locale(...)`; `local-time.ts` and `look-detector.ts` stay as they are; formatter options such as `hourCycle` stay unchanged
    - Suggestion_Chips show the label in the UI_Language and send the English catalog string of the same key, so the Response_Cache matches in Spanish too
    - Genome titles, requests, item titles, hypotheses and user text pass through untranslated
    - `src/pages/os/kit.astro`: `?lang=es|en` first, then the Device_Record, sets the gallery's language and `<html lang>`
    - _Requirements: 6.2, 6.3, 6.4, 6.5_

  - [x] 5.4 Write example tests for the live switch
    - `src/shell/i18n/I18nProvider.test.tsx` (jsdom, `fake-indexeddb`): switching to Spanish re-renders a consumer, sets `<html lang="es">` and writes the Device_Record; a rejecting write keeps Spanish for the session
    - `src/shell/desktop/Desktop.language.test.tsx` (jsdom): with a window open, switching the language keeps the window, its position and the store records, and the Request_Bar, a Notification posted after the switch and the Simulated_Label are in Spanish; a genome title and a hypothesis stay as written; a Spanish Suggestion_Chip sends the English request
    - `src/shell/evolution-lab/lab-model.test.ts` and `src/shell/topbar/` tests (extended): the lab date and the Trial_Meter format in `es-419`
    - `src/pages/os/_index.build.test.ts` (extended): the built `/os` still passes with `lang` set at runtime
    - _Requirements: 6.2, 6.3, 6.4, 6.5_

  - [x] 5.5 Add the Language_Setting to the Settings_Window
    - `src/shell/settings/SettingsWindow.tsx`: a radio group labeled `settings.language.label` with "System", "English" and "Español", calling `setSetting`; shown in every Profile; never synced
    - `src/shell/settings/SettingsWindow.test.tsx` (extended): the three choices, each label in its own language in both UI_Languages, keyboard selection, accessible names
    - _Requirements: 6.1, 6.2, 17.2_

- [x] 6. Checkpoint - Bilingual_UI
  - `npm test`, `npm run validate` and `npm run build` all exit 0; Properties 1 and 2 run at least 100 cases each.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2_

- [x] 7. Add voice requests
  - [x] 7.1 Add the voice strings to `en.json` and `es.json`
    - `voice.start`, `voice.stop`, `voice.listening`, `voice.tooltip` (one line: the browser turns speech into text and ClayOS keeps no audio), `voice.error.denied`, `voice.error.no-speech`, `voice.error.no-mic`, `voice.error.network`, `voice.error.language`, `voice.error.other`
    - _Requirements: 7.1, 7.5, 7.6, 17.1_

  - [x] 7.2 Implement `src/shell/request-bar/voice-session.ts`
    - `VoiceState`, `VoiceError`, `VoiceEvent`, `voiceReducer`, `SpeechAdapter`, `detectSpeech(globalThis)` (`SpeechRecognition` or `webkitSpeechRecognition`, else `null`) and `createSpeechAdapter(ctor)` as in the design
    - The reducer never emits a submit; `result` writes `base + " " + transcript`; a second `press` stops and keeps the text; error codes map to `denied`, `no-speech`, `no-mic`, `network`, `language` or `other`, and `aborted` maps to none
    - The adapter sets `lang` from `localeFor(lang, "us")` or `es-419`, `interimResults = true`, `continuous = false`, `maxAlternatives = 1`, and records or sends nothing
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.6_

  - [x] 7.3 Write example tests for the voice session
    - `src/shell/request-bar/voice-session.test.ts`: press then results fill the field after the existing text; press while listening sends `stop` and keeps the text; `end` leaves the field; every error code maps as designed and keeps the field; no event sequence produces a submit; `detectSpeech` finds the prefixed constructor and returns `null` without one; the adapter receives `en-US` or `es-419` and the four settings
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

  - [x] 7.4 Implement `src/shell/request-bar/VoiceButton.tsx` and wire it into the Request_Bar
    - A 44 × 44 px `<button>` with an inline 1.8 px stroke mic SVG, `aria-label` `voice.start` or `voice.stop`, `aria-pressed` while listening, `title` and `aria-describedby` for `voice.tooltip`, and the Request_Bar's focus ring; a clay ring pulses opacity while listening and holds steady under Reduced_Motion; an error shows `voice.error.<code>` in one line with `role="status"`
    - `src/shell/request-bar/RequestBar.tsx`: render the button only when `detectSpeech(globalThis)` finds a constructor; the adapter is injectable for tests
    - `src/shell/request-bar/RequestBar.test.tsx` (extended, jsdom, fake adapter): no button without the API; Enter and Space start and stop; listening shows its state; recognized text lands in the field and nothing is sent until "Grow it"; an error line appears in both languages
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 17.2, 17.3_

- [x] 8. Checkpoint - Voice_Requests
  - `npm test`, `npm run validate` and `npm run build` all exit 0; Properties 1 and 2 run at least 100 cases each.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2_

- [x] 9. Define and check pieces (Custom_Pieces core)
  - [x] 9.1 Implement `src/core/pieces/schema.ts` and `src/core/pieces/check.ts`
    - `PIECE_MAX_BYTES`, `PieceSchema` (strict, `format: 1`, kebab `id` of at most 64, `name` of 1 to 60, `html`, optional `reads`, `writes`, `recordedWith`, `recordedAt`)
    - `PieceRejection`, `PieceCheckResult`, `utf8Length` (pure code-point arithmetic) and `pieceCheck(piece)`: a textual scan of the whole `html` (scripts, inline handlers, style blocks and text) that collects every reason with a code and a detail, covering `too-large`, `external-load`, `forbidden-element`, `forbidden-api`, `custom-cursor`, `navigation` and `computed-global` as the design's table lists them
    - `PieceCacheEntrySchema` with `recordedWith` and `recordedAt` required and a `superRefine` turning every `pieceCheck` reason into an issue
    - Imports only `zod` and `src/core/`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_

  - [x] 9.2 Implement `src/core/pieces/messages.ts`, `records.ts`, `piece-genome.ts` and `piece-cache.ts`
    - `PIECE_EVENT_NAMES`, `PieceToHostSchema`, `HostToPieceSchema`, `PIECE_PAYLOAD_MAX_BYTES` (1 KB) and `PIECE_RECORD_MAX_BYTES` (16 KB)
    - `recordFitsCollection(record, schema)`: false for a system source, true only when every key but `id` is a field, the record passes `StoreRecordSchema` and its JSON is at most 16 KB
    - `pieceGenome({ piece, request, species, version, at })` building the one-`custom`-block genome of the design
    - `lookupPieceCache(cache, text)` by `cacheKey` (move or re-export the pure `cacheKey` into `src/core/` if it lives under `src/pages/api/_birth/`, leaving a one-line re-export)
    - `src/core/pieces/index.ts` exports the module; `src/core/pieces/testing/` holds fixture Pieces (one passing piece and one per rejection code) built in code
    - _Requirements: 8.1, 9.5, 9.6, 9.7, 11.2_

  - [x] 9.3 Route the Piece_Cache in the Validation_Registry
    - `scripts/validation-registry.ts`: append `{ pattern: "src/demo/cache/pieces/**", schemaName: "piece-cache-entry", schema: PieceCacheEntrySchema }` after the existing entries, so no existing path changes its schema
    - _Requirements: 8.7_

  - [x] 9.4 Write example tests for the piece core
    - `src/core/pieces/check.test.ts`: each fixture fails with exactly its code; a piece with an external `src`, `fetch` and `cursor: none` reports all three; `data:` and `#` URLs pass; `parent.postMessage` passes and `parent.location` fails; 65 536 bytes pass and 65 537 fail, counting multi-byte characters
    - `src/core/pieces/messages.test.ts` and `records.test.ts`: unknown types, extra keys, oversized payloads and records are rejected; a record with an unknown field or for a system source does not fit
    - `src/core/pieces/piece-genome.test.ts`: the genome passes `parseAppGenome` and `isBindableGenome(…, new Set(["piece"]))` with and without bindings
    - `scripts/validation-registry.test.ts` and `scripts/validate.test.ts` (extended): a temp root with a passing Piece_Cache file passes; one with a rejected piece or without `recordedAt` fails naming the file; every existing path keeps its schema
    - `scripts/scans.test.ts` (extended): `src/core/pieces/` reports nothing in the boundary and determinism scans
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 9.5, 9.6, 11.2_

- [x] 10. Run pieces in the Piece_Frame
  - [x] 10.1 Add the piece strings and the `pieces` Collection
    - `en.json` and `es.json`: `piece.remove`, `piece.removed.title`, `piece.removed.reason`, `piece.grown.title`, `piece.grown.reason`, `piece.grow`, `piece.grow.failed.<code>` (one per Piece_Endpoint error code, `rejected` and `offline`), `piece.navigated.title`, `piece.navigated.reason`, `piece.loading`, `lab.card.piece-written`, `request-bar.suggestion-piece` (the Piece_Demo_Request)
    - `INTERNAL_COLLECTIONS` and `SHELL_COLLECTIONS` gain `pieces` with the fields `format`, `name`, `html`, `reads`, `writes`, `recordedWith`, `recordedAt`
    - `src/demo/piece-demo.ts`: `PIECE_DEMO_REQUEST = "A sketch pad I can draw on with my finger"`, equal to the English `request-bar.suggestion-piece`
    - _Requirements: 9.8, 11.3, 11.4, 11.5, 12.4, 17.1_

  - [x] 10.2 Implement `src/shell/pieces/piece-frame.ts` and `src/shell/pieces/piece-bootstrap.ts`
    - `PIECE_SANDBOX`, `PIECE_CSP`, `PieceFrameSpec` and `buildPieceFrame(piece, theme, lang)`: `srcdoc` in the design's order (doctype, `<html lang>`, `<meta charset>`, the CSP `<meta>`, a `<style>` from `cssVariablesToRootRule(theme)`, the bootstrap script, `</head><body>`, then the Piece's `html`), `referrerPolicy: "no-referrer"`, and a throw when `pieceCheck` fails
    - `piece-bootstrap.ts`: the fixed script defining `window.clay = { onData, put, delete, event }`, sending `ready` after `DOMContentLoaded`, applying `theme` messages to `document.documentElement.style`, reporting height through a `ResizeObserver`, posting with `parent.postMessage(msg, "*")`
    - _Requirements: 9.1, 9.2_

  - [x] 10.3 Implement `src/shell/pieces/piece-host.ts`
    - `PieceHostContext`, `PieceHostEvent`, `PieceHostEffect`, `PieceHostState` and the pure `pieceHostStep` as in the design: drop `fromFrame: false` and unparseable data; `ready` posts `data` with `lastReads`; `readsChanged` posts `data`; `put` emits a store put only with `block.writes`, a non-null `writesSchema` and `recordFitsCollection`; `delete` emits a remove in `block.writes` only; `event` emits the Kit_Event name and discards the payload (dropped above 1 KB); `resize` clamps to 4000; the second `load` sets `dead` and emits `teardown`, and a dead host emits nothing
    - _Requirements: 9.4, 9.5, 9.6, 9.7_

  - [x] 10.4 Write property test for the piece cage
    - **Property 3: A custom piece is always caged and can only touch its own `writes` Collection**
    - `src/shell/pieces/piece-host.prop.test.ts`, `numRuns` at least 100: Pieces assembled from safe HTML, CSS and JS fragments and filtered by `pieceCheck`; any theme and UI_Language; contexts with and without `writes` and any Collection schema; sequences of host events from `fc.oneof` over arbitrary JSON, `fromFrame: false` messages, valid and malformed `put`, `delete`, `event`, `resize` and `ready` messages, `readsChanged` and `load`
    - Checks: `buildPieceFrame` returns `sandbox === "allow-scripts"`, the CSP `<meta>` with exactly `PIECE_CSP` right after `<meta charset>`, and no other attribute; every `put` effect targets `block.writes`, comes from a parsed frame message and fits; every `remove` targets `block.writes` from a parsed frame `delete`; no `put` or `remove` for a block without `writes` or after the host is dead; every `post` is `data` with exactly the latest `readsChanged` records or `theme`
    - **Validates: Requirements 9.9, 9.1, 9.4, 9.5, 9.6, 9.7**

  - [x] 10.5 Implement `src/shell/pieces/PieceBlock.tsx` and render pieces
    - `src/shell/pieces/use-piece-store.ts`: `usePieceStore(profileId)` subscribing to the `pieces` Collection
    - `src/shell/renderer/render-genome.ts`: `resolveBlocks(input, pieces)` resolves a `custom` block whose Piece passes `pieceCheck` to `{ kind: "piece-frame", block, piece }`, and every other `custom` block keeps `STILL_GROWING_KEY`
    - `PieceBlock.tsx`: the block header with "Remove this piece" (44 px), one `<iframe>` spread from `buildPieceFrame` with no other attributes, `fromFrame` from `event.source === iframe.contentWindow`, effects executed through the same `store`, `profileId` and Fitness sink as the kit pieces, the height from `resize` with a min-height until `ready`, a `teardown` that removes the frame and the Piece and posts `piece.navigated`, and remove with an Undo that puts the record back
    - `GenomeRenderer.tsx`: passes the Piece_Store map and renders `PieceBlock` for `piece-frame`
    - _Requirements: 9.2, 9.3, 9.6, 9.7, 9.8, 17.2_

  - [x] 10.6 Write example tests for the frame and the renderer
    - `src/shell/pieces/piece-frame.test.ts`: the `srcdoc` order, the theme rule and the throw on a failing piece
    - `src/shell/pieces/piece-host.test.ts`: ready then data, a fitting put, a put without `writes`, a delete, a second load tearing down
    - `src/shell/renderer/render-genome.test.ts` (extended): a passing, a failing and a missing Piece resolve as designed
    - `src/shell/pieces/PieceBlock.test.tsx` (jsdom): the iframe carries only `sandbox`, `srcdoc`, `title` and `referrerpolicy`; a message from another `source` is ignored; "Remove this piece" shows the still-growing line and Undo restores the frame
    - `scripts/scans.test.ts` (extended): `srcdoc` appears in `src/` only in `src/shell/pieces/piece-frame.ts`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.6, 9.7, 9.8_

- [x] 11. Build `POST /api/piece`
  - [x] 11.1 Extend the guards for pieces
    - `src/pages/api/_guard/usage-store.ts`: `ModelBoundKind` gains `"piece"`
    - `src/pages/api/_guard/spend-guard.ts`: `PIECE_DAILY_CAP = 5` and the `piece` branch of `checkModelBound` (the demo Profile against `DEMO_DAILY_CEILING`, an Own_Profile against the cap)
    - `src/pages/api/_guard/rate-limiter.ts`: an optional `limit` argument, defaulting to today's value, so the sync bucket can use its own
    - _Requirements: 10.2_

  - [x] 11.2 Implement `src/pages/api/_piece/` and `src/pages/api/piece.ts`
    - `piece-request.ts`: `PIECE_MAX_BODY_BYTES` (16 KB) and the strict `PieceRequestSchema`
    - `piece-answer.ts`: `PIECE_ERROR_CODES` and `PieceAnswerSchema`
    - `piece-prompt.ts`: the Fixed_Prompt (the Piece_Check rules in words, the `clay` API, the 16 KB target, the CSS variable names, the system cursor rule, the four designed states) marked for prompt caching, and a Request_Context of `text`, `needs` and the Offered_Collections' names and fields only
    - `piece-pipeline.ts`: `ai.complete` with `z.toJSONSchema` of `{ name, html, reads?, writes? }` (`reads`/`writes` as enums of the offered names); set `id = <toSpecies(text)>-piece` and `format: 1`; check offered names and no system-source `writes`; `PieceSchema` and `pieceCheck`; one repair with the rejection codes only when at least 25 s of the 50 s budget remain; else `piece_rejected`
    - `handle-piece.ts`: `PieceHandlerDeps` and `handlePiece` in the fixed order (method, `readCapped`, strict parse, Piece_Cache hit for any Profile, `checkModelBound({ kind: "piece" })`, `cache_only` on a miss in Cache_Only_Mode, `recordModelBound`, pipeline); auth and spend failures enter Cache_Only_Mode until the end of the UTC day; every response through `respond`/`typedError`, logs through `logLine` with no html, request text or key
    - `piece.ts`: the Astro route building the deps from `readServerEnv`, the instance usage store, the bundled Piece_Cache and the Anthropic adapter
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

  - [x] 11.3 Write example tests for the piece endpoint
    - `src/pages/api/_piece/handle-piece.test.ts` (`FakeAiProvider`, fixed Clock, in-memory usage): 405, 413, 400 for an unknown field; a Piece_Cache hit answers with no provider call and no usage count, in Cache_Only_Mode too; a miss in Cache_Only_Mode answers `cache_only`; the sixth Own_Profile piece of the day answers `daily_cap_reached` while births are not counted; a first answer failing `pieceCheck` then a passing repair answers `model`; two failures answer `piece_rejected`; no repair when the budget is short; the Request_Context holds no record values; a fake key never appears in a body or a log line; an auth failure enters Cache_Only_Mode
    - `src/pages/api/_guard/guards.test.ts` (extended): the `piece` kind and the rate limiter's custom limit
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

- [x] 12. Grow unborn species and record the piece demo
  - [x] 12.1 Widen `CacheEntrySchema` to the Birth_Answer union
    - `src/pages/api/_birth/response-cache.ts`: `answer` becomes `BirthAnswerSchema` with the same model-origin refinement
    - `handle-birth.ts` and `src/ai/birth-client.ts`: stamp a genome only for a Born_Answer and return a cached Not_Yet_Answer as it is
    - _Requirements: 12.3_

  - [x] 12.2 Implement `src/ai/piece-client.ts` and the bundled Piece_Cache
    - `createPieceClient({ fetch, bundled })`: the bundled Piece_Cache by Cache_Key first, then `POST /api/piece` with a 50 s timeout, returning a `PieceAnswer`, a Typed_Error or `failed`
    - `src/ai/bundled-cache.ts`: `BUNDLED_PIECES` from `src/demo/cache/pieces/` and `PIECE_DEMO_READY` (true only when the Response_Cache answers `PIECE_DEMO_REQUEST` with a Not_Yet_Answer and `lookupPieceCache` finds its Piece)
    - _Requirements: 11.2, 12.4_

  - [x] 12.3 Implement `src/shell/pieces/grow-piece.ts`
    - `growUnborn(record, deps)`: the Offered_Collections (the Profile's bindable Collections plus `{ name: <species>, fields: ["value", "at"], systemSource: false }` unless that name exists), the Piece_Client call, `pieceCheck` on the device, a unique id in the Piece_Store, the Piece_Collection defined only when bound, the `pieces` record, `pieceGenome` with `nextVersion`, a Spec 3 birth save (`apps` record, `addNewborn`, Dock, window), removing the `unborn` record, and `piece.grown.*` with an Undo that removes the app and the Piece and puts the `unborn` record back
    - A Typed_Error, `failed` or a device-side rejection returns `{ ok: false, reasonKey }` and leaves every record unchanged
    - _Requirements: 11.2, 11.3, 11.4_

  - [x] 12.4 Add `--only=pieces` to the Record_Cache_Script
    - `scripts/record-only.ts`: `RECORD_GROUPS` gains `"pieces"` (recorded last); a run without `--only` keeps births, mutations and visual
    - `scripts/record-cache.ts`: `recordPieces(ctx)` runs the real birth pipeline on `PIECE_DEMO_REQUEST`; a non-Not_Yet answer is reported and nothing is written; otherwise the real piece pipeline with its `needs` and the demo Offered_Collections; on success writes `src/demo/cache/birth/sketch-pad.json` and `src/demo/cache/pieces/sketch-pad.json` (with `recordedWith` and `recordedAt`) and nothing else; a piece rejected after the repair writes neither file and exits non-zero
    - Reuse the safe-file-name and redaction helpers; never print the key
    - _Requirements: 12.1, 12.2, 12.3_

  - [x] 12.5 Write example tests for growing and recording
    - `src/ai/piece-client.test.ts`: a bundled hit makes no fetch; a miss POSTs and returns the answer; a network failure returns `failed`
    - `src/shell/pieces/grow-piece.test.ts` (in-memory store, fake client): success writes the Piece, the Piece_Collection, the app and removes the unborn record; Undo restores the unborn record and removes the rest; each failure keeps the Unborn_Species and gives its reason key; an id collision gets a suffix
    - `src/pages/api/_birth/handle-birth.test.ts` and `src/ai/birth-client.test.ts` (extended): a cached Not_Yet_Answer passes through unstamped
    - `scripts/record-only.test.ts` and `scripts/record-cache.test.ts` (extended, temp dirs, `FakeAiProvider`): `--only=pieces` parses; the Not_Yet path writes exactly the two files with `recordedWith` and `recordedAt`; a buildable answer writes nothing; a rejected piece writes nothing; other cache files are byte-identical
    - `src/core/evolution/` mutation operator tests (extended): a `custom` block survives every Mutation_Operator and no operator adds one
    - _Requirements: 11.2, 11.3, 11.4, 11.6, 12.1, 12.2, 12.3_

  - [x] 12.6 Wire growing and the piece chip into the shell
    - `src/shell/evolution-lab/UnbornList.tsx`: "Try growing it" on every Unborn_Species, a busy state while it grows, and one line `piece.grow.failed.<code>` on its card after a failure
    - `src/shell/evolution-lab/SpecimenCard.tsx`: `lab.card.piece-written` on a genome with a `custom` block
    - `src/shell/request-bar/RequestBar.tsx`: a fourth Suggestion_Chip `request-bar.suggestion-piece` only when `PIECE_DEMO_READY`, sending the English request
    - `ProfileDesktop.tsx`: passes the Piece_Client and `growUnborn` deps
    - `.kiro/agents/demo-keeper.md`: a check that the Piece_Cache holds an entry for the Piece_Demo_Request that passes the Piece_Check with `recordedWith` and `recordedAt`, naming `npm run record-cache -- --only=pieces` as the fix
    - _Requirements: 11.1, 11.4, 11.5, 12.4, 12.5, 17.2_

  - [x] 12.7 Write example tests for the piece surfaces
    - `src/shell/evolution-lab/EvolutionLab.test.tsx` (extended): every Unborn_Species shows "Try growing it"; a failure shows its line; a Specimen_Card with a `custom` block shows the piece-written line
    - `src/shell/request-bar/RequestBar.test.tsx` (extended): the piece chip is absent when `PIECE_DEMO_READY` is false and present when true
    - `src/shell/desktop/Desktop.birth.test.tsx` (extended, fixture Bundled_Cache with a Not_Yet_Answer and a fixture Piece): growing the unborn species opens the app with a Piece_Frame and posts the Notification; Undo returns the Unborn_Species
    - _Requirements: 11.1, 11.3, 11.4, 11.5, 12.4_

- [x] 13. Checkpoint - Custom_Pieces
  - `npm test`, `npm run validate` and `npm run build` all exit 0; Properties 1 to 3 run at least 100 cases each; the `srcdoc` scan and the custom-cursor scan pass. The piece chip stays hidden until the user records the piece cache by hand.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 14. Define the sync formats (Live_Phone core)
  - [x] 14.1 Implement `src/core/sync/envelope.ts` and `src/core/sync/pair-link.ts`
    - `SYNC_ROOM_CHARS`, `SYNC_CT_MIN_BYTES`, `SYNC_CT_MAX_BYTES`, `SYNC_MAX_BODY_BYTES`, `Base64Url`, `decodedLength` (null for a length of 1 mod 4 or nonzero padding bits), the strict `SyncEnvelopeSchema` and `syncAad(room, version)`
    - `encodePairFragment(roomId, key)` (`pair=<room>.<key>`) and `decodePairFragment(hash)` (22 and 43 base64url characters, else `null`)
    - Imports only `zod` and `src/core/`; no cryptography in `src/core/sync/`
    - _Requirements: 13.2, 13.3, 15.2_

  - [x] 14.2 Implement `src/core/sync/snapshot.ts`
    - `JournalEntry`, `SyncSnapshotSchema`, `SYNC_EXCLUDED` (`sync-journal`, `demo-week`), `buildSnapshot` (every non-system Collection of the paired Profile except the excluded ones, `changedAt` from the journal or the epoch, tombstones from deleted journal entries) and `mergeSnapshot` (last writer wins per `(collection, id)`; on equal instants a tombstone wins, then the larger canonical JSON; schema-conflicting Collections and records that fail `StoreRecordSchema` or have unknown fields go to `rejected`)
    - _Requirements: 14.4, 16.1_

  - [x] 14.3 Write example tests for the sync core
    - `src/core/sync/envelope.test.ts`: a 12-byte `iv` passes and 11 or 13 fail; `ct` of 15, 16, 512 KB and 512 KB + 1 bytes; a non-canonical base64url string fails; extra keys fail; `syncAad` format
    - `src/core/sync/pair-link.test.ts`: round trip; wrong lengths, alphabets and prefixes return `null`
    - `src/core/sync/snapshot.test.ts`: later wins; a tombstone wins a tie; fixed examples of commutativity, associativity and idempotence; a schema conflict and an invalid record land in `rejected`; the snapshot excludes `sync-journal` and `demo-week` and includes `apps`, `unborn`, `pieces` and the evolution records
    - `scripts/scans.test.ts` (extended): `src/core/sync/` reports nothing
    - _Requirements: 13.3, 14.4, 15.2, 16.1_

- [x] 15. Build the sync relay
  - [x] 15.1 Implement `src/pages/api/_sync/room-store.ts`
    - Add the `@vercel/blob` dependency (latest 2.x, at least 2.6.1)
    - `StoredRoom`, `RoomStore`, `createMemoryRoomStore()` (with `snapshot()`) and `createBlobRoomStore(token)`: `put("sync/<room>.json", …, { access: "private", allowOverwrite, ifMatch, ttlDays: 60, contentType: "application/json", addRandomSuffix: false, token })` with `allowOverwrite: false` for a new room, `BlobPreconditionFailedError` and "already exists" mapped to `"conflict"`, and `get(…, { access: "private", useCache: false, token })` parsed with `SyncEnvelopeSchema` (an unparseable stored body reads as empty)
    - _Requirements: 15.3, 15.4, 15.7_

  - [x] 15.2 Implement `src/pages/api/_sync/handle-sync.ts` and `src/pages/api/sync.ts`
    - `SYNC_IP_HOURLY_LIMIT` (360), `SYNC_ERROR_CODES`, `SyncHandlerDeps`, `readSyncToken` (`BLOB_READ_WRITE_TOKEN`, trimmed) and `handleSync`: an empty token answers `sync_not_configured` (503) to everything; `GET` answers `{ configured: true }`, `GET ?room=` answers `{ envelope }` or 204; `POST` in the design's order (method, sync rate-limit bucket, `readCapped`, fatal `TextDecoder`, `JSON.parse`, `SyncEnvelopeSchema`, read, version check, conditional write, `409 sync_conflict { storedVersion }` on a stale version or a lost race, `200 { version }`)
    - Never decrypts; logs only `{ endpoint: "sync", outcome, bytes }` through `logLine` with the token as the redaction key; Blob errors answer `502 sync_unavailable`; every body through `respond`/`typedError`
    - `sync.ts` builds the Blob RoomStore only when the token is set and uses a separate `InMemoryUsageStore` for the sync bucket, never touching AI counts
    - `.env.example`: `BLOB_READ_WRITE_TOKEN=` with a comment that it is set by hand in Vercel after creating a private Blob store
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 17.4_

  - [x] 15.3 Write property test for the relay
    - **Property 4: The relay stores nothing but strict AES-GCM envelopes**
    - `src/pages/api/_sync/handle-sync.prop.test.ts`, `numRuns` at least 100: prior RoomStore contents from `createMemoryRoomStore`; bodies from valid envelopes (random bytes to base64url), single-field mutations (wrong `v` or `alg`, bad room length or alphabet, non-canonical or wrong-length `iv`, `ct` under 16 bytes or over 512 KB, non-positive or non-integer `version`), extra and missing keys, arbitrary JSON and arbitrary byte arrays
    - Checks: the RoomStore changes only when the body parses with `SyncEnvelopeSchema` and its `version` is greater than the stored one, and then holds a value deep-equal to the parsed envelope; every other body gets `invalid_input`, `too_large` or `sync_conflict` with no stack trace or token, and leaves the RoomStore deep-equal to before
    - **Validates: Requirements 15.8, 15.2, 15.3**

  - [x] 15.4 Write example tests for the relay
    - `src/pages/api/_sync/handle-sync.test.ts`: no token answers 503 for GET and POST; GET configured, empty room 204, latest envelope; a stale version answers 409 with `storedVersion`; a lost race maps to 409; the 361st request of the hour answers `rate_limited` and AI usage counts stay unchanged; the log line holds no `ct` and no token
    - `src/pages/api/_sync/room-store.test.ts` (mocked `@vercel/blob`): the adapter passes `access: "private"`, `ttlDays: 60`, `ifMatch`, `useCache: false` and `allowOverwrite: false` for a new room; a precondition failure maps to `"conflict"`; a Blob error maps to `sync_unavailable` through the handler
    - `scripts/docs.test.ts` or a new `.env.example` test: `BLOB_READ_WRITE_TOKEN` is listed with no value
    - _Requirements: 15.1, 15.3, 15.4, 15.5, 15.6, 15.7, 17.4_

- [x] 16. Sync the phone on the device
  - [x] 16.1 Add the sync records and strings
    - `src/shell/profile/device-record.ts`: `PairingSchema`, `SyncStateSchema`, and `pairing` and `syncState` as `exactOptional()` keys of `DeviceRecordSchema`; old records still parse
    - `INTERNAL_COLLECTIONS` and `SHELL_COLLECTIONS` gain `sync-journal` with `collection`, `recordId`, `changedAt`, `deleted`
    - `en.json` and `es.json`: every `sync.*` key of the design's catalog table (`title`, `pair`, `qr.warning`, `replace.confirm`, `join.title`, `join.reason`, `join.confirm`, `unpair`, `unpair.note`, `not-configured`, `needs-own`, `app-arrived.title`, `app-arrived.reason`, `status.<kind>` and `status.failing.<reason>`)
    - _Requirements: 13.1, 13.2, 13.5, 13.6, 14.6, 16.2, 16.3, 17.1_

  - [x] 16.2 Implement `src/shell/sync/sync-crypto.ts`
    - `generatePairing(profileId, now)` (room from `getRandomValues(16)`, key from `generateKey` AES-GCM 256 and `exportKey("raw")`), `sealSnapshot(snapshot, pairing, version)` (UTF-8 JSON, a fresh 12-byte `iv` per envelope, `additionalData = syncAad(room, version)`) and `openEnvelope(envelope, pairing)` returning `decrypt`, `parse` or `room` on failure
    - _Requirements: 14.1, 14.2, 14.3_

  - [x] 16.3 Implement `src/shell/sync/journaled-store.ts`
    - `createJournaledStore(store, clock, profileId)`: `put`/`remove` also write `sync-journal/<collection>/<id>` with `clock.now()`; writes to `sync-journal` are not journaled; `journal()`; `applyRemote(changes)` writes through the raw store and journals with the remote `changedAt`; a change callback for the sync engine
    - Every Own_Profile's store goes through the wrapper from boot (wired in `ProfileDesktop` in task 16.6)
    - _Requirements: 14.4, 14.5, 16.4_

  - [x] 16.4 Implement `src/ai/sync-client.ts` and `src/shell/sync/sync-engine.ts`
    - `sync-client.ts`: the `SyncTransport` over `GET`/`POST /api/sync`, mapping 409, 429, 5xx and network failures to typed results, sending only envelopes
    - `sync-engine.ts`: `SyncEngineDeps`, `SyncStatus`, `SyncFailure` and `createSyncEngine` as in the design: a 5 s trailing push, `version = known + 1`, up to 3 conflict rounds of pull, merge and push `storedVersion + 1`, no send above 512 KB (`too-large`); pulls on start, on visible, on focus and every 30 s while visible; `applyRemote` then `onMerged` when the merge changed anything; a push when the local side held something the remote lacked; `offline`, `server` or `rate-limited` statuses that leave local data and the journal untouched; `knownVersion` and `lastSyncedAt` kept in the Device_Record's `syncState`
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 16.4_

  - [x] 16.5 Write example tests for the crypto, the journal and the engine
    - `src/shell/sync/sync-crypto.test.ts` (Node Web Crypto): seal and open round trip; two seals of one snapshot have different `iv`s; a wrong key, a wrong room and a wrong version fail; the envelope passes `SyncEnvelopeSchema`
    - `src/shell/sync/journaled-store.test.ts`: puts and removes journal with the clock; `applyRemote` keeps the remote instant and triggers no local change callback
    - `src/shell/sync/sync-engine.test.ts` (scripted Clock, fake scheduler, visibility and transport): one push per 5 s burst; pulls every 30 s only while visible and on focus; a 409 leads to pull, merge and a push of `storedVersion + 1`; a decrypt failure keeps local data and shows `failing / decrypt`; offline then online pushes the pending change; a too-large snapshot is not sent; a transport spy only ever receives envelopes
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 16.4_

  - [x] 16.6 Implement pairing and wire sync into the shell
    - `src/shell/sync/pairing-host.ts`: `configured()`, `pair(activeProfileId)` (refusing the demo Profile and an unconfigured server, asking before replacing an existing Pairing, then `generatePairing`, the Device_Record write, the engine start and a first push), `join(fragment)` (writes `Pairing` with `profileId: null` and `replacedOwnProfileId`, starts the engine, adopts `snapshot.profileId` on the first opened snapshot by defining the shell Collections, applying it, setting `activeProfileId` and `ownProfileId`, and remounting) and `unpair()` (stops the engine, deletes `pairing` and `syncState`, restores `replacedOwnProfileId`)
    - `src/pages/os/index.astro`: an inline script first in `<head>` that moves a `#pair=` value into a non-enumerable `window.__clayPair` and calls `history.replaceState` before any module or the Service_Worker registration runs; the island reads and deletes it, drops an invalid value, and shows the join confirmation (Pair / Not now)
    - `src/shell/sync/PairPanel.tsx`: `sync.not-configured` with no controls, `sync.needs-own` with "Start your own ClayOS" in the demo Profile, otherwise "Pair a phone", the Pair_QR from `qrSvg(location.origin + "/os#" + encodePairFragment(...))` in CSS variable colors with `sync.qr.warning` below it (the key never rendered as text, copied, logged or sent), "Unpair" with `sync.unpair.note`, and the Sync_Status line with `Intl` time in the UI_Language
    - `SettingsWindow.tsx`: the PairPanel; `ProfileDesktop.tsx`: the Journaled_Store for Own_Profiles, the engine, `onMerged` posting `sync.app-arrived` and adding the Dock tile for each new `apps` record, and the Spec 6 remount with reopened windows when an Internal_Collection changed
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 14.6, 16.1, 16.2, 16.3, 17.2, 17.3_

  - [x] 16.7 Write example tests for pairing and the synced Desktop
    - `src/shell/sync/pairing-host.test.ts` (`fake-indexeddb`, memory transport): pair writes one Pairing; pairing again asks and replaces; the demo Profile is refused; join adopts the snapshot's Profile id; unpair restores `replacedOwnProfileId` and keeps the synced records
    - `src/pages/os/_index.test.ts` (extended, jsdom): the inline stripper clears the fragment and leaves `window.__clayPair` before any module script; an invalid fragment stores nothing and shows no dialog
    - `src/shell/sync/PairPanel.test.tsx` (jsdom): the not-configured line, the needs-own line, the QR with its warning and no key text in the DOM, Unpair with its note, status strings in both languages
    - `src/shell/desktop/Desktop.sync.test.tsx` (jsdom, two Desktops over one `createMemoryRoomStore`-backed transport, scripted Clock): an app born on the first appears in the second's Dock with the arrival Notification; the Device_Record and the Language_Setting never travel; a `fetch` spy never sees the key, the room key fragment or plaintext records
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 14.2, 14.6, 16.1, 16.2, 16.3_

- [x] 17. Checkpoint - Live_Phone
  - `npm test`, `npm run validate` and `npm run build` all exit 0 with no `BLOB_READ_WRITE_TOKEN` set; Properties 1 to 4 run at least 100 cases each; the Settings_Window shows the not-configured line.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2, 15.1_

- [x] 18. Document the extras
  - [x] 18.1 Add the README sections
    - `README.md`: one short section per extra with how to try it in the demo: "Hybrids" (Evolution lab, Cross with…, Undo), "Español" (the Language_Setting in Settings), "Voice requests" (the mic in the request bar, where the browser supports it, and that ClayOS keeps no audio), "Pieces written by the model" (the Piece_Demo_Request chip, "Try growing it", "Remove this piece", the sandbox in one paragraph and the residual risk in one line), "Live phone" (pairing by QR, end-to-end encryption, and the hand steps: create a private Vercel Blob store, set `BLOB_READ_WRITE_TOKEN` in Vercel, redeploy)
    - "Recording the piece cache": `npm run record-cache -- --only=pieces` with a real key, run by hand, and that the chip appears only after both entries exist
    - _Requirements: 18.1, 18.2_

  - [x] 18.2 Write guard tests for the docs and the new surfaces
    - `scripts/docs.test.ts` (extended): the README has the five sections, names `BLOB_READ_WRITE_TOKEN` and the Blob steps, and `npm run record-cache -- --only=pieces`
    - `scripts/polish.test.ts` (extended): no hex, `rgb(` or `hsl(` color literal and only scale font sizes in `src/shell/hybrids/`, `src/shell/i18n/`, `src/shell/pieces/`, `src/shell/sync/`, `CrossControl.tsx` and `VoiceButton.tsx`
    - `scripts/scans.test.ts` (extended): the custom-cursor scan covers the new folders; no new file holds a string shaped like an Anthropic key or a Blob token
    - _Requirements: 17.2, 17.3, 17.4, 18.1, 18.2_

- [x] 19. Demo_Keeper_Run and completion
  - [x] 19.0 Give pieces model limits that fit a real piece
    - Added after the first real recording: `npm run record-cache -- --only=pieces` with a real key wrote nothing ("the piece was model_unavailable"). A diagnostic run of `runPiece` for the Piece_Demo_Request with the real adapter ended in one provider failure after 39 s: `empty_output — The model stopped with max_tokens`. Cause: `src/pages/api/_ai/anthropic-adapter.ts` applies one `MAX_OUTPUT_TOKENS` (4096) and one `CALL_TIMEOUT_MS` (20 s) to every call; a Piece (html, css and js up to the Piece_Check size cap) needs more of both
    - Let a provider call carry optional `maxTokens` and `timeoutMs` (on the AiProvider input), defaulting to today's values so birth, mutation and visual calls are unchanged; the piece pipeline passes a larger output cap and a per-call timeout taken from its remaining budget
    - Size `PIECE_TIMEOUT_MS` (server `src/pages/api/_piece/piece-pipeline.ts` and client `src/ai/piece-client.ts`) and the function `maxDuration` in `astro.config.mjs` so one real piece call plus the fallback fits; keep them consistent with each other and with Vercel's limits, and keep the piece prompt asking for compact code
    - Tests: the adapter sends the per-call `max_tokens` and timeout when given and the old defaults otherwise; the piece pipeline passes its values; existing tests stay green
    - Then stop and ask the user to run `npm run record-cache -- --only=pieces` again by hand before 19.1 reruns the Demo_Keeper; never write a cache entry by hand
    - _Requirements: 10.1, 12.2, 12.5_

  - [x] 19.1 Run the Demo_Keeper and fix every FAIL
    - Invoke the `demo-keeper` agent on the finished code and write its full report (PASS or FAIL with evidence per check) to `.kiro/specs/clayos-extras/demo-keeper-report.md`
    - For each FAIL, apply the smallest fix, record it under that run, then run the Demo_Keeper again and append the new report; repeat until the latest run reports PASS for every check
    - A FAIL of the piece cache check needs a recording with a real key: stop and ask the user to run `npm run record-cache -- --only=pieces` by hand, then rerun the Demo_Keeper; never write a cache entry by hand
    - _Requirements: 12.5, 18.3_

  - [x] 19.2 Final checkpoint - extras complete
    - On the code of the latest all-PASS Demo_Keeper_Run, `npm test`, `npm run validate` and `npm run build` each exit 0 with no environment variables set (no `ANTHROPIC_API_KEY`, no `BLOB_READ_WRITE_TOKEN`); Properties 1 to 4 run at least 100 cases each. Never print or read `.env`.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.4, 18.3, 18.4_

- [x] 20. Fix two problems found in the browser preview of the finished build
  - [x] 20.1 Make the recorded piece demo actually grow on the Desktop
    - Found in a preview of `.vercel/output/static` (built after 19.2): Request_Bar chip "A sketch pad I can draw on with my finger" → Not_Yet card → Evolution lab → Unborn species → "Try growing it" shows "The piece I wrote didn't pass my checks" and no Piece_Frame appears, with no network call. Cause: `scripts/record-cache.ts` offers and names the species `sketch-pad` (`PIECE_DEMO_SPECIES`), so the recorded piece reads and writes `sketch-pad`, but `growUnborn` in `src/shell/pieces/grow-piece.ts` derives the species `a-sketch-pad` from the request and only offers that Collection, so the device-side binding check rejects the cached piece
    - Move the species rule into one pure exported function in `src/core/pieces/` and use it in both `growUnborn` and the Record_Cache_Script, so a recorded piece always binds to the Collection the shell offers; keep the cache file name stable or update every reference to it
    - Add an example test that grows the Piece_Demo_Request from the bundled Piece_Cache through `growUnborn` (FakeAiProvider not called, no network) and gets `ok: true` with the piece's `reads`/`writes` equal to the offered species Collection; extend the `demo-keeper` piece-cache check (`.kiro/agents/demo-keeper.md`) to say the recorded piece's `reads`/`writes` must equal that species
    - The current `src/demo/cache/pieces/sketch-pad.json` was recorded with the old species, so after the change stop and ask the user to run `npm run record-cache -- --only=pieces` again by hand; never edit or write a cache entry by hand
    - _Requirements: 11.2, 11.3, 12.2, 12.5_
  - [x] 20.2 No environment notification on first open when nothing moved
    - Found in the same preview: opening `/os` for the first time at midday shows "Switched to your Everyday environment — It's 15:42, so every app is back in its usual place." with Undo, although no app moved and the user did nothing. `applySwitch` in `src/shell/environments/environment-host.ts` notifies for the first `stepEnvironment` result after boot
    - The first environment chosen at boot (no previous environment, or the same environment as last time) is applied silently: Top_Bar label and arrangement as today, no notification, nothing to undo; later switches notify exactly as now; the Simulated_Week log is unchanged
    - Example tests for both cases (silent first application; a later switch still notifies with Undo)
    - _Requirements: Spec 6 environment notifications (no change to their wording)_
  - [x] 20.3 Checkpoint - preview fixes
    - After the user's new recording: rerun the Demo_Keeper and append the report; `npm test`, `npm run validate` and `npm run build` exit 0 with no environment variables set. Ask the user if questions arise.

- [x] 21. Remove the decorative dots from every window title bar
  - [x] 21.1 One close control, no fake window buttons
    - User feedback on the live site: the three colored dots at the left of each window's title bar (`src/shell/desktop/TitleBar.tsx`, clay/honey/sage) look like macOS window buttons but do nothing, while the real close control is the X on the right. This reads as broken.
    - Stop rendering the three dots. Keep the App_Title, the Generation_Label, the `actions` slot, the X close button (44px target, its aria-label) and drag-to-move from the bar exactly as they are; check the spacing still lines up with the window padding.
    - Keep the `--clay-dot-*` tokens: the Environment chip in the Top_Bar still uses them.
    - Update `.kiro/steering/design-language.md` (the Window line) so it no longer asks for three dots, and fix any design text in `.kiro/specs/*/design.md` that describes them.
    - Example test for `TitleBar`: no decorative dots are rendered and there is exactly one close button; existing tests stay green.
    - _Requirements: 17.2_
  - [x] 21.2 Checkpoint - title bar
    - `npm test`, `npm run validate` and `npm run build` exit 0 with no environment variables set. Ask the user if questions arise.

- [ ] 22. Make born apps really different from each other
  - [ ] 22.1 Give the kit pieces props that create variety
    - User feedback on the live site: apps born from very different requests look almost identical. Live probes on 2026-12-03 confirm it: "a habit tracker for reading 20 pages a day", "a budget for my trip to New York" and "a recipe book" came back as form + text + chart + list (or form + text + cards) with no titles and the same look. Causes: the birth prompt forces "pick the Birth_Template closest to the request… Do not invent a layout from scratch", and the eight kit pieces (`KIT_PIECES` in `src/pages/api/_birth/kit-pieces.ts`) have almost no props that change how a block looks
    - Add optional props, documented in `.kiro/steering/genome-format.md`, validated in the genome schema and honoured by the renderer, all backward compatible (every existing and cached genome stays valid and renders the same): a block `title`; chart `kind` ("bars" | "line" | "progress") and `goal` (number, drawn as a target line or a ring); list `style` ("checklist" | "compact" | "timeline"); cards `layout` ("grid" | "stack") and `accentField`; text `style` ("plain" | "stat", a big number with a label); form `submitLabel`; and an app-level `accent` chosen from the current Visual DNA palette tokens (never a raw color), used for the window header strip and the dock tile
    - Keep AA contrast through the existing visual checks; no custom cursor; strings stay in the catalogs
    - Tests: schema accepts and rejects the new props; renderer examples for each new style; every demo and cached genome still validates
    - _Requirements: 17.2, 17.3_
  - [ ] 22.2 Let the birth prompt compose instead of copy
    - Rewrite the instructions in `src/pages/api/_birth/prompt.ts`: the Birth_Templates become examples of good apps, not a mold; the model composes blocks, their order and the new props from the request's main action (a timer-first app starts with the timer; a collection such as recipes, books or places uses cards; a goal such as "20 pages a day" uses a progress chart with that goal; a budget uses a stat total and a line or bars chart), uses the person's own words for titles, field names and units, and only falls back to the form + text + chart + list shape when it truly fits. `template` in the model output becomes optional (or "none")
    - `KIT_PIECES` is shared with the mutation prompt, so mutations can now change these props too; keep both Fixed_Prompts byte-stable within a build
    - Tests: prompt snapshot or content tests updated; the output schema accepts genomes without a template
    - _Requirements: 3.1 of the birth spec (clayos-birth), 17.2_
  - [ ] 22.3 Measure variety with the real model
    - Extend `scripts/birth-check.ts` with a variety report over its requests: for each answer print the block-type sequence and the new props used, and report the share of answers that repeat the single most common block-type sequence; the check fails if that share is above 30%. Unit-test the variety scoring with fake answers
    - Then stop and ask the user to run `npm run birth-check` with a real key (it is run by hand); never call the model from tests
    - _Requirements: 17.2_
  - [ ] 22.4 Checkpoint - varied births
    - After the user's birth-check run: `npm test`, `npm run validate` and `npm run build` exit 0 with no environment variables set; rerun the Demo_Keeper and append its report; the demo path still answers from the recorded caches. Ask the user if questions arise.

## Notes

- Every task is required, tests included, matching Specs 4 to 7: no task carries the optional `*` marker.
- Testing budget: exactly the four design properties (task 1.4 for Property 1, 4.3 for Property 2, 10.4 for Property 3 and 15.3 for Property 4), each with at least 100 runs and the property tag, placed in the extra whose code it tests, plus the example tests per surface that the design's Testing Strategy lists. No other property tests.
- Build order and visibility: each extra ends with a checkpoint (tasks 3, 6, 8, 13, 17) before the next one starts. The visible control of each extra is wired in its last implementation task (2.5, 5.5, 7.4, 12.6, 16.6), so no earlier task leaves a control on `/os` for unfinished work.
- Design deviations kept from design.md for review: notifications already on screen keep the language they were posted in; the Piece_Check adds the `navigation` and `computed-global` codes beyond Requirement 8.4; a navigating Piece_Frame is torn down; Suggestion_Chips send the English request in both languages; the landing page stays in English.
- Done by hand, outside this plan: `npm run record-cache -- --only=pieces` with a real key (asked for in 19.1 if the Demo_Keeper needs it), creating the private Vercel Blob store, setting `BLOB_READ_WRITE_TOKEN` in Vercel, and deploying.
- Hooks: `tests-after-task` runs `npm test` after every task, so each task leaves the suite green; `validate-genomes` runs `npm run validate` on saves under `src/demo/`, which is why the Piece_Cache registry entry (9.3) lands before any recording; `no-custom-cursor` checks saved `src/` files.
- Boundaries: `src/core/evolution/crossover.ts`, `src/core/evolution/hybrid-text.ts`, `src/core/pieces/**` and `src/core/sync/**` import only `zod` and `src/core/`; Web Crypto lives in `src/shell/sync/sync-crypto.ts`; `src/shell/pieces/piece-frame.ts` is the only module that places a Piece's `html` in a document.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4", "1.5", "2.1"] },
    { "id": 4, "tasks": ["2.2", "2.3"] },
    { "id": 5, "tasks": ["2.4"] },
    { "id": 6, "tasks": ["2.5"] },
    { "id": 7, "tasks": ["2.6"] },
    { "id": 8, "tasks": ["3"] },
    { "id": 9, "tasks": ["4.1", "5.1"] },
    { "id": 10, "tasks": ["4.2"] },
    { "id": 11, "tasks": ["4.3", "4.4", "5.2"] },
    { "id": 12, "tasks": ["5.3"] },
    { "id": 13, "tasks": ["5.4"] },
    { "id": 14, "tasks": ["5.5"] },
    { "id": 15, "tasks": ["6"] },
    { "id": 16, "tasks": ["7.1", "7.2"] },
    { "id": 17, "tasks": ["7.3"] },
    { "id": 18, "tasks": ["7.4"] },
    { "id": 19, "tasks": ["8"] },
    { "id": 20, "tasks": ["9.1"] },
    { "id": 21, "tasks": ["9.2", "9.3"] },
    { "id": 22, "tasks": ["9.4", "10.1", "11.1"] },
    { "id": 23, "tasks": ["10.2", "10.3", "11.2"] },
    { "id": 24, "tasks": ["10.4", "10.5", "11.3"] },
    { "id": 25, "tasks": ["10.6", "12.1"] },
    { "id": 26, "tasks": ["12.2"] },
    { "id": 27, "tasks": ["12.3", "12.4"] },
    { "id": 28, "tasks": ["12.5"] },
    { "id": 29, "tasks": ["12.6"] },
    { "id": 30, "tasks": ["12.7"] },
    { "id": 31, "tasks": ["13"] },
    { "id": 32, "tasks": ["14.1"] },
    { "id": 33, "tasks": ["14.2", "15.1"] },
    { "id": 34, "tasks": ["14.3", "15.2", "16.1"] },
    { "id": 35, "tasks": ["15.3", "15.4", "16.2", "16.3"] },
    { "id": 36, "tasks": ["16.4"] },
    { "id": 37, "tasks": ["16.5", "16.6"] },
    { "id": 38, "tasks": ["16.7"] },
    { "id": 39, "tasks": ["17"] },
    { "id": 40, "tasks": ["18.1"] },
    { "id": 41, "tasks": ["18.2"] },
    { "id": 42, "tasks": ["19.1"] },
    { "id": 43, "tasks": ["19.2"] },
    { "id": 44, "tasks": ["20.1", "20.2"] },
    { "id": 45, "tasks": ["20.3"] },
    { "id": 46, "tasks": ["21.1"] },
    { "id": 47, "tasks": ["21.2"] },
    { "id": 48, "tasks": ["22.1"] },
    { "id": 49, "tasks": ["22.2"] },
    { "id": 50, "tasks": ["22.3"] },
    { "id": 51, "tasks": ["22.4"] }
  ]
}
```

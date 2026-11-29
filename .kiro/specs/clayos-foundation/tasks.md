# Implementation Plan: ClayOS foundation

## Overview

This plan builds the foundation in the order the workspace hooks need it. The scaffold and the `test` and `validate` scripts come first, because `tests-after-task` runs `npm test` after every task and `validate-genomes` runs `npm run validate` whenever a genome or a `src/core/(genome|visual)` file is saved. Then come the framework-free core modules (`time`, `genome`, `visual`, `store`), the English string catalog, the full validate script, and finally the `/os` boot page that applies the default visual genome as CSS variables.

All code is TypeScript with `strict: true`. Property-based tests use fast-check with at least 100 runs each, live in `*.prop.test.ts` files next to the code, and carry the tag `// Feature: clayos-foundation, Property {number}: {property text}`.

## Tasks

- [ ] 1. Scaffold the project and the npm scripts
  - [ ] 1.1 Create `package.json`, install the stack and define the scripts
    - `"type": "module"`; set `engines.node` to what Astro 7 requires (check its docs)
    - Dependencies, latest stable within the majors chosen in the design's research summary: `astro@^7`, `@astrojs/vercel@^11`, `@astrojs/react@^7`, `react`, `react-dom`, `tailwindcss@^4`, `@tailwindcss/vite`, `gsap`, `zod@^4`, `idb-keyval`
    - Dev dependencies: `typescript@^6`, `@astrojs/check`, `@types/react`, `@types/react-dom`, `@types/node`, `vitest@^5`, `fast-check@^4`, `fake-indexeddb`, `tsx`
    - Scripts: `dev` = `astro dev`, `build` = `astro build`, `preview` = `astro preview`, `test` = `vitest run`, `validate` = `tsx scripts/validate.ts`, and `check` = `astro check`
    - Add a placeholder `scripts/validate.ts` that prints that no checks are registered yet and exits 0, so the `validate-genomes` hook can run from the first task; task 10.5 replaces it
    - Leave `.gitignore`, `.env` and `.env.example` untouched: `.kiro` stays tracked and no key value goes into any file
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6, 1.7_

  - [ ] 1.2 Configure Astro, TypeScript and Vitest
    - `astro.config.mjs`: `output: 'static'`, `adapter: vercel()`, `integrations: [react()]`, `vite: { plugins: [tailwindcss()] }`
    - `tsconfig.json`: extend `astro/tsconfigs/strict`, set `"strict": true` explicitly, enable `resolveJsonModule`, set `jsx: "react-jsx"` with `jsxImportSource: "react"` for the later React island, include `src` and `scripts`
    - `vitest.config.ts` built with `getViteConfig()` from `astro/config`: include `src/**/*.test.ts` and `scripts/**/*.test.ts` (this also matches `*.prop.test.ts`), and set `passWithNoTests: true` so `npm test` passes before the first test exists
    - _Requirements: 1.1, 1.2, 1.8_

  - [ ]* 1.3 Write scaffold smoke tests
    - `scripts/scaffold.test.ts`: `package.json` defines `dev`, `build`, `preview`, `test` (exactly `vitest run`, no watch) and `validate`; `tsconfig.json` has `strict: true`; `.gitignore` has no line that ignores `.kiro`; one trivial `fc.assert` runs, proving fast-check is wired
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7_

- [ ] 2. Checkpoint - scaffold commands run
  - `npm test` and `npm run validate` both exit 0.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 3. Implement the clock and the seeded random generator (`src/core/time/`)
  - [ ] 3.1 Implement `clock.ts`
    - `Clock` interface (`now(): Date`); `systemClock`, the only wall-clock read in core; `fixedClock(instant)`; `scriptedClock(instants)`, which returns the instants in order, keeps returning the last one once exhausted, and rejects an empty list
    - Return `Date` copies so callers cannot mutate the clock's source
    - _Requirements: 12.1, 12.4_

  - [ ] 3.2 Implement `random.ts`
    - `Random` interface: `nextU32()`, `nextFloat()` in `[0, 1)`, `nextInt(min, max)` inclusive, rejecting non-integer or inverted bounds
    - `createRandom(seed)` with a mulberry32-style PRNG; normalize the seed with `>>> 0`; no entropy source of its own
    - _Requirements: 12.2, 12.3, 12.4_

  - [ ]* 3.3 Write property test for seeded random reproducibility
    - **Property 14: Seeded random is reproducible**
    - `src/core/time/random.prop.test.ts`; `arbSeed` is a 32-bit integer; two generators created from the same seed yield identical sequences across `nextU32`, `nextFloat` and `nextInt`
    - **Validates: Requirements 12.2, 12.3**

  - [ ]* 3.4 Write unit tests for the clock and the random ranges
    - `src/core/time/clock.test.ts`: `fixedClock(d).now()` equals `d`; `scriptedClock` order, exhaustion and empty-list rejection
    - `src/core/time/random.test.ts`: `nextFloat` stays in `[0, 1)`; `nextInt` hits both inclusive bounds; bad bounds are rejected
    - _Requirements: 12.1, 12.2_

- [ ] 4. Implement the app genome schema, readable errors and fallback templates (`src/core/genome/`)
  - [ ] 4.1 Define the block types and the Zod app genome schema
    - `kit-types.ts`: `KIT_TYPES` (the 8 kit pieces), `BLOCK_TYPES` (the 8 plus `custom`), `KitType`, `BlockType`
    - `schema.ts`: `AppGenomeSchema` with `z.strictObject` at every level; `format` literal `1`; `gen` integer ≥ 1; `parents` string array of length 0 to 2; `born` ISO 8601 via `z.iso.datetime()`; `environments` string array; `blocks` = `z.array(Block).min(1).max(12)`; optional `end` = `{ when, message }`; `locked` string array; `hypothesis` = `z.string().nullable()`
    - `Block` = `z.discriminatedUnion("type", …)`: one strict option per kit type with `id`, `props` (record) and optional non-empty `reads`/`writes` collection names, and no `piece` key; one `custom` option that requires `piece`
    - Export the inferred `AppGenome` type; use only JSON-representable field types so a parsed genome survives serialization unchanged
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.10, 3.11, 3.12, 4.1_

  - [ ] 4.2 Implement `parseAppGenome` with readable field errors
    - `validate.ts`: `FieldError { path, message }`, `ValidationResult<T>`, and a shared `toFieldErrors(zodError)` helper that the visual module and the validate script reuse; `parseAppGenome(input)` never throws
    - Flatten the Zod error (`z.treeifyError` or the issue list) into one `FieldError` per failing path in dotted form (`blocks.0.type`); expand `unrecognized_keys` into one error per unknown key (`blocks.0.piece`); make an invalid block type report at `blocks.<i>.type`
    - `index.ts` re-exports the module's public API
    - _Requirements: 3.3, 3.5, 3.9, 3.11_

  - [ ]* 4.3 Write the app genome arbitraries
    - `src/core/genome/testing/arbitraries.ts`: `arbAppGenome` and `arbBlock` following the design's generator description, and `arbNonKitType` (`fc.string()` minus the nine allowed types)
    - Build `props` from `fc.dictionary(fc.string(), fc.jsonValue())` without `__proto__` keys, so values survive a JSON round trip; build `born` from `fc.date` with explicit bounds and `noInvalidDate: true`
    - Prerequisite for 4.4 to 4.7 and 5.3
    - _Requirements: 3.1, 3.2_

  - [ ]* 4.4 Write property test for app genome round-trip
    - **Property 1: App genome serialization round-trip**
    - `src/core/genome/round-trip.prop.test.ts`: `parseAppGenome(JSON.parse(JSON.stringify(g)))` is ok and deep-equals `g`
    - **Validates: Requirements 4.1, 3.1, 3.2**

  - [ ]* 4.5 Write property test for non-kit block types
    - **Property 2: Non-kit block types are rejected**
    - `src/core/genome/block-type.prop.test.ts`: a genome with one block whose `type` comes from `arbNonKitType` fails, with an error at that block's `type` path
    - **Validates: Requirements 3.3**

  - [ ]* 4.6 Write property test for block-count bounds
    - **Property 3: Block-count bounds**
    - `src/core/genome/block-count.prop.test.ts`: a valid genome with its `blocks` replaced by 0 to 20 blocks from `arbBlock` validates exactly when the count is between 1 and 12
    - **Validates: Requirements 3.4**

  - [ ]* 4.7 Write property test for the piece/custom coupling
    - **Property 5: A piece reference is coupled to the custom type**
    - `src/core/genome/piece.prop.test.ts`: for any block, validation accepts `piece` if and only if `type` is `custom`; removing `piece` from a custom block and adding `piece` to a non-custom block both fail
    - **Validates: Requirements 3.10, 3.11**

  - [ ] 4.8 Implement the fallback templates
    - `fallback.ts`: `FALLBACK_TEMPLATES: Record<KitType, AppGenome>` and `fallbackTemplate(type)`; one minimal genome per kit piece with id `fallback-<type>-v1`, species `fallback-<type>`, `gen: 1`, `parents: []`, a single block of that type, `environments: ["any"]`, `locked: []`, `hypothesis: null`
    - Use a fixed `born` constant (no clock read) so templates are deterministic; keep props structural, with no display copy
    - Build each template through `AppGenomeSchema.parse` at module load so an invalid template fails immediately; re-export from `index.ts`
    - _Requirements: 5.1, 5.2_

  - [ ]* 4.9 Write unit tests for the app genome module
    - `src/core/genome/validate.test.ts`: the shipped `example-dev-news.json` (read, not edited) and the `spending-v2` sample from `genome-format.md` parse; `end`, two parents, `reads`/`writes` and `hypothesis` as string or `null` are accepted; a non-string `reads` fails; a genome with several faults returns every failing path with a reason
    - `src/core/genome/fallback.test.ts`: `FALLBACK_TEMPLATES` has exactly the 8 kit keys and each parses as valid
    - _Requirements: 3.1, 3.6, 3.7, 3.8, 3.9, 3.12, 5.1, 5.2_

- [ ] 5. Implement the visual genome schema, contrast, CSS variables and default genome (`src/core/visual/`)
  - [ ] 5.1 Define the Zod visual genome schema
    - `schema.ts`: `VisualGenomeSchema`, strict at every level: `format` literal `1`, `id`, optional `name`, `gen` integer ≥ 1, `parents`, `colors` with exactly the 12 named colors as `#RRGGBB` hex (the form every shipped genome uses), `type` `{ display, ui, mono, scale }`, `shape` `{ radius, density }`, `motion` `{ style, durationMs }`, `locked`, `reason`; positive `scale`, non-negative `radius` and `durationMs`; no cursor gene at any level
    - `parseVisualGenome(input)` returns `ValidationResult<VisualGenome>` through `toFieldErrors`
    - If a file in `genomes/visual/` fails the schema, report the mismatch to the user; do not loosen the schema or edit the file
    - _Requirements: 6.1, 6.2, 6.3, 6.4_

  - [ ]* 5.2 Write the visual genome and color arbitraries
    - `src/core/visual/testing/arbitraries.ts`: `arbColor` (`#RRGGBB`), `arbMalformedColor`, `arbColorPair`, `arbVisualGenome`, and a variant that sets the four required pairs from chosen colors so it produces both passing and sub-4.5 genomes
    - Prerequisite for 5.3, 5.4, 5.6 to 5.8 and 5.10
    - _Requirements: 6.1, 7.1_

  - [ ]* 5.3 Write property test for unknown fields
    - **Property 4: Unknown fields are rejected at any level**
    - `src/core/visual/unknown-fields.prop.test.ts`: draws from `arbAppGenome` and `arbVisualGenome`, inserts a key outside format 1 (including `cursor`) at a randomly chosen object level (top level, a block, `end`, `colors`, `type`, `shape`, `motion`), and expects validation to fail
    - **Validates: Requirements 3.5, 6.2, 6.3**

  - [ ]* 5.4 Write property test for visual genome round-trip
    - **Property 6: Visual genome serialization round-trip**
    - `src/core/visual/schema.prop.test.ts`: `parseVisualGenome(JSON.parse(JSON.stringify(v)))` is ok and deep-equals `v`
    - **Validates: Requirements 6.1**

  - [ ] 5.5 Implement the contrast function and the AA check
    - `contrast.ts`: `contrastRatio(a, b)` using WCAG 2.1 relative luminance, `(lighter + 0.05) / (darker + 0.05)`, clamped to `[1, 21]` against floating-point drift; malformed colors throw a documented `InvalidColorError`
    - `REQUIRED_TEXT_PAIRS` = `ink`/`ground`, `ink`/`surface`, `muted`/`surface`, `onAccent`/`accent`; `checkAa(genome)` evaluates exactly those pairs and returns `{ pass: true }` or `{ pass: false, failing: [{ pair, ratio }] }` naming every pair below 4.5
    - _Requirements: 7.1, 7.2, 7.3, 8.1, 8.2, 8.3_

  - [ ]* 5.6 Write property test for contrast symmetry
    - **Property 7: Contrast is symmetric**
    - `src/core/visual/contrast-symmetry.prop.test.ts`: `contrastRatio(a, b) === contrastRatio(b, a)` for any `arbColorPair`
    - **Validates: Requirements 7.2**

  - [ ]* 5.7 Write property test for the contrast range
    - **Property 8: Contrast is bounded to [1, 21]**
    - `src/core/visual/contrast-range.prop.test.ts`: for valid pairs the ratio is ≥ 1 and ≤ 21; inputs mixed with `arbMalformedColor` throw `InvalidColorError` instead of returning a number
    - **Validates: Requirements 7.3**

  - [ ]* 5.8 Write property test for the AA checker
    - **Property 9: AA checker passes exactly when every required pair clears 4.5**
    - `src/core/visual/aa-check.prop.test.ts`: `checkAa(v).pass` is true exactly when all four required ratios are ≥ 4.5, and on failure the named pairs equal the set of pairs below 4.5
    - **Validates: Requirements 8.1, 8.2, 8.3**

  - [ ] 5.9 Implement the CSS variable generator
    - `css-variables.ts`: `toCssVariables(genome)` returns one `--clay-<group>-<kebab-token>` property per leaf of `colors`, `type`, `shape` and `motion` (20 tokens), for example `--clay-color-on-accent`, `--clay-type-display`, `--clay-shape-radius`, `--clay-motion-duration-ms`; metadata fields produce nothing
    - Units: `radius` in `px`, `durationMs` in `ms`, `scale` unitless; quote font families as CSS strings, escaping `"` and `\`, and never pass `;`, `{`, `}` or `<` through raw, so a genome cannot inject CSS
    - Emit no cursor property
    - _Requirements: 9.1, 9.2, 9.3_

  - [ ]* 5.10 Write property test for CSS variable coverage
    - **Property 10: CSS variable coverage and uniqueness**
    - `src/core/visual/css-variables.prop.test.ts`: for any `arbVisualGenome`, the property names map one-to-one onto the 20 token paths (no duplicates, none missing) and no name or value matches `/cursor/`
    - **Validates: Requirements 9.1, 9.2, 9.3**

  - [ ] 5.11 Load the default visual genome
    - `default.ts`: import `genomes/visual/arcilla-viva.json` (JSON import, no file I/O), validate it with `VisualGenomeSchema`, and export `DEFAULT_VISUAL_GENOME`
    - _Requirements: 10.1_

  - [ ]* 5.12 Write unit tests for the visual module
    - `src/core/visual/schema.test.ts`: `arcilla-viva.json`, `dusk.json` and `library.json` parse unedited; a quoted `"cursor"` key at the top level, in `colors` and in `type` is rejected
    - `src/core/visual/contrast.test.ts`: black/white = 21, equal colors = 1, one reference pair; `REQUIRED_TEXT_PAIRS` equals the four pairs in `genome-format.md`; all three shipped genomes pass `checkAa`
    - `src/core/visual/css-variables.test.ts`: exact output for Arcilla viva (for example `--clay-color-ground: #F4EFE6`, `--clay-shape-radius: 18px`, `--clay-motion-duration-ms: 240ms`)
    - `src/core/visual/default.test.ts`: `DEFAULT_VISUAL_GENOME` deep-equals `arcilla-viva.json`
    - _Requirements: 6.3, 6.4, 7.1, 8.1, 9.1, 10.1_

- [ ] 6. Checkpoint - genome and visual modules
  - `npm test` and `npm run validate` both exit 0.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 7. Implement the local-first data store (`src/core/store/`)
  - [ ] 7.1 Define the store types and errors
    - `types.ts`: `RecordId`, `StoreRecord`, `CollectionSchema`, `ProfileSchema`, `StoreListener`, `Unsubscribe`, `StoreErrorCode`, the `StoreError` class carrying `code`, `DataStore` (`listCollections`, `defineCollection`, `read`, `put`, `remove`, `subscribe`), `SystemSourceFeed` (`feed`) and `StorageBackend` (`get`, `set`, `delete`, `keys(prefix)`), with the signatures in the design
    - `read(profileId, collection)` is the design's list operation (all records of a collection); the design defines no single-record `get`
    - Add a `storage_failed` code to `StoreErrorCode`, so the adapter can surface backend failures as typed errors as the design's Error Handling section requires
    - Zod schemas for `StoreRecord` (string `id`, JSON-serializable) and `CollectionSchema`, used to validate `put` and `defineCollection` input
    - _Requirements: 2.2, 11.1, 11.2, 11.9, 11.15, 11.22_

  - [ ] 7.2 Implement the shared store pieces
    - `listeners.ts`: a listener registry per `(profile, collection)`; `subscribe` returns an unsubscribe function; `notify` calls listeners in registration order and catches each listener's error, so the others still run and the write still succeeds
    - `guards.ts`: the rules both implementations apply in one place: mutations on a system source reject `system_source_read_only`, mutations on an undefined collection reject `unknown_collection`, and a different schema for an existing name rejects `collection_conflict`
    - `keys.ts`: namespaced keys `profile:collection:recordId` with each segment encoded (`encodeURIComponent`) so ids containing `:` cannot collide, plus prefix helpers
    - `memory-backend.ts`: `MemoryBackend` implementing `StorageBackend` over a `Map`
    - _Requirements: 11.3, 11.6, 11.8, 11.13, 11.15, 11.18, 11.19_

  - [ ] 7.3 Implement `InMemoryStore`
    - `memory-store.ts`: implements `DataStore` and `SystemSourceFeed` over plain maps; the constructor takes `{ systemSources: CollectionSchema[] }`, and those are listed in every Profile
    - Contract semantics shared with 7.4: `put` is an upsert by `id`; records are copied on write and on read; `read` of an unknown collection returns `[]`; `remove` of a missing id resolves with no change and no notification; listeners run after the change is committed and before the returned promise resolves
    - `defineCollection` is a no-op for an equal schema, throws `collection_conflict` for a different one, and throws `system_source_read_only` for a system-source name or a schema with `systemSource: true`
    - `feed` replaces the collection's records with the fed snapshot, notifies that collection's subscribers in that Profile only, and rejects `unknown_collection` for a collection that is not a declared system source
    - _Requirements: 11.1, 11.2, 11.3, 11.5, 11.6, 11.7, 11.9, 11.10, 11.11, 11.12, 11.13, 11.14, 11.16, 11.17, 11.20, 11.23, 11.24_

  - [ ] 7.4 Implement `IndexedDbStoreAdapter`
    - `indexeddb-store.ts`: the same contract semantics as 7.3, written only against an injected `StorageBackend`; it never names the `indexedDB` global
    - Async factory `IndexedDbStoreAdapter.open(backend, { systemSources })` hydrates collection schemas persisted under a reserved key namespace; `defineCollection` updates the in-memory schema map synchronously and persists through the backend, and `put`/`remove` await that pending write
    - Wrap backend errors in `StoreError` with code `storage_failed`
    - _Requirements: 2.2, 11.1, 11.2, 11.3, 11.5, 11.12, 11.20, 11.25_

  - [ ] 7.5 Implement the store bootstrap and profiles
    - `bootstrap.ts`: `NEWS_COLLECTION` (`name: "news"`, `systemSource: true`, fields that Dev News reads, at least `title`, `summary`, `source` and `url`); `bootstrapStore(implementation)` returns `{ store, feed }`, where `store` is a facade forwarding only the six `DataStore` methods (so `"feed" in store` is false) and `feed` is the privileged `SystemSourceFeed`; helpers that build an in-memory or adapter-backed store with `news` declared
    - `profiles.ts`: `DEMO_PROFILE_ID = "demo"` and `createProfile(random: Random)`, which returns a new "Start your own" profile id drawn from the injected generator
    - _Requirements: 11.4, 11.21, 11.22, 12.4_

  - [ ] 7.6 Implement the idb-keyval backend outside core
    - `src/shell/store/idb-keyval-backend.ts`: `createIdbKeyvalBackend(dbName, storeName)` implementing `StorageBackend` with idb-keyval's `createStore`, `get`, `set`, `del` and `keys` (filtered by prefix)
    - This is the only file that touches the `indexedDB` global; nothing under `src/core/` imports it
    - _Requirements: 2.1, 2.2, 11.2_

  - [ ]* 7.7 Write the shared store contract harness and arbitraries
    - `src/core/store/testing/implementations.ts`: `STORE_IMPLEMENTATIONS`, each entry creating a fresh `{ store, feed }` through `bootstrapStore`: `InMemoryStore`, and `IndexedDbStoreAdapter` over `MemoryBackend`; every store property test runs `describe.each(STORE_IMPLEMENTATIONS)` so both implementations face the same contract
    - `src/core/store/testing/arbitraries.ts`: `arbRecord`, `arbProfilePair` (ids may contain `:`), `arbCollectionSchema` (non-system, never named `news`), `arbStoreOps`, `arbSubscriptionPlan`
    - Prerequisite for 7.8 to 7.16
    - _Requirements: 11.25_

  - [ ]* 7.8 Write property test for store write/read round-trip
    - **Property 11: Store write/read round-trip**
    - `src/core/store/round-trip.prop.test.ts`, over both implementations: after `put`, `read` of the same Profile and Collection contains a record equal to the one written
    - **Validates: Requirements 11.5, 11.1, 11.7, 11.25**

  - [ ]* 7.9 Write property test for read-only system sources
    - **Property 12: System-source collections reject app mutations**
    - `src/core/store/system-source.prop.test.ts`, over both implementations: with `news` empty and after a `feed`, every `put`, `remove` and `defineCollection` targeting `news` through the `DataStore` face rejects with `StoreError` code `system_source_read_only`, and `read` of `news` is unchanged; this covers "put on `news` still fails after feed"
    - **Validates: Requirements 11.6, 11.13, 11.24**

  - [ ]* 7.10 Write property test for profile isolation
    - **Property 13: Profiles are isolated**
    - `src/core/store/profile-isolation.prop.test.ts`, over both implementations: records written in one Profile never appear in any Collection read from another Profile, including ids that contain `:`
    - **Validates: Requirements 11.8, 11.3**

  - [ ]* 7.11 Write property test for define/list round-trip
    - **Property 15: defineCollection / listCollections round-trip**
    - `src/core/store/define-list.prop.test.ts`, over both implementations: after `defineCollection(profileId, schema)`, `listCollections(profileId)` contains a descriptor equal to `schema`
    - **Validates: Requirements 11.10, 11.11, 11.25**

  - [ ]* 7.12 Write property test for remove then read
    - **Property 16: Remove then read returns no record**
    - `src/core/store/remove.prop.test.ts`, over both implementations: after `remove(profileId, collection, record.id)`, `read` returns no record with that id
    - **Validates: Requirements 11.12, 11.14, 11.25**

  - [ ]* 7.13 Write property test for scoped put/remove notifications
    - **Property 17: Subscribers are notified for their own put/remove and only theirs**
    - `src/core/store/notifications.prop.test.ts`, over both implementations: driven by `arbSubscriptionPlan` and `arbStoreOps` on non-system collections, the chosen listener's call count after all operations equals the number of successful `put`/`remove` calls on its own pair, and operations on other pairs never call it
    - **Validates: Requirements 11.16, 11.17, 11.18, 11.25**

  - [ ]* 7.14 Write property test for unsubscribe
    - **Property 18: Unsubscribe stops notifications**
    - `src/core/store/unsubscribe.prop.test.ts`, over both implementations: after the returned unsubscribe function runs, later `put`/`remove` calls on that pair leave the listener's call count unchanged
    - **Validates: Requirements 11.19, 11.25**

  - [ ]* 7.15 Write property test for feed
    - **Property 19: Feed replaces records and notifies subscribers**
    - `src/core/store/feed.prop.test.ts`, over both implementations: after `feed(profileId, "news", records)` with unique ids, `read` returns exactly the fed records (order ignored), replacing any earlier feed, and every listener on that `(Profile, news)` pair was notified
    - **Validates: Requirements 11.20, 11.23, 11.25**

  - [ ]* 7.16 Write unit tests for the store
    - `src/core/store/store.test.ts`, over both implementations: `listCollections` returns name, fields and `systemSource`; a fresh `createProfile()` profile has no app data but lists `news`; `news` can be fed and read; `subscribe` returns a function; the `DataStore` face has no `feed`; an equal re-define is a no-op and a different one throws `collection_conflict`; defining over `news` throws `system_source_read_only`; `put`/`remove` on an undefined collection reject `unknown_collection`; a throwing listener does not stop other listeners or the write
    - _Requirements: 11.4, 11.7, 11.9, 11.15, 11.21, 11.22_

  - [ ]* 7.17 Write unit tests for the idb-keyval backend
    - `src/shell/store/idb-keyval-backend.test.ts` with `fake-indexeddb/auto`: `get`/`set`/`delete`/`keys(prefix)` behave as `StorageBackend` requires; records and collection schemas written through `IndexedDbStoreAdapter` survive reopening it with `IndexedDbStoreAdapter.open` on the same database
    - _Requirements: 2.2, 11.2_

- [ ] 8. Checkpoint - data store
  - `npm test` and `npm run validate` both exit 0.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 9. Create the English string catalog
  - [ ] 9.1 Create `src/i18n/en.json`
    - A flat key-to-English map holding every user-facing string this spec introduces: `os.title` ("ClayOS") and `os.description` (the tagline "An operating system made of clay: it molds itself to you."), both used in the boot page head
    - Do not create `src/i18n/es.json`; Spanish arrives in Spec 8
    - _Requirements: 13.1, 13.2_

  - [ ]* 9.2 Write unit tests for the catalog
    - `src/i18n/en.test.ts`: every value is a non-empty string; the keys the boot page uses exist; `src/i18n/es.json` does not exist
    - _Requirements: 13.1, 13.2_

- [ ] 10. Implement the validate script (`scripts/`)
  - [ ] 10.1 Implement the Validation_Registry and its router
    - `scripts/validation-registry.ts`: `RegistryEntry { pattern, schemaName, schema }`, `VALIDATION_REGISTRY` with the four entries from the design in that order (`genomes/visual/**` → visual genome; `genomes/apps/**`, `src/demo/genomes/**`, `powers/**/references/**` → app genome), and a pure `routeFile(path, registry)` that returns the first matching entry or `null` ("not validated yet")
    - Paths are repo-relative POSIX; match globs with Node's `path.matchesGlob` if it is stable on the project's Node version, otherwise with `picomatch`; the module does no file I/O, so a later spec adds an entry without touching any check
    - _Requirements: 14.1, 14.8, 14.9, 14.10, 14.12_

  - [ ]* 10.2 Write property test for registry routing
    - **Property 20: Validation_Registry routing**
    - `scripts/validation-registry.prop.test.ts` with `arbRegistryAndPath`: `routeFile` returns the first entry whose pattern matches, returns `null` for a path no entry matches, and appending an entry changes the result only for paths that newly match it and matched nothing before
    - **Validates: Requirements 14.1, 14.10, 14.11, 14.12**

  - [ ] 10.3 Implement the source scans
    - `scripts/scans.ts`: pure functions over `{ path, content }[]`, each returning findings with the file and a reason
    - `findCustomCursors`: any file under `src/` whose text matches `cursor:\s*(url\(|none)|cursor-none`, the same pattern as the `no-custom-cursor` hook; plain text match, comments included
    - `findCoreBoundaryViolations`: parse `src/core/**` modules with the TypeScript compiler API (`ts.createSourceFile`); flag static and dynamic imports, re-exports and `require` of `react`, `react-dom` or their subpaths, or of specifiers that resolve into `src/shell/`, `src/kit/`, `src/ai/` or `src/pages/`; flag `fetch` calls and global use of `document`, `window`, `navigator`, `localStorage`, `sessionStorage` and `indexedDB`
    - `findDeterminismViolations`: for `src/core/**` outside `src/core/time/`, flag `Date.now()`, `new Date()` with no arguments and `Math.random()`; being AST-based, comments and strings never trip it
    - _Requirements: 2.1, 2.3, 12.4, 14.3, 14.7_

  - [ ]* 10.4 Write unit tests for the scans
    - `scripts/scans.test.ts`: each scan flags its forbidden forms (`cursor: url(`, `cursor: none`, `cursor-none`; a React import, a relative import into `src/shell/`, a `fetch` call; `Date.now()`, `new Date()`, `Math.random()`) and stays silent on allowed ones (`cursor: pointer`, `new Date("2026-01-01")`, a mention inside a comment for the AST scans, `Math.random()` under `src/core/time/`)
    - _Requirements: 2.3, 14.3, 14.7_

  - [ ] 10.5 Implement `scripts/validate.ts`, replacing the placeholder
    - Export `runValidation(root, registry = VALIDATION_REGISTRY)` returning a report: discover JSON files under `genomes/`, `src/demo/` and every `powers/**/references/` folder (missing folders are skipped); route each with `routeFile`; a JSON parse error is a failure naming the file; validate routed files with the entry's schema and `toFieldErrors`; run `checkAa` on files routed to the visual genome schema that parsed; read text files under `src/` for the cursor scan and `.ts`/`.tsx`/`.js`/`.mjs` files under `src/core/` for the boundary and determinism scans
    - Collect every failure before exiting; print them grouped by check (schema, contrast, custom cursor, core boundary, determinism) with file paths and reasons, sorted for stable output, followed by the "not validated yet" list
    - CLI entry: optional root argument (default `process.cwd()`); `process.exitCode = 1` when any check fails and 0 otherwise; files listed as "not validated yet" never affect the exit status; never loosen a schema to accept a mismatching file
    - _Requirements: 2.3, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.10, 14.11_

  - [ ]* 10.6 Write integration tests for the validate script
    - `scripts/validate.test.ts`: `runValidation` on the repo root succeeds and reports the three visual genomes and `example-dev-news.json` as passing
    - Temp-dir fixtures (`fs.mkdtemp`), each expected to fail and name the file with a reason: a malformed app genome under `genomes/apps/`, a sub-AA visual genome under `genomes/visual/`, a `src/` file with a custom cursor, a core module importing from `src/shell/`, a core module outside `time/` calling `Math.random()`
    - A `src/demo/requests.json`-shaped fixture is listed as "not validated yet" and the run still succeeds; one subprocess run of `tsx scripts/validate.ts <tmp>` confirms a non-zero exit code on failure
    - _Requirements: 2.3, 14.1, 14.2, 14.3, 14.4, 14.5, 14.7, 14.10, 14.11_

- [ ] 11. Checkpoint - validate script on the real repo
  - `npm run validate` exits 0 with the real checks, and `genomes/visual/arcilla-viva.json`, `dusk.json`, `library.json` and `powers/clayos-genome/skills/write-app-genome/references/example-dev-news.json` pass without being edited. If any of them fails, report the mismatch instead of changing the schema or the file.
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 12. Build the `/os` boot page
  - [ ] 12.1 Map the tokens into Tailwind
    - `src/styles/global.css`: `@import "tailwindcss";` and an `@theme inline` block mapping each of the 12 colors to `--color-<kebab>: var(--clay-color-<kebab>)`, the fonts to `--font-display`, `--font-ui` and `--font-mono`, and the radius to `--radius-window`
    - No hex values in the file; tokens with no Tailwind namespace (`scale`, `density`, motion `style` and duration) stay as `--clay-*` variables for arbitrary-value utilities such as `duration-(--clay-motion-duration-ms)`
    - _Requirements: 9.1, 10.2_

  - [ ] 12.2 Implement `src/pages/os/index.astro`
    - Frontmatter imports `DEFAULT_VISUAL_GENOME`, `toCssVariables`, `src/i18n/en.json` and `src/styles/global.css`, and builds one `:root { … }` declaration block at build time, emitted with `<style is:inline set:html={…}>` so Astro does not scope it
    - `<html lang="en">` with charset, viewport, `os.title` as the title and `os.description` as the meta description; an empty `<body>` styled with `bg-ground text-ink font-ui` so the default genome visibly paints the page
    - No other elements, no client script, no island, no cursor declaration
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 13.1_

  - [ ]* 12.3 Write integration tests for the boot page
    - `src/pages/os/_index.test.ts` (the `_` prefix keeps Astro from routing it), using `experimental_AstroContainer` from `astro/container`: the rendered HTML contains every declaration from `toCssVariables(DEFAULT_VISUAL_GENOME)`, the body has no child elements, there is no `<script>`, and the HTML does not match `/cursor/`; `global.css` has no hex color and every `var()` it uses references a `--clay-*` variable
    - _Requirements: 10.2, 10.3, 10.4, 10.5_

- [ ] 13. Final checkpoint - foundation complete
  - `npm test`, `npm run validate` and `npm run build` all succeed.
  - `git diff --exit-code -- genomes/visual powers/clayos-genome/skills/write-app-genome/references` shows the four shipped genome files unedited.
  - `.gitignore` still does not ignore `.kiro`, and no tracked file contains a key value.
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. The arbitraries and harness sub-tasks (4.3, 5.2, 7.7) are prerequisites for the property sub-tasks that use them.
- Each task references specific requirements for traceability; each property sub-task names its design property and the requirement clauses it checks.
- Hooks: `tests-after-task` runs `npm test` after every task, so each task must leave the suite green; `validate-genomes` runs `npm run validate` on saves of genomes and of `src/core/genome` and `src/core/visual` files; `no-custom-cursor` checks saved `src/` files.
- Test files under `src/` are scanned too. They must not contain the literal cursor forms (`cursor:` followed by `url(` or `none`, or the `cursor-none` class); write a rejected cursor gene as a quoted `"cursor"` key and assert absence with `/cursor/`. Test helpers under `src/core/` also stay free of `Date.now()`, no-argument `new Date()` and `Math.random()`.
- `src/core/` never imports from `src/shell/`, `src/kit/`, `src/ai/` or `src/pages/`; the only `indexedDB` access lives in `src/shell/store/idb-keyval-backend.ts`.
- The four shipped genome files are read by tests and the validate script but never edited. A mismatch with `genome-format.md` is reported to the user, never fixed by loosening a schema.
- Property tests validate universal correctness properties; unit tests cover specific examples and edge cases; checkpoints confirm `npm test` and `npm run validate` at each stage.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2"] },
    { "id": 4, "tasks": ["3.1", "3.2"] },
    { "id": 5, "tasks": ["3.3", "3.4", "4.1"] },
    { "id": 6, "tasks": ["4.2"] },
    { "id": 7, "tasks": ["4.3", "4.8", "5.1"] },
    { "id": 8, "tasks": ["4.4", "4.5", "4.6", "4.7", "4.9", "5.2", "5.5"] },
    { "id": 9, "tasks": ["5.3", "5.4", "5.6", "5.7", "5.8", "5.9"] },
    { "id": 10, "tasks": ["5.10", "5.11"] },
    { "id": 11, "tasks": ["5.12"] },
    { "id": 12, "tasks": ["6"] },
    { "id": 13, "tasks": ["7.1"] },
    { "id": 14, "tasks": ["7.2"] },
    { "id": 15, "tasks": ["7.3", "7.4"] },
    { "id": 16, "tasks": ["7.5", "7.6"] },
    { "id": 17, "tasks": ["7.7", "7.17"] },
    { "id": 18, "tasks": ["7.8", "7.9", "7.10", "7.11", "7.12", "7.13", "7.14", "7.15", "7.16"] },
    { "id": 19, "tasks": ["8"] },
    { "id": 20, "tasks": ["9.1"] },
    { "id": 21, "tasks": ["9.2", "10.1"] },
    { "id": 22, "tasks": ["10.2", "10.3"] },
    { "id": 23, "tasks": ["10.4", "10.5"] },
    { "id": 24, "tasks": ["10.6"] },
    { "id": 25, "tasks": ["11"] },
    { "id": 26, "tasks": ["12.1"] },
    { "id": 27, "tasks": ["12.2"] },
    { "id": 28, "tasks": ["12.3"] },
    { "id": 29, "tasks": ["13"] }
  ]
}
```

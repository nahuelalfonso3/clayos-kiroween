# Design Document

## Overview

This spec builds the foundation every later ClayOS spec stands on: the project scaffolding, the framework-free core under `src/core/`, the single English string catalog, the `validate` command, and a blank boot page at `/os` that applies the default visual genome as CSS variables. It ships no product UI beyond that page.

The design is organized around four core modules plus the tooling that guards them:

- **`src/core/genome/`** — the app genome Zod schema, readable validation errors, and one fallback template per kit piece.
- **`src/core/visual/`** — the visual genome Zod schema, a WCAG 2.1 contrast function, the AA check over the required text pairs, and the genome → CSS variables generator.
- **`src/core/store/`** — a local-first store behind one interface, with an in-memory implementation and an IndexedDB-backed adapter, typed collections, read-only system sources, and isolated profiles.
- **`src/core/time/`** — an injectable clock and a seeded, reproducible pseudorandom generator.
- **Tooling** — the Astro + React + Tailwind + GSAP + TypeScript + Vitest + fast-check scaffold, and `scripts/validate.ts` behind `npm run validate`.

Two design commitments shape everything:

1. **The core is portable.** `src/core/` is pure TypeScript with no DOM, no React, no `fetch`, and no imports from `shell/`, `kit/`, `ai/`, or `pages/`. It is the part that will later boot on a native ClayOS, so it must not depend on the browser. The `validate` script enforces this as an automated boundary check.
2. **The core is deterministic.** Time and randomness enter only through `src/core/time/`, so the time slider can replay history exactly and evolution can be tested. The `validate` script fails on any raw `Date.now()`, no-argument `new Date()`, or `Math.random()` elsewhere in the core.

### Research summary and version decisions

Versions were checked against the registry and current docs while writing this design (per `tech.md`, "use the latest stable versions; check current docs before using an API you are not sure about"). Findings that shaped the design:

- **Astro `^7`** with **`@astrojs/vercel@^11`** as the adapter and **`@astrojs/react@^7`** for React 19 islands. The boot page is fully static (it only inlines CSS variables), so `output: 'static'` is used and `astro preview` serves the production build locally. Note for later specs: the Vercel adapter does not implement `astro preview` for on-demand (server) output, so once API routes arrive (Spec 3) local preview of server routes moves to `vercel dev`; the `preview` npm script name stays stable because hooks depend on it. ([@astrojs/vercel docs](https://docs.astro.build/en/guides/integrations-guide/vercel), [astro preview adapter note](https://stackoverflow.com/questions/74119829/error-astro-preview-adapter-does-not-have-previewentrypoint))
- **Tailwind CSS `^4`** via the first-party **`@tailwindcss/vite`** plugin (CSS-first config; the legacy `@astrojs/tailwind` integration is for v3 only). Design tokens are mapped to utilities with the `@theme inline` directive so a class like `bg-ground` resolves to `var(--clay-color-ground)` without any component branching on the theme. ([Astro styling / Tailwind](https://docs.astro.build/en/guides/styling/), [Tailwind theme variables](https://tailwindcss.com/docs/theme)) Content was rephrased for compliance with licensing restrictions.
- **Zod `^4`** for every schema. `z.strictObject` rejects unknown keys (needed by "unknown fields are rejected, not ignored"), `z.discriminatedUnion("type", …)` gives precise block-type errors, and `z.treeifyError` / `z.prettifyError` produce readable, path-annotated messages. Zod 4 also ships native `z.toJSONSchema`, which later specs use to derive the AI's structured-output schema (out of scope here). ([Zod error formatting](https://zod.dev/error-formatting), [Zod API](https://zod.dev/api))
- **TypeScript**: pinned to **`^6`** (`strict: true`). TypeScript 7 (the native compiler) is GA but Astro's language tooling (`astro check`) does not yet support it; TS 6 keeps `astro check` and editor type-checking working while remaining current. ([Astro TS7 tracking](https://github.com/withastro/roadmap/discussions/1321))
- **Vitest `^5`** with **fast-check `^4`** for property tests, configured through Astro's `getViteConfig()` helper so tests share the project's Vite resolution. ([Astro testing](https://docs.astro.build/en/guides/testing/))
- **Persistence**: **`idb-keyval`** is the tiny IndexedDB wrapper (`tech.md`). To keep the core free of the `indexedDB` global, the core store adapter is written against an injected async key-value backend; the one factory that touches `indexedDB` is constructed outside the core import graph and injected at startup (see Architecture → Store). Tests exercise the adapter with **`fake-indexeddb`** or an in-memory backend.
- **Scripts** run with **`tsx`** (`scripts/validate.ts`).

A verification pass over the three shipped visual genomes confirmed all four required text pairs already clear AA in every generation (lowest ratio is `onAccent/accent` in Arcilla viva at ≈5.03:1), so Requirement 6.4 and the contrast check are satisfiable by the existing files without changing them.

## Architecture

### Module map

```
src/
  core/
    genome/
      schema.ts          # Zod app-genome schema (format 1), exported types
      validate.ts        # parse() → Result with readable field errors
      fallback.ts        # one Fallback_Template per kit piece
      kit-types.ts       # the 9 allowed block types (single source)
      index.ts
      *.test.ts / *.prop.test.ts
    visual/
      schema.ts          # Zod visual-genome schema (format 1, no cursor gene)
      contrast.ts        # WCAG 2.1 ratio + AA check over required pairs
      css-variables.ts   # genome → CSS custom properties
      default.ts         # loads arcilla-viva.json as Default_Visual_Genome
      *.test.ts / *.prop.test.ts
    store/
      types.ts           # DataStore + StorageBackend interfaces, records, schema
      memory-store.ts    # In_Memory_Store (synchronous, used by tests)
      indexeddb-store.ts # IndexedDB_Store_Adapter over an injected backend
      profiles.ts        # demo + "Start your own" profile helpers
      *.test.ts / *.prop.test.ts
    time/
      clock.ts           # Clock interface + system + fixed clocks
      random.ts          # seeded Random_Generator (reproducible)
      *.test.ts / *.prop.test.ts
  i18n/
    en.json              # every user-facing string in this spec
  pages/
    os/index.astro       # Boot_Page: inlines default genome CSS variables
  styles/
    global.css           # @import "tailwindcss"; @theme inline token mapping
scripts/
  validate.ts            # npm run validate
  validation-registry.ts # Validation_Registry: [{ pattern, schemaName, schema }] (first-match-wins)
astro.config.mjs
vitest.config.ts
tailwind + tsconfig + package.json
```

The `indexedDB`-touching backend factory (built on `idb-keyval`) lives **outside** `src/core/` so the boundary scan stays green; for this spec it is only needed by tests and later wiring, documented in Store below.

### How the pieces connect at boot

```mermaid
flowchart TD
  A[genomes/visual/arcilla-viva.json] -->|JSON import| B[default.ts: validate as Default_Visual_Genome]
  B --> C[css-variables.ts: genome to CSS custom properties]
  C --> D[Boot_Page /os: inline :root style block]
  D --> E[Browser paints with --clay-* variables]
  F[styles/global.css @theme inline] -->|maps --color-* to --clay-color-*| E
```

The boot page runs the validator and the CSS-variable generator **at build time** (Astro static output), inlining a `:root { … }` style block. No client JavaScript and no store or clock are needed to paint it, which is why the page carries no island and sets no custom cursor.

### Core boundary (Requirement 2)

`src/core/` depends only on TypeScript, Zod, and other `src/core/` modules. It never imports React, `src/shell/`, `src/kit/`, `src/ai/`, or `src/pages/`, and never calls the DOM or `fetch`. The two places this could leak are handled deliberately:

- **Browser storage.** The `DataStore` implementations in core talk to a `StorageBackend` interface (namespaced async key-value). The `In_Memory_Store` uses an in-memory backend. The `IndexedDB_Store_Adapter` is written entirely against an injected `StorageBackend` and never names `indexedDB` itself. The single factory that wraps `idb-keyval` (and therefore touches the `indexedDB` global) is defined outside the core import graph and injected where persistence is wired. This keeps browser-storage access confined to the adapter's backend (Requirement 2.2) while leaving core portable: a native ClayOS supplies a native backend instead.
- **Privileged capability construction.** The `SystemSourceFeed` is produced by the store bootstrap that constructs the store, not by the app-facing `DataStore` interface. Apps receive only the `DataStore` face; the `feed` capability is retained by system wiring. This privileged construction lives at the composition edge, so the app-facing interface stays free of any way to fill a system source (Requirements 11.21, 11.22).
- **Time and randomness.** Only `src/core/time/` reads the wall clock or generates entropy. Everywhere else receives a `Clock` and a `Random_Generator` by injection.

Both rules are enforced, not just documented: the `validate` script scans `src/core/` for forbidden imports and for raw time/random calls (Requirements 2.3, 12.4, 14.7).

### Store architecture

```mermaid
flowchart LR
  subgraph core[src/core/store - portable]
    I[DataStore interface]
    SF[SystemSourceFeed interface]
    MS[InMemoryStore] --> I
    MS --> SF
    IX[IndexedDbStoreAdapter] --> I
    IX --> SF
    IX -->|injected| B[StorageBackend interface]
    MB[MemoryBackend] --> B
  end
  subgraph edge[outside core - browser only]
    KB[idbKeyvalBackend factory] -.implements.-> B
    KB -->|calls| G[(indexedDB global)]
  end
```

A `DataStore` exposes collections keyed by name within a `Profile`. Keys are namespaced `profile:collection:recordId`, which gives profile isolation (Requirement 11.8) and collection separation for free, in both implementations. The store can also describe a profile's collections (name, record field names, system-source flag) so later specs can send that schema to the AI at app birth (Requirements 11.9, 11.11).

**App-facing surface vs privileged surface.** The store splits into two capabilities built from the same underlying state:

- `DataStore` is the surface given to apps: `listCollections`, `defineCollection`, `read`, `put`, `remove`, and `subscribe`. Every mutating operation on a system-source collection (for the hackathon, `news`) is rejected through this surface, so apps can never write or redefine a system source (Requirements 11.6, 11.13, and the `defineCollection` rule below).
- `SystemSourceFeed` is a separate privileged capability with a single operation, `feed(profileId, collection, records)`, which is the **only** way to fill a system-source collection (Requirements 11.20–11.22). It is constructed by the store bootstrap and handed only to system wiring (for example the `/api/news` client in a later spec), never to apps. Keeping `feed` off the `DataStore` interface is what guarantees app-side `put`/`remove` on `news` always fail even while the feed keeps it current.

**System-source declaration.** System-source collections are declared by the privileged side (the store bootstrap that also produces the `SystemSourceFeed`), for every Profile including newly created "Start your own" Profiles. `defineCollection` through the app-facing `DataStore` can neither create nor redefine a system-source collection (Requirement 11.6; design decision below).

**Live updates.** `subscribe(profileId, collection, listener)` registers a plain function and returns an unsubscribe function (Requirement 11.15). A successful `put`, `remove`, or `feed` on a collection notifies the listeners subscribed to that exact `(profile, collection)` pair and no others (Requirements 11.16–11.19, 11.23, and the feed-notification decision below). This is framework-free: no React, no DOM, just function callbacks, so a shared collection (e.g. a live Dev News) updates every app that reads it.

### Store design decisions

These fill gaps the requirements leave open. Each is small and stated so later specs can rely on it:

- **Feed replaces, not appends.** `feed` replaces the current records of the system-source collection in that Profile with the fed snapshot. *Rationale:* a Hacker News top-stories response is a whole current list, not an append log, so the collection should mirror the latest snapshot.
- **Feed notifies subscribers.** `feed` notifies that collection's subscribers in that Profile, so a live Dev News re-renders; it does not notify other collections or other profiles, so `put`/`remove` notification scoping (Requirement 11.18) still holds for feed too.
- **`defineCollection` on an existing name.** If the name already exists in the Profile, `defineCollection` is a no-op when the new schema is equal to the existing one, and is rejected with a typed `collection_conflict` error when it differs. *Rationale:* one app's birth must not silently change a collection another app already shares.
- **`defineCollection` cannot touch system sources.** Through the app-facing `DataStore`, `defineCollection` can neither create a new system-source collection nor redefine an existing one; attempting to define over `news` is rejected (`system_source_read_only`). System sources exist only because the privileged bootstrap declared them.
- **Typed errors only.** `put`, `remove`, and `defineCollection` reject forbidden targets with a typed, discriminated `StoreError` (codes `system_source_read_only`, `collection_conflict`, `unknown_collection`), never a thrown string.
- **Listener isolation.** Subscribers are plain functions; if one listener throws, the error is isolated so the other listeners still run and the originating `put`/`remove`/`feed` still succeeds.
- **In-process notifications.** For the IndexedDB adapter, `subscribe` notifications are in-process (same tab) for this spec; cross-tab synchronization is out of scope here.

## Components and Interfaces

### Genome module (`src/core/genome/`)

```ts
// kit-types.ts — single source of truth
export const KIT_TYPES = [
  "list", "cards", "table", "chart", "calendar", "timer", "form", "text",
] as const;                       // the 8 kit pieces
export const BLOCK_TYPES = [...KIT_TYPES, "custom"] as const; // 9 allowed block types
export type KitType = (typeof KIT_TYPES)[number];
export type BlockType = (typeof BLOCK_TYPES)[number];

// schema.ts
export const AppGenomeSchema: z.ZodType<AppGenome>;  // z.strictObject, format 1
export type AppGenome = /* inferred */;

// validate.ts
export type FieldError = { path: string; message: string };
export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: FieldError[] };

export function parseAppGenome(input: unknown): ValidationResult<AppGenome>;

// fallback.ts
export function fallbackTemplate(type: KitType): AppGenome;      // one per kit piece
export const FALLBACK_TEMPLATES: Record<KitType, AppGenome>;
```

- `parseAppGenome` never throws on invalid input; it returns `{ ok: false, errors }`. Each `FieldError` carries a dotted `path` (for example `blocks.0.type`) and a human message, derived from `z.treeifyError` so every failing field is named with its reason (Requirement 3.9).
- The block schema is a `z.discriminatedUnion("type", …)`: a `custom` option that requires a `piece` string, and one option for each kit type that has no `piece` key (so a non-custom block carrying `piece` fails as an unrecognized key — Requirements 3.10, 3.11). A block whose `type` is outside the nine values fails the discriminator (Requirements 3.2, 3.3).
- `blocks` is `z.array(Block).min(1).max(12)` (Requirement 3.4). The top-level object and every nested object are strict, so any field outside format 1 is rejected (Requirement 3.5). `end` is optional (`{ when, message }`), `parents` is a string array that may hold two ids (Requirement 3.7), `reads`/`writes` are optional collection-name strings (Requirement 3.8), and `hypothesis` is `z.string().nullable()` (Requirement 3.12).

### Visual module (`src/core/visual/`)

```ts
// schema.ts
export const VisualGenomeSchema: z.ZodType<VisualGenome>;  // strict, optional name, NO cursor gene
export type VisualGenome = /* inferred */;
export function parseVisualGenome(input: unknown): ValidationResult<VisualGenome>;

// contrast.ts
export function contrastRatio(a: Color, b: Color): number;          // WCAG 2.1, 1..21
export const REQUIRED_TEXT_PAIRS: readonly [keyof Colors, keyof Colors][]; // the 4 pairs
export type AaResult =
  | { pass: true }
  | { pass: false; failing: { pair: [string, string]; ratio: number }[] };
export function checkAa(genome: VisualGenome): AaResult;

// css-variables.ts
export type CssVariables = Record<string, string>;      // e.g. { "--clay-color-ground": "#F4EFE6" }
export function toCssVariables(genome: VisualGenome): CssVariables;

// default.ts
export const DEFAULT_VISUAL_GENOME: VisualGenome;        // arcilla-viva.json, validated
```

- `VisualGenomeSchema` mirrors `genome-format.md`: `format`, `id`, optional `name`, `gen`, `parents`, `colors` (the 12 named colors), `type` (`display`, `ui`, `mono`, `scale`), `shape` (`radius`, `density`), `motion` (`style`, `durationMs`), `locked`, `reason`. It defines **no cursor gene at any level** and is strict, so a `cursor` key anywhere is rejected (Requirements 6.2, 6.3).
- `contrastRatio` computes WCAG 2.1 relative luminance and returns `(Llighter + 0.05) / (Ldarker + 0.05)`, which is symmetric and bounded to `[1, 21]` (Requirements 7.1–7.3). It validates hex input and signals an error on malformed colors (error-condition coverage).
- `checkAa` evaluates `contrastRatio` for exactly `REQUIRED_TEXT_PAIRS` — `ink`/`ground`, `ink`/`surface`, `muted`/`surface`, `onAccent`/`accent` — and reports pass only when all are ≥ 4.5, otherwise names each failing pair (Requirements 8.1–8.3).
- `toCssVariables` flattens the genome's **design tokens** (the leaf values under `colors`, `type`, `shape`, `motion`) into one CSS custom property each, naming them `--clay-color-*`, `--clay-type-*`, `--clay-shape-*`, `--clay-motion-*`. Metadata (`format`, `id`, `name`, `gen`, `parents`, `locked`, `reason`) produces no variable. Numbers are formatted with their unit (`radius` → px, `durationMs` → ms, `scale` unitless). It emits no cursor property (Requirements 9.1–9.3).

### Token mapping in Tailwind

`src/styles/global.css` imports Tailwind and maps utilities to the runtime variables with `@theme inline`, so components use semantic utility classes and never branch on the theme (`genome-format.md`: "components never branch on the theme"):

```css
@import "tailwindcss";
@theme inline {
  --color-ground:   var(--clay-color-ground);
  --color-surface:  var(--clay-color-surface);
  --color-ink:      var(--clay-color-ink);
  /* …one mapping per token… */
  --font-display:   var(--clay-type-display);
  --radius-window:  var(--clay-shape-radius);
}
```

The `--clay-*` variables are set on `:root` by whoever applies a genome (at build time on the boot page; live at runtime in later specs). Re-theming only rewrites `--clay-*` values.

### Store module (`src/core/store/`)

```ts
// types.ts
export type RecordId = string;
export type StoreRecord = { id: RecordId } & Record<string, unknown>;

export interface CollectionSchema {
  name: string;
  fields: string[];
  systemSource: boolean;          // true for read-only sources like "news"
}
export interface ProfileSchema { profileId: string; collections: CollectionSchema[]; }

export type StoreListener = (collection: string) => void;   // plain function, framework-free
export type Unsubscribe = () => void;

// Typed, discriminated errors — never thrown strings
export type StoreErrorCode =
  | "system_source_read_only"     // put/remove/defineCollection targeting a system source
  | "collection_conflict"         // defineCollection with a differing schema for an existing name
  | "unknown_collection";         // operation on a collection that was never defined
export class StoreError extends Error { constructor(readonly code: StoreErrorCode, message: string); }

// App-facing surface
export interface DataStore {
  listCollections(profileId: string): CollectionSchema[];                     // Req 11.9, 11.11
  defineCollection(profileId: string, schema: CollectionSchema): void;        // Req 11.10
  read(profileId: string, collection: string): Promise<StoreRecord[]>;        // Req 11.7
  put(profileId: string, collection: string, record: StoreRecord): Promise<void>;   // Req 11.5; rejects system sources (11.6)
  remove(profileId: string, collection: string, id: RecordId): Promise<void>; // Req 11.12; rejects system sources (11.13)
  subscribe(profileId: string, collection: string, listener: StoreListener): Unsubscribe; // Req 11.15
}

// Privileged surface — NOT handed to apps (Req 11.21, 11.22)
export interface SystemSourceFeed {
  feed(profileId: string, collection: string, records: StoreRecord[]): Promise<void>; // Req 11.20
}

// StorageBackend — the only thing the IndexedDB adapter depends on
export interface StorageBackend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
}
```

- `InMemoryStore` and `IndexedDbStoreAdapter` each implement both `DataStore` and `SystemSourceFeed` (Requirement 11.2) and pass one shared contract test suite, so they are interchangeable (Requirement 11.25). The in-memory implementation is the default for tests (synchronous backend); the adapter is tested over `fake-indexeddb` or a `MemoryBackend`. The store bootstrap constructs an implementation and hands the `DataStore` face to apps while keeping the `SystemSourceFeed` face for system wiring only.
- Record keys are namespaced `${profileId}:${collection}:${record.id}`, giving per-profile and per-collection isolation in both backends (Requirements 11.1, 11.3, 11.8).
- `defineCollection` creates a typed collection in a Profile (Requirement 11.10). On a name that already exists it is a no-op if the schema is equal and rejects with `collection_conflict` if it differs; a `defineCollection` targeting a system-source collection rejects with `system_source_read_only`. After a successful define, `listCollections(profileId)` includes a descriptor equal to the schema (Requirement 11.11).
- A `put` or `remove` to a collection whose schema has `systemSource: true` is rejected with a typed `StoreError` (`system_source_read_only`) and no state change (Requirements 11.6, 11.13). `read` of a system source returns its records like any other collection (Requirement 11.7). `put`/`remove` on an undefined collection rejects with `unknown_collection`.
- `remove(profileId, collection, id)` deletes the record with that id from a non-system collection (Requirement 11.12); a later read never returns it (Requirement 11.14).
- `subscribe` registers a plain-function listener for one `(profile, collection)` pair and returns an unsubscribe function (Requirement 11.15). A successful `put`, `remove`, or `feed` notifies every listener on that exact pair (Requirements 11.16, 11.17, feed decision) and no listener on any other pair (Requirement 11.18). After the returned function runs, that listener receives no further notifications (Requirement 11.19). A throwing listener is isolated: the others still run and the write still succeeds.
- `SystemSourceFeed.feed` replaces the collection's records with the fed snapshot (design decision), is the only way to fill a system source (Requirements 11.20, 11.21, 11.23), and notifies that collection's subscribers in that Profile (feed decision). It is provided separately from the `DataStore` interface so apps never see it (Requirement 11.22); `put` to `news` keeps failing after a feed (Requirement 11.24).
- `profiles.ts` provides the demo profile and a `createProfile()` helper for "Start your own" profiles. A fresh profile starts empty of app data but has its system-source collections (e.g. `news`) declared by the privileged bootstrap (Requirement 11.4 plus the system-source declaration decision).

### Time module (`src/core/time/`)

```ts
// clock.ts
export interface Clock { now(): Date; }
export const systemClock: Clock;                 // the only wall-clock reader in core
export function fixedClock(instant: Date): Clock; // for tests and the time slider
export function scriptedClock(instants: Date[]): Clock;

// random.ts
export interface Random { nextU32(): number; nextFloat(): number; nextInt(min: number, max: number): number; }
export function createRandom(seed: number): Random;  // deterministic, reproducible
```

- `createRandom` uses a small, well-known seeded PRNG (mulberry32-style): the same seed always yields the same sequence on every run (Requirements 12.2, 12.3). It injects no entropy of its own.
- `systemClock` is the single place in core allowed to read the wall clock. Callers that need time take a `Clock` (Requirements 12.1, 12.4). The validate determinism scan allows raw time/random calls only under `src/core/time/`.

### i18n (`src/i18n/en.json`)

A flat JSON map of keys to English strings for every user-facing string introduced in this spec (Requirement 13.1). For Spec 1 that is a small set (for example the `/os` document title and any boot/error copy). `es.json` is intentionally absent and deferred to Spec 8 (Requirement 13.2).

### Boot page (`src/pages/os/index.astro`)

A static Astro page at `/os` (Requirement 10.5). At build time it imports `DEFAULT_VISUAL_GENOME`, runs `toCssVariables`, and inlines a single `:root { … }` style block plus `src/styles/global.css` (Requirements 10.1, 10.2). It renders no other UI and sets no custom cursor (Requirements 10.3, 10.4). `/` is left for the landing page in Spec 7.

### Validate script (`scripts/validate.ts`, `npm run validate`)

Run with `tsx`. It performs five checks and aggregates all failures before exiting (so one run reports everything wrong).

**Validation_Registry (routing).** The script does not guess a schema from a file's shape. Instead `scripts/validation-registry.ts` exports a plain array of `{ pattern, schemaName, schema }` entries, matched **first-match-wins**:

```ts
// scripts/validation-registry.ts
export interface RegistryEntry {
  pattern: string;                 // glob, e.g. "genomes/visual/**"
  schemaName: string;              // "visual-genome" | "app-genome"
  schema: z.ZodType;               // VisualGenomeSchema | AppGenomeSchema
}
export const VALIDATION_REGISTRY: RegistryEntry[] = [
  { pattern: "genomes/visual/**",        schemaName: "visual-genome", schema: VisualGenomeSchema }, // Req 14.8
  { pattern: "genomes/apps/**",          schemaName: "app-genome",    schema: AppGenomeSchema },    // Req 14.9
  { pattern: "src/demo/genomes/**",      schemaName: "app-genome",    schema: AppGenomeSchema },    // Req 14.9
  { pattern: "powers/**/references/**",  schemaName: "app-genome",    schema: AppGenomeSchema },    // Req 14.9
];
```

The registry module lives in `scripts/` (a non-core module), so `src/core/` stays free of filesystem access; it imports the two schemas from core but does no I/O itself. A later spec adds an entry (for example the AI-response-cache schema for `src/demo/cache/**`) without touching the checks the script performs (Requirement 14.12).

1. **Genome schema validation (registry-routed).** Discover every JSON file under the scanned folders `genomes/`, `src/demo/`, and `powers/**/references/`. For each file, find the first `VALIDATION_REGISTRY` entry whose `pattern` matches and validate the file against that entry's `schema`, reporting each failing file with its field reasons (Requirements 14.1, 14.4). A file under a scanned folder that matches **no** entry is listed as "not validated yet" and is excluded from the failures that set the exit status (Requirements 14.10, 14.11) — this is how `src/demo/requests.json`, the AI-response cache, and the simulated week avoid being treated as app genomes. The "not validated yet" listing covers only JSON files under the scanned folders, so repo config like `package.json` or `plugin.json` is never listed. A genome that does not match `genome-format.md` is reported, never silently accepted by loosening the schema (Requirement 14.6).
2. **AA contrast.** Run `checkAa` on every file the registry maps to the visual-genome schema and fail, naming each offending file and pair, if any required pair is below 4.5 (Requirement 14.2).
3. **Custom cursor scan.** Fail if any file under `src/` contains `cursor: url(`, `cursor: none`, or the Tailwind class `cursor-none`, naming each offending file (Requirement 14.3).
4. **Core import boundary scan.** Fail if any module under `src/core/` imports React or anything from `src/shell/`, `src/kit/`, `src/ai/`, or `src/pages/`, or makes a direct DOM/`fetch` call (Requirements 2.3, 14.5).
5. **Core determinism scan.** Fail if any file under `src/core/` **outside** `src/core/time/` uses `Date.now()`, no-argument `new Date()`, or `Math.random()`, naming the file (Requirements 12.4, 14.7).

The script exits non-zero if any check fails, and exits zero only when every registry-matched file passes its assigned schema, every visual genome passes AA, no custom cursor is present, no core module breaks the import boundary, and no forbidden time/random call exists (Requirement 14.5). Files listed as "not validated yet" never affect the exit status (Requirement 14.11). Output is grouped by check with file paths and reasons, and includes the "not validated yet" list for visibility.

```mermaid
flowchart TD
  S[npm run validate] --> D[discover JSON in genomes, src/demo, powers refs]
  D --> M{first registry pattern match?}
  M -- yes --> V1[validate against entry schema]
  M -- no --> N[list as 'not validated yet' - not a failure]
  V1 --> V2[AA contrast on visual genomes]
  N --> V2
  V2 --> V3[scan src for custom cursor]
  V3 --> V4[scan core for forbidden imports / DOM / fetch]
  V4 --> V5[scan core minus time for Date.now/new Date/Math.random]
  V5 --> R{any failure?}
  R -- yes --> X[print all failures, exit 1]
  R -- no --> O[exit 0]
```

## Data Models

### App genome (format 1)

| Field | Type | Notes |
|---|---|---|
| `format` | `1` (literal) | version marker |
| `id` | string | `<species>-v<gen>` |
| `species` | string | |
| `gen` | integer ≥ 1 | |
| `parents` | string[] | 0–2 ids (2 for hybrids, Req 3.7) |
| `born` | ISO 8601 string | |
| `request` | string | |
| `purpose` | string | |
| `environments` | string[] | e.g. `["any"]` |
| `blocks` | Block[] | 1–12 (Req 3.4) |
| `end?` | `{ when: string; message: string }` | optional (Req 3.6) |
| `locked` | string[] | locked paths |
| `hypothesis` | string \| null | (Req 3.12) |

**Block** is a discriminated union on `type`:

- Kit block: `{ id: string; type: KitType; props: Record<string, unknown>; reads?: string; writes?: string }` — no `piece` key allowed (Req 3.11).
- Custom block: `{ id: string; type: "custom"; piece: string; props: Record<string, unknown>; reads?: string; writes?: string }` — `piece` required (Req 3.10).

All objects are strict (unknown keys rejected, Req 3.5). This shape validates the Power's `example-dev-news.json` (text + cards blocks, `end`, `hypothesis: null`) and the `spending-v2` example in `genome-format.md`.

### Visual genome (format 1)

| Field | Type | Notes |
|---|---|---|
| `format` | `1` (literal) | |
| `id` | string | `visual-<name>` |
| `name?` | string | optional (present in the 3 shipped files) |
| `gen` | integer ≥ 1 | |
| `parents` | string[] | |
| `colors` | 12 named hex colors | `ground, surface, ink, muted, accent, onAccent, border, life, lifeSoft, fossil, field, accentSoft` |
| `type` | `{ display, ui, mono: string; scale: number }` | |
| `shape` | `{ radius: number; density: string }` | |
| `motion` | `{ style: string; durationMs: number }` | |
| `locked` | string[] | locked gene paths |
| `reason` | string | |

No cursor gene exists at any level (Req 6.3). **Design tokens** = the leaf values of `colors`, `type`, `shape`, `motion` (20 tokens), each producing exactly one CSS variable.

### Store records and schema

- `StoreRecord` = `{ id: string } & Record<string, unknown>`, JSON-serializable.
- `CollectionSchema` = `{ name, fields: string[], systemSource: boolean }` serves double duty: it is both the input to `defineCollection` and the descriptor returned by `listCollections`, so a defined schema and its listed descriptor compare equal (Requirement 11.11). `ProfileSchema` = `{ profileId, collections: CollectionSchema[] }`. `news` is the one `systemSource: true` collection for the hackathon, declared for every Profile by the privileged bootstrap.
- `StoreError` carries a discriminated `code` (`system_source_read_only`, `collection_conflict`, `unknown_collection`); mutating operations on forbidden or unknown targets reject with it rather than a thrown string.

### Store capabilities

- `DataStore` (app-facing): `listCollections`, `defineCollection`, `read`, `put`, `remove`, `subscribe`.
- `SystemSourceFeed` (privileged, not given to apps): `feed(profileId, collection, records)`, which replaces a system source's records and notifies its subscribers.
- Both capabilities are implemented by `InMemoryStore` and `IndexedDbStoreAdapter` over the same namespaced key space; the bootstrap decides who receives which face.

### Time and random

- `Clock` returns a `Date`. `fixedClock` / `scriptedClock` are deterministic sources for tests and the slider.
- `Random` is created from a numeric seed and yields a reproducible sequence (`nextU32`, `nextFloat` in `[0,1)`, `nextInt(min,max)` inclusive).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

This feature is a strong fit for property-based testing: the genome validators, the contrast function, the CSS-variable generator, the store, and the seeded PRNG are pure, input-varying logic with clear universal guarantees. Scaffolding, the boot page, and the validate script are not property-shaped and are covered by example, integration, and smoke tests in the Testing Strategy. The properties below were consolidated during prework (round-trips, rejection invariants, coverage, isolation, reproducibility), removing redundant criteria noted there.

### Property 1: App genome serialization round-trip

*For any* valid App_Genome `g`, parsing the result of serializing `g` to JSON yields a genome equal to `g`.

**Validates: Requirements 4.1, 3.1, 3.2**

### Property 2: Non-kit block types are rejected

*For any* string that is not one of the nine allowed block types, an App_Genome containing a block of that type fails validation.

**Validates: Requirements 3.3**

### Property 3: Block-count bounds

*For any* App_Genome that is well-formed except for its block count, validation succeeds when the count is between 1 and 12 inclusive and fails when it is 0 or greater than 12.

**Validates: Requirements 3.4**

### Property 4: Unknown fields are rejected at any level

*For any* valid App_Genome or Visual_Genome, inserting a key that is not defined by format 1 at any object level (including a `cursor` key) causes validation to fail.

**Validates: Requirements 3.5, 6.2, 6.3**

### Property 5: A piece reference is coupled to the custom type

*For any* block, validation accepts a `piece` reference if and only if the block's `type` is `custom`: a `custom` block without `piece` is rejected, and a non-`custom` block with `piece` is rejected.

**Validates: Requirements 3.10, 3.11**

### Property 6: Visual genome serialization round-trip

*For any* valid Visual_Genome `v`, parsing the result of serializing `v` to JSON yields a genome equal to `v`.

**Validates: Requirements 6.1**

### Property 7: Contrast is symmetric

*For any* two colors `a` and `b`, `contrastRatio(a, b)` equals `contrastRatio(b, a)`.

**Validates: Requirements 7.2**

### Property 8: Contrast is bounded to [1, 21]

*For any* two colors, the contrast ratio is greater than or equal to 1 and less than or equal to 21.

**Validates: Requirements 7.3**

### Property 9: AA checker passes exactly when every required pair clears 4.5

*For any* Visual_Genome, the Contrast_Checker reports passing if and only if every Required_Text_Pair has a contrast ratio of at least 4.5; when it reports failing, the pairs it names are exactly those below 4.5.

**Validates: Requirements 8.1, 8.2, 8.3**

### Property 10: CSS variable coverage and uniqueness

*For any* valid Visual_Genome, the CSS_Variable_Generator output contains exactly one CSS custom property for each design token, with no duplicate property names and no property that sets a cursor.

**Validates: Requirements 9.1, 9.2, 9.3**

All store properties below (11–13 and 15–19) run through one shared contract suite parametrized over both the In_Memory_Store and the IndexedDB_Store_Adapter, so both implementations are held to the identical guarantees (Requirement 11.25).

### Property 11: Store write/read round-trip

*For any* Profile, Collection, and record, writing the record and then reading that Collection in the same Profile returns a record equal to the one written. This holds for both the In_Memory_Store and the IndexedDB_Store_Adapter.

**Validates: Requirements 11.5, 11.1, 11.7, 11.25**

### Property 12: System-source collections reject app mutations

*For any* System_Source_Collection in any state (empty or filled by a feed) and any record, a `put`, a `remove`, or a `defineCollection` through the app-facing `DataStore` is rejected with a typed `StoreError` and leaves that Collection's contents unchanged.

**Validates: Requirements 11.6, 11.13, 11.24**

### Property 13: Profiles are isolated

*For any* two distinct Profiles, a record written in one Profile is never returned when reading any Collection of the other Profile.

**Validates: Requirements 11.8, 11.3**

### Property 14: Seeded random is reproducible

*For any* seed, two Random_Generators created from that seed produce identical sequences of values.

**Validates: Requirements 12.2, 12.3**

### Property 15: defineCollection / listCollections round-trip

*For any* Profile and any non-system CollectionSchema, after `defineCollection(profileId, schema)` the descriptor list returned by `listCollections(profileId)` contains a descriptor equal to that schema.

**Validates: Requirements 11.10, 11.11, 11.25**

### Property 16: Remove then read returns no record

*For any* Profile, non-system Collection, and record written to it, after `remove(profileId, collection, record.id)` a read of that Collection in that Profile returns no record with that id.

**Validates: Requirements 11.12, 11.14, 11.25**

### Property 17: Subscribers are notified for their own put/remove and only theirs

*For any* set of `(Profile, Collection)` pairs with a listener subscribed to a chosen pair, every successful `put` and `remove` on the chosen pair notifies that listener, and no successful `put` or `remove` on any other pair notifies it.

**Validates: Requirements 11.16, 11.17, 11.18, 11.25**

### Property 18: Unsubscribe stops notifications

*For any* subscription, after its returned unsubscribe function is called, no later `put` or `remove` on that Collection in that Profile notifies the listener.

**Validates: Requirements 11.19, 11.25**

### Property 19: Feed replaces records and notifies subscribers

*For any* Profile, System_Source_Collection, and list of records, after `feed(profileId, collection, records)` a read of that Collection in that Profile returns exactly the fed records (replacing any prior contents), and every listener subscribed to that `(Profile, Collection)` pair is notified.

**Validates: Requirements 11.20, 11.23, 11.25**

### Property 20: Validation_Registry routing

*For any* file path and the Validation_Registry, the router selects the schema of the first entry whose pattern matches the path, and reports a path matched by no entry as "not validated yet" (never as a failure). Adding an entry changes routing only for paths that newly match it.

**Validates: Requirements 14.1, 14.10, 14.11, 14.12**

## Error Handling

ClayOS treats invalid genomes as expected, normal input — never as crashes. The UI never shows raw errors (handled in later specs); this spec defines the typed results they build on.

- **Validation results, not exceptions.** `parseAppGenome` and `parseVisualGenome` return `{ ok: false, errors: FieldError[] }` for invalid input and never throw. Errors come from `z.treeifyError`, flattened into `{ path, message }` pairs so every failing field is named with its reason (Requirements 3.9, 14.4). `z.prettifyError` provides a human-readable multi-line form for CLI output.
- **Fallback templates.** When a produced genome fails validation, callers in later specs attempt one AI repair, then fall back to `fallbackTemplate(closestKitType)`; this spec guarantees each of the eight templates is itself valid (Requirement 5.2), so the fallback path can never itself fail validation.
- **Contrast input errors.** `contrastRatio` validates hex color input and signals a typed error (or throws a documented `InvalidColorError`) on malformed colors, rather than returning a misleading number. Property 8's generator includes malformed-color cases to confirm bad input is signaled, not silently coerced.
- **Store errors.** Mutating operations through the app-facing `DataStore` reject with a typed, discriminated `StoreError`, never a thrown string: a `put`/`remove`/`defineCollection` targeting a system-source collection rejects with code `system_source_read_only` and makes no change (Requirements 11.6, 11.13, 11.24); a `defineCollection` whose schema differs from an existing collection of the same name rejects with `collection_conflict` (and is a silent no-op when equal); a `put`/`remove` on an undefined collection rejects with `unknown_collection`. Reads of an unknown collection return an empty list rather than throwing. A malformed record (`put`, `feed`) or collection schema (`defineCollection`) is rejected with `invalid_input`, whose message is a short summary and never echoes the payload. Subscriber callbacks are isolated: a listener that throws is caught so the other listeners still run and the originating `put`/`remove`/`feed` still succeeds. The IndexedDB adapter surfaces backend failures as typed `StoreError`s; the in-memory store cannot fail on I/O.
- **Validate script.** The script aggregates all failures across its five checks and prints them grouped by check with file paths and reasons, then exits non-zero; it exits zero only when every check passes (Requirements 14.4, 14.5). A genome that deviates from `genome-format.md` is reported as a mismatch; the schema is never loosened to accept it (Requirement 14.6).
- **Determinism violations.** Raw `Date.now()`, no-argument `new Date()`, or `Math.random()` under `src/core/` (outside `src/core/time/`), and forbidden cross-layer imports, are build-blocking errors reported by the validate scans (Requirements 2.3, 12.4, 14.7) — caught before they can corrupt replay.

## Testing Strategy

Tests live next to the code as `*.test.ts` (unit, example, integration) and `*.prop.test.ts` (property-based), per `structure.md` and Requirement 1.8.

### Property-based tests (fast-check, ≥ 100 runs each)

Each property in the Correctness Properties section is implemented by a **single** fast-check property, configured to run at least 100 iterations, and tagged with a comment in the form:

`// Feature: clayos-foundation, Property {number}: {property text}`

Generators (arbitraries) to build:

- **`arbAppGenome`** — valid app genomes: random `id`/`species`/`request`/`purpose`, `gen ≥ 1`, `parents` of length 0–2, ISO `born`, `environments`, 1–12 blocks each with a `type` drawn from the nine allowed values and a `props` record, `custom` blocks always carrying a `piece` string and non-custom blocks never carrying one, optional `end`, `locked` paths, and `hypothesis` as string or null. Used by Properties 1, 3, 4, 5.
- **`arbNonKitType`** — `fc.string()` filtered to exclude the nine allowed block types. Used by Property 2.
- **`arbVisualGenome`** — valid visual genomes: twelve hex colors, `type`/`shape`/`motion` objects, optional `name`, `locked`, `reason`. A variant with controllable color pairs feeds Property 9 (both passing and sub-threshold cases). Used by Properties 4, 6, 9, 10.
- **`arbColor` / `arbColorPair`** — random hex colors, including malformed strings for the contrast error-condition case. Used by Properties 7, 8.
- **`arbRecord`** — JSON-serializable store records with a string `id`. Used by Properties 11, 12, 16, 19.
- **`arbProfilePair`** — two distinct profile ids plus records to write. Used by Property 13.
- **`arbCollectionSchema`** — random non-system `CollectionSchema` values (name, field-name list, `systemSource: false`). Used by Property 15.
- **`arbStoreOps`** — sequences of store operations (`put`, `remove`, `feed`) over a small set of `(profile, collection)` pairs, used to drive the notification and feed properties (17, 19) and to assert notification scope across pairs.
- **`arbSubscriptionPlan`** — a chosen `(profile, collection)` pair with a listener plus a set of other pairs receiving operations, for notification scope and unsubscribe (Properties 17, 18).
- **`arbRegistryAndPath`** — a Validation_Registry (ordered `{ pattern, schemaName }` entries) and a file path, including paths that match one, several, or no entries. Used by Property 20.
- **`arbSeed`** — 32-bit integer seeds. Used by Property 14.

Store properties (11, 12, 13, 15, 16, 17, 18, 19) run through a **shared contract suite** parametrized over both `InMemoryStore` and `IndexedDbStoreAdapter` (the adapter over `fake-indexeddb` or a `MemoryBackend`), so both implementations are held to the same guarantees (Requirements 11.2, 11.25). This is the model-based pattern: the two implementations must agree. The suite uses the `DataStore` face for app operations and the privileged `SystemSourceFeed` face for `feed`, so a test can both fill `news` and confirm an app-side `put` to `news` still fails (Requirements 11.24, 11.22). Property 20 tests the pure registry router directly (no store), not the contract suite.

### Example and edge-case unit tests

- **Genome schema**: parse the shipped `example-dev-news.json` and the `spending-v2` sample (Req 3.1, 6.1); accept `end`, two parents, `reads`/`writes`, and `hypothesis` string/null (Req 3.6–3.8, 3.12); a multi-error genome whose result lists every failing path and reason (Req 3.9); inject a `cursor` key at top level and inside `colors`/`type` and expect rejection (Req 6.3).
- **Fallback templates**: `FALLBACK_TEMPLATES` has all eight kit keys, and each parses as valid (Req 5.1, 5.2).
- **Visual genome**: parse all three shipped files (Req 6.4); assert `REQUIRED_TEXT_PAIRS` equals the four pairs from `genome-format.md` (Req 8.1).
- **Contrast**: known answers — black/white = 21, equal colors = 1, plus one or two reference pairs (Req 7.1).
- **Default genome**: `DEFAULT_VISUAL_GENOME` parses and matches `arcilla-viva.json` (Req 10.1).
- **Store**: `listCollections` returns name/fields/systemSource (Req 11.9); `createProfile()` has no app data but has `news` declared by the bootstrap (Req 11.4); feed and read `news` as a system source (Req 11.7); `subscribe` returns a function (Req 11.15); the app-facing `DataStore` exposes no `feed` method and `feed` lives only on the privileged `SystemSourceFeed` (Req 11.21, 11.22); `defineCollection` with an equal schema is a no-op and with a differing schema rejects `collection_conflict` (design decision); `defineCollection` over `news` rejects `system_source_read_only` (design decision).
- **Clock**: `fixedClock(d).now()` equals `d` (Req 12.1).
- **i18n**: every string key referenced in this spec resolves in `en.json` (Req 13.1).

### Integration tests

- **Boot page**: render `/os` (via Astro's container API or the built HTML) and assert it contains the generated `--clay-*` declarations from the default genome, renders no other UI, and sets no cursor (Req 10.2–10.5).
- **Validate script**: run `scripts/validate.ts` against the clean repo (exits 0) and against seeded fixtures — a malformed genome, a sub-AA visual genome under `genomes/visual/**`, a file with `cursor: url(`, a core module importing from `src/shell/`, and a core module (outside `time/`) calling `Math.random()` — asserting each fixture makes the script exit non-zero and name the offending file with a reason (Req 2.3, 14.1–14.7). Add a fixture under a scanned folder that matches no registry pattern (for example a `src/demo/requests.json`-shaped file) and assert the script lists it as "not validated yet" and still exits 0 (Req 14.10, 14.11). Fixtures live under a temp dir so they never pollute the real tree.

### Smoke tests

- `npm run build` and `astro check` succeed; `tsconfig` has `strict: true` (Req 1.1).
- `npm test` runs and a trivial fast-check test executes (Req 1.2).
- `package.json` defines `dev`, `build`, `preview`, `test` (`vitest run`), and `validate` with the agreed commands (Req 1.3–1.7).
- `src/i18n/es.json` is absent (Req 13.2).

### Why not PBT everywhere

The scaffold (Req 1), the core-boundary and static validate behaviors (Req 2.3, 14.2–14.7), the boot page (Req 10), the i18n catalog (Req 13), and the fixed-set checks (fallback templates, the three visual files) are configuration, static-scan, rendering, or finite-enumeration concerns. Their behavior does not vary meaningfully with random input, so they are covered by smoke, integration, and example tests rather than properties, per the PBT applicability guidance. The one part of the validate script that is pure input-varying logic — the Validation_Registry router (which schema a path routes to, or "not validated yet") — is covered by a property (Property 20); the surrounding file discovery, aggregation, and exit codes stay as integration tests.

# Design Document

## Overview

This spec (Spec 2) turns the blank boot page at `/os` into the ClayOS desktop. It adds a window manager, a top bar, a dock, a notification center, a request bar, the eight kit pieces, a kit gallery at `/os/kit`, the GenomeRenderer that binds a genome to the store, a runtime theme applier, GSAP motion, and the three demo genomes. It renders the mockup `docs/design/desktop.png` in the voice and look of `.kiro/steering/design-language.md` and `.kiro/steering/voice.md`.

Everything stands on the Spec 1 core and reuses its names unchanged. Nothing here re-implements validation, the store, the visual genome, time or randomness; it imports them:

- **Store** — `createIndexedDbStore` and `createInMemoryStore` return a `StoreBootstrap` whose `store` is the app-facing `DataStore` (`listCollections`, `defineCollection`, `read`, `put`, `remove`, `subscribe`). The idb-keyval `StorageBackend` lives in `src/shell/store/idb-keyval-backend.ts`. `DEMO_PROFILE_ID` is the Active_Profile. (`src/core/store/`)
- **Visual** — `DEFAULT_VISUAL_GENOME`, `parseVisualGenome`, `toCssVariables`, `cssVariablesToRootRule`. (`src/core/visual/`)
- **Genome** — `parseAppGenome`, `AppGenomeSchema`, `KIT_TYPES`, `type Block`, `type AppGenome`. (`src/core/genome/`)
- **Time** — `type Clock` and `type Random`; the shell builds a `systemClock` and a `createRandom(seed)` at its edge. (`src/core/time/`)
- **i18n** — `src/i18n/en.json` is the single source of every UI string.

Three commitments shape the design:

1. **The core stays untouched and portable.** All new code lives in `src/shell/`, `src/kit/`, `src/pages/` and `src/demo/`. `src/core/` gains nothing. The boundary scan in `npm run validate` keeps holding because the new layers may import `src/core/` but `src/core/` never imports them.
2. **The window manager is a pure, deterministic reducer.** All of the window geometry, z-order and focus logic is a pure function `(state, action) → state` in `src/shell/desktop/window-manager.ts`, with no DOM, clock or randomness. The React layer only feeds it pointer events and reads its state. This is what lets Properties 2 and 3 be tested as plain data, with no jsdom.
3. **Pieces render genomes, the shell owns data.** A kit piece is a pure-ish React component of `(block, records, state, …)` that emits events and write requests and never imports `src/ai/`, `src/core/store/` or `src/shell/` (`structure.md`). The GenomeRenderer in the shell does every read, write, subscription and end-condition decision.

### Research summary and decisions

Checked against the installed versions and current docs while writing this design (`tech.md`: use the latest stable versions; check current docs for an API you are unsure of).

- **Astro 7 + React 19 island.** The desktop mounts as one island with `client:only="react"` (Requirement 1.1), so Astro ships no server-rendered markup for it; `/os` is still a static page that inlines the default genome's `:root` rule at build time and hydrates the island in the browser. The container and build tests from Spec 1 are updated accordingly (see Error Handling → Updated boot-page tests). ([Astro on-demand vs static](https://docs.astro.build/en/guides/on-demand-rendering/))
- **Fonts: self-hosted Fontsource, not the Astro Fonts API.** The visual genome stores literal family names (`"Instrument Serif"`, `"Geist"`, `"Geist Mono"`) and `toCssVariables` emits them verbatim into `--clay-type-*`. The Astro Fonts API's `<Font>` component registers each family under a hashed `uniqueName` (`"<name>-<hash>"`), which would not match those literals. The Fontsource packages declare `@font-face { font-family: 'Geist' }` etc. with the exact names, so importing `@fontsource/geist`, `@fontsource/geist-mono` and `@fontsource/instrument-serif` (all OFL, `security.md`) self-hosts the files and registers families whose names match the genome values (Requirement 24.6). The three packages are added to `dependencies`. ([Astro fonts guide](https://docs.astro.build/en/guides/fonts/), Fontsource `@font-face` family names verified in the packages.) Content was rephrased for compliance with licensing restrictions.
- **GSAP animates CSS custom properties and gates on reduced motion.** `gsap.to(el, { "--clay-color-ground": value })` tweens a custom property, and `gsap.matchMedia` with a `(prefers-reduced-motion: reduce)` condition runs the fades-only path; both are used by the theme applier and the window/block motion. ([GSAP CSS plugin](https://gsap.com/docs/v3/GSAP/CorePlugins/CSS/), [gsap.matchMedia](https://gsap.com/docs/v3/GSAP/gsap.matchMedia%28%29/)) Content was rephrased for compliance with licensing restrictions.
- **Derived colors via `color-mix()`.** The Environment chip dot, window shadow and translucent dock all need colors the visual genome has no token for, and components may hold no color literal (Requirement 26.1). They are derived in `src/styles/global.css` with `color-mix(in oklab|srgb, var(--clay-…) …%, …)` over existing `--clay-*` tokens, so they re-theme automatically and contain no hex. `color-mix()` is chosen over relative color syntax for its wider baseline support. ([MDN color-mix](https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/color-mix), [MDN relative colors](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Colors/Using_relative_colors)) Content was rephrased for compliance with licensing restrictions.

A contrast pass over the three shipped genomes (run with `contrastRatio` from Spec 1) fixed which text pairs the kit and shell may use; the numbers and the two forbidden pairs are in Data Models → Text color pairs.

## Architecture

### Layer map and boundaries

```
src/
  kit/                      pieces render one block, emit events, never touch store/ai/shell
    types.ts                KitPieceProps, PieceState, KitEvent, WriteRequest, WriteOutcome
    index.ts                KIT_PIECES: Record<KitType, KitPieceComponent>
    list/  cards/  table/  chart/  calendar/  timer/  form/  text/
    shared/                 Skeleton, ErrorState, EmptyState, FindField, Icon, hooks
    text/template.ts        Template_Expression parser (pure)
    form/free-text.ts       "Coffee 180" to { label, amount } (pure)
    fixtures.ts             gallery sample blocks and records
  shell/
    desktop/
      window-manager.ts     pure reducer: open/focus/close/move/resize/side-by-side  (Properties 2, 3)
      useWindowManager.ts    React binding + pointer drag/resize
      Desktop.tsx            island root; wires store, clock, random, theme, handlers
      WindowFrame.tsx TitleBar.tsx ResizeHandle.tsx WorkArea.tsx
      app-identity.ts        App_Title, App_Monogram (pure)
      generation-label.ts    "Gen 4 · evolved 2 days ago" wording (pure, takes instants)
    renderer/
      GenomeRenderer.tsx     reads, writes, subscribes, end condition, streaming, scroll steps
      render-genome.ts       pure block-to-piece resolution used by the totality test
    theme/theme-applier.ts   writes --clay-* onto :root; GSAP color tween on re-theme
    motion/motion.ts         window open/close, block entrance; reduced-motion via matchMedia
    topbar/  dock/  notifications/  request-bar/
    store/idb-keyval-backend.ts         (exists from Spec 1)
  pages/os/index.astro       mounts <Desktop client:only="react" />, keeps the :root rule
  pages/os/kit.astro         kit gallery
  demo/genomes/*.json        7-minute-workout-v1, spending-v1, dev-news-v1
  styles/global.css          @theme tokens (exists) + derived color-mix variables (added)
  i18n/translate.ts          createTranslator(catalog) -> t(key, values?): en.json lookup, fills {name}
```

Dependency rule, enforced by the Spec 1 boundary scan: `kit/` imports only `src/core/` and `src/i18n/`; `shell/` imports `kit/`, `src/core/` and `src/i18n/`; `src/core/` imports nothing from these layers. `kit/` holds no React-DOM/store/ai import.
The kit side of this rule (no import from `src/shell/`, `src/ai/` or `src/core/store/`) is enforced by `findKitBoundaryViolations` in `scripts/scans.ts`, run by `npm run validate`.

### How the desktop is wired

```mermaid
flowchart TD
  P["/os index.astro (static)"] -->|inlines :root rule at build| CSS[default genome CSS variables]
  P -->|client:only| D[Desktop island]
  D -->|opens| SB["createIndexedDbStore(backend)"]
  SB -->|DataStore face| GR[GenomeRenderer per App_Window]
  D --> WM[window-manager reducer]
  D --> TA[Theme_Applier -> :root]
  D --> TB[Top_Bar] & DK[Dock] & RB[Request_Bar] & NC[Notification_Center]
  GR -->|one per block| KP[Kit_Piece]
  KP -->|KitEvent| GR
  GR -->|KitEvent + ids + instant| SINK[Kit_Event_Sink]
  KP -->|WriteRequest| GR
  GR -->|put/remove| SB
  SB -->|subscribe notify| GR
```

The Desktop island is the single composition edge in the browser. It:

1. Applies `DEFAULT_VISUAL_GENOME` through the Theme_Applier (Requirement 24.4), then renders.
2. Opens the store with `createIndexedDbStore` over the idb-keyval backend; on rejection falls back to `createInMemoryStore` and posts a Notification (Requirements 1.4, 1.5). It keeps only the `store` (`DataStore`) face and passes that to every GenomeRenderer (Requirement 1.6). The `feed` face is unused in this spec.
3. Defines the `expenses` collection in the Active_Profile at startup (Requirement 25.8).
4. Holds the window-manager state, the notifications, the installed-app list and the current environment, and passes an injected `Clock` and `Random` down to the Top_Bar, the GenomeRenderer and the kit pieces (Requirement 1.7).
5. Receives every Request_Event through its `Request_Handler` (a no-op default here; Birth replaces it in a later spec) and every Kit_Event through its `Kit_Event_Sink` (a no-op default; fitness recording replaces it).

### The window manager as a pure reducer

`window-manager.ts` exports `DesktopState`, the `WindowAction` union and `windowReducer(state, action): DesktopState`, all pure. It needs no clock and no randomness: window ids are derived (an App_Window's id is its app id; a Placeholder_Window's id is its placeholder key), so opening is idempotent and deterministic. The React layer (`useWindowManager`) measures the Work_Area, translates pointer drags into `move`/`resize` actions and dispatches; it never computes geometry itself.

Two invariants are maintained by construction and are the subject of Properties 2 and 3:

- **Distinct z, single focus.** A monotonically increasing `nextZ` counter assigns a window's z-index on open and on focus; because each focus takes the next counter value and no two windows share it, z-indexes stay pairwise distinct. `focusedId` is one nullable field, so at most one window is focused. Closing the focused window picks the remaining window with the highest z (Requirement 2.6).
- **Window stays in the Work_Area.** Every `open`, `move`, `resize` and `viewportResize` ends with one `clamp` step that fits the window's size to the min/Work_Area bounds and its position to `[0, work.width − width] × [0, work.height − height]`. Because the Work_Area is a subregion of the Viewport and the whole window is kept inside it, the Title_Bar is always inside the Viewport (Property 3; the requirement is stated over the Viewport and the reducer gives the stronger Work_Area containment).

### Rendering a genome

The GenomeRenderer is given the parsed-or-raw genome, the `DataStore`, the `profileId`, the `Clock`, the `Random`, the `Kit_Event_Sink` and an optional `Survival_Reason`. On each genome it:

1. Runs `parseAppGenome`. On failure it shows the error line and renders no block (Requirement 20.13).
2. Resolves each block's component from `KIT_PIECES[block.type]`; `custom` renders the "still growing" line (Requirement 20.10).
3. For a block with `reads`, subscribes to `(profile, collection)`, reads once, and holds the piece in `loading` until the first read settles (Requirement 20.2); a store notification re-reads and re-passes records to every block reading that collection (Requirement 20.3). On close, every subscription the renderer made is unsubscribed (Requirement 20.4).
4. Applies a piece's Write_Request with `put`/`remove` on the block's `writes` collection and reports the outcome back to the piece (Requirement 20.5); a rejected read or write puts that block in `error` (Requirement 20.6); a Retry_Request repeats the failed operation (Requirement 20.7).
5. Watches for the End_Condition named by `end.when`: when a piece reports it, shows the End_Message and draws every block `ended` (Requirement 20.8); an `end.when` no piece reports never ends the app (Requirement 20.9).
6. Delivers every Kit_Event to the sink with the genome id, the block id and `clock.now()` (Requirement 20.11), and emits one `step` per scroll gesture of the body (Requirement 20.12).

`render-genome.ts` holds the pure part — parse, resolve each block to its piece or the custom/error placeholder, and build the element tree with the pieces in `loading` — with the store calls stubbed behind the props. Property 1 renders this for every generated valid genome and asserts it does not throw.

### Streaming without layout shift

When a new genome extends the block list currently rendered (same ids in the same order, more appended), the renderer keeps the existing block elements mounted and keyed by block id, appends the new ones, and animates only the new blocks in (Requirement 21). React keys by block id guarantee the earlier blocks are not remounted, so their vertical position does not move; the entrance animation touches opacity only (and, with motion on, a short fade), so nothing reflows.

### Theme at runtime

`applyTheme(root, genome, { animate })` writes `toCssVariables(genome)` onto `root` (Requirement 24.1). On a re-theme with `animate` and no reduced-motion preference, it reads the twelve current `--clay-color-*` values and tweens each to the new value over a fixed 400 ms with GSAP, while writing the type, shape and motion variables immediately at the start (Requirements 24.2, 24.3). Under reduced motion, or on the first apply, it sets every variable at once. Nothing in the kit or shell branches on the theme; the look changes only through these variables (Requirement 24.5). Note the two different durations: window and block motion use the genome's `motion.durationMs` (Requirement 23), the re-theme color tween is the fixed 400 ms of Requirement 24.2.

## Components and Interfaces

### Kit piece contract (`src/kit/types.ts`)

```ts
import type { Block } from "../core/genome";
import type { Clock } from "../core/time/clock";
import type { Random } from "../core/time/random";

/** Kit-local record shape, structurally compatible with the store's StoreRecord (Requirement 10.3: no import from src/core/store/). */
export type KitRecord = { readonly id: string } & Record<string, unknown>;

export type PieceState = "ready" | "empty" | "loading" | "error" | "ended";

export type KitEventType =
  | "taskStarted" | "step" | "taskFinished" | "abandoned" | "undo" | "search";
export interface KitEvent { type: KitEventType }

export type EndCondition = "allRead" | "timerDone";

/** A piece asks the renderer to change stored data; it never calls the store itself. */
export type WriteRequest =
  | { op: "put"; record: KitRecord }
  | { op: "remove"; id: string };
export type WriteOutcome = { ok: true } | { ok: false };

export interface KitPieceProps {
  block: Block;                      // the one block this piece renders (Requirement 10.2)
  records: readonly KitRecord[];     // records of block.reads, [] when none or no reads
  state: PieceState;                 // loading/error/ended owned by the renderer; see note
  endMessage?: string;               // block genome's end.message, for the ended state
  clock: Clock;                      // the only time source a piece reads (Requirement 1.7)
  random: Random;                    // the Form piece's record id (Requirement 18.2)
  t: (key: string, values?: Record<string, string | number>) => string;  // createTranslator from src/i18n/translate.ts
  emit: (event: KitEvent) => void;   // Kit_Event (Requirement 11)
  write: (req: WriteRequest) => Promise<WriteOutcome>;  // Write_Request + outcome (Requirement 20.5)
  reportEnd: (condition: EndCondition) => void;  // End_Condition to the renderer (Requirements 13.6, 17.6, 20.8)
  retry: () => void;                 // Retry_Request (Requirement 10.8)
}

export type KitPieceComponent = (props: KitPieceProps) => React.ReactElement;
```

`src/kit/index.ts` exports `KIT_PIECES: Record<KitType, KitPieceComponent>`, one entry per value of `KIT_TYPES`, so the renderer and the gallery both resolve a piece by its block type (Requirement 10.1). The GenomeRenderer passes the store's `StoreRecord`s to pieces as `KitRecord`s (same shape, no conversion).

**State ownership.** The renderer passes `loading`, `error` or `ended` when it owns that state (first read pending, a rejected operation, the app ended). Otherwise it passes `ready`, and the piece itself downgrades to `empty` from its own records and props (an empty collection, an empty template, a timer with no valid steps — Requirements 12.9, 13.8, 14.6, 15.5, 16.6, 17.7, 19.7). The Kit_Gallery drives all five states directly to render each one.

**Shared behavior** lives in `src/kit/shared/`: a `Skeleton` sized to each piece's minimum ready height (Requirement 10.6), an `ErrorState` with the ClayOS sentence and a retry button (10.7, 10.8), an `EmptyState` with one line and one action, a `FindField` with its debounced `search` event (11.8), an `Icon` that renders 1.8px inline stroke SVG (10.11, 26 no emoji), and hooks `useTask` (emits `taskStarted` on first interaction and `abandoned` on unmount before `taskFinished`, Requirements 11.2, 11.6) and `useKeystrokeBurst` (one `step`/`search` per 1000 ms burst, 11.4, 11.8). All text is rendered as plain text, never markup (10.10); App_Content is shown as stored, UI strings come from `t` (26.6).

Keystroke-burst and scroll-gesture debouncing use a scheduler (`setTimeout`), which does not read the wall clock; the Timer and Top_Bar read instants through the injected `Clock`.

### Per-piece notes

- **List** (`list/`): rows from `fields` (default first two record fields other than `id`/`at`), `groupBy` of `day` or a field, a remove control with 10 s Undo when `reads === writes`, a `FindField` past 8 records (Requirement 12). The row label uses `ink`, the right-aligned value uses `font-mono`.
- **Cards** (`cards/`): up to `limit` (7) cards; title links only for `http`/`https` `url` with `rel="noopener noreferrer"`, plain text otherwise; `markAsRead` per card; reports `allRead` when every rendered card is read (Requirement 13). Read state lives in component state for the window's lifetime.
- **Table** (`table/`): `columns` or the first record's fields; sort ascending then descending on a header press; numeric values right-aligned in mono; `FindField` past 8 (Requirement 14).
- **Chart** (`chart/`): inline SVG bars, one per local day over `days` (7) ending today, each the sum of `field` (default `amount`), current day in `accent` and the rest in `accent-soft`, non-finite values skipped, a text alternative, `empty` when all bars are zero (Requirement 15).
- **Calendar** (`calendar/`): week (default) or month grid starting Monday, today marked, records placed by local day showing `label` or `title`, a day press lists that day's records, `empty` line under the grid when none fall in the period (Requirement 16).
- **Timer** (`timer/`): shows label, `m:ss` remaining, hint, "Exercise 5 of 12", next label, total remaining and a progress bar; counts with the `Clock`; auto-advances when `autoAdvance` is true/missing; pause/resume/skip; reports `timerDone` at the end; `empty` when no step has a `label` and a positive whole `seconds` (Requirement 17). Remaining time stays within 1 s of the Clock by reading `clock.now()` on each tick.
- **Form** (`form/`): one input per `fields` entry with its placeholder and a submit button from `t`; on a valid submit emits a `put` with `id` from `Random`, `at` from `Clock`, one value per field name; `free-text` parsing into `label`/`amount` via `free-text.ts`; a `number` field with no number shows a field message and emits nothing; on write success emits `taskFinished`, clears, shows a 10 s Undo; `error` state when the block declares no `writes` (Requirement 18).
- **Text** (`text/`): renders `template` with each Template_Expression replaced via `template.ts` (`count`/`sum`, optional `today`/`week`), values formatted with `Intl.NumberFormat`, an em dash for a malformed or foreign-collection expression, `empty` when the template is missing/empty (Requirement 19).

### Window manager (`src/shell/desktop/window-manager.ts`)

```ts
export interface WorkArea { width: number; height: number }   // origin at the Work_Area top-left

export interface ManagedWindow {
  id: string;                         // app id, or "evolution-lab" | "fossil-record"
  kind: "app" | "placeholder";
  x: number; y: number; width: number; height: number;
  z: number;                          // pairwise distinct across open windows
  openOrder: number;                  // for "most recently opened" placement (Requirement 2.7)
}

export interface DesktopState {
  windows: ManagedWindow[];
  focusedId: string | null;           // at most one focused window
  work: WorkArea;
  nextZ: number;
  nextOpenOrder: number;
}

export type WindowAction =
  | { type: "open"; id: string; kind: ManagedWindow["kind"] }
  | { type: "focus"; id: string }
  | { type: "close"; id: string }
  | { type: "moveTo"; id: string; x: number; y: number }       // from a title-bar drag
  | { type: "resizeTo"; id: string; width: number; height: number }  // from a resize-handle drag
  | { type: "snap"; id: string; side: "left" | "right" }        // edge release (Requirement 4.1)
  | { type: "sideBySide"; a: string; b: string }                // Requirement 4.2, 4.3
  | { type: "viewportResize"; work: WorkArea };

export const MIN_WIDTH = 320;
export const MIN_HEIGHT = 200;
export const CASCADE = 32;
export const NARROW = 640;

export function initDesktop(work: WorkArea): DesktopState;
export function windowReducer(state: DesktopState, action: WindowAction): DesktopState;
```

- `open` of an existing id is a `focus` (Requirements 2.1, 2.2, 7.7). A new window is sized 560×480 clamped, placed `CASCADE` right and below the most recently opened window (or the Work_Area top-left when none is open), then clamped; below `NARROW` width it opens full-width (Requirements 2.7, 2.8, 2.9), and is focused.
- `focus` sets `focusedId` and assigns `z = nextZ++` (Requirement 2.4).
- `close` removes the window; if it was focused, `focusedId` becomes the highest-`z` remaining window or `null` (Requirements 2.5, 2.6).
- `moveTo`/`resizeTo` take the pointer's target position/size (the React layer adds the pointer displacement), enforce the min size (or the Work_Area when smaller) and clamp into the Work_Area (Requirements 3.1–3.4).
- `snap` and `sideBySide` place windows in halves at full Work_Area height, or top/bottom halves below `NARROW` (Requirement 4).
- `viewportResize` re-clamps every window (Requirement 3.5).

`useWindowManager` wraps `useReducer(windowReducer, …)`, observes the Work_Area with a `ResizeObserver`, and converts pointer drags on the Title_Bar and Resize_Handle into `moveTo`/`resizeTo` (and, on release near an edge, `snap`) without animating (Requirement 23.6).

### GenomeRenderer (`src/shell/renderer/`)

```ts
export interface GenomeRendererProps {
  input: unknown;                      // parsed with parseAppGenome (Requirement 20.13)
  store: DataStore;                    // app-facing face only
  profileId: string;                   // the Active_Profile
  clock: Clock;
  random: Random;
  sink: (event: KitEvent & { genomeId: string; blockId: string; at: Date }) => void;
  survivalReason?: string;             // shown in the window footer when present (Requirement 5.5)
}
```

The renderer owns a small per-block binding described in `block-binding.ts`: the current records, the `PieceState`, the subscription handle and the end flag. `render-genome.ts` exports `resolveBlocks(genome)` (the pure block-to-component resolution, used by the totality test) and the renderer composes it with the store effects.

### Theme applier and motion

```ts
// theme/theme-applier.ts
export function applyTheme(root: HTMLElement, genome: VisualGenome, options?: { animate?: boolean }): void;
// motion/motion.ts
export function animateWindowOpen(el: HTMLElement, durationMs: number): gsap.core.Tween;   // scale 0.96→1, opacity 0→1
export function animateWindowClose(el: HTMLElement, durationMs: number): Promise<void>;     // reverse, then unmount
export function animateBlockIn(el: HTMLElement, durationMs: number, delayMs: number): void; // opacity 0→1
```

All three run through a shared `gsap.matchMedia` with a `(prefers-reduced-motion: reduce)` condition; under reduced motion only opacity is animated and scale/translation are dropped (Requirements 23.1–23.4).

### Top bar, dock, request bar, notifications

- **Top_Bar** (`topbar/`): the Wordmark, the Environment_Chip (dot + Default_Environment name + start time) and the right-aligned date/time formatted with `Intl.DateTimeFormat` from the `Clock`, refreshed within 1 s of a minute change by a 1 s interval that reads `clock.now()` (Requirement 6). The Wi-Fi and battery glyphs in the mockup are omitted (no data to back them).
- **Dock** (`dock/`): an `AppTile` per Installed_App with its App_Monogram and an open-dot, then the dashed New_App_Tile (focuses the Request_Bar field), the ink Evolution_Lab_Tile and the Fossil_Record_Tile (each opens its Placeholder_Window), every tile with a ≥44px target and an accessible name from `t`; the row scrolls horizontally when wider than the Viewport (Requirement 7).
- **Request_Bar** (`request-bar/`): 64px, centered, a clay seed dot, a 500-char field with a placeholder from `t`, and three Suggestion_Chips from `t`; a submit with a non-space character emits a `typed` Request_Event and clears, a chip emits a `suggestion` Request_Event, both carry `clock.now()` (Requirement 9). The mic button is deferred to the voice spec.
- **Notification_Center** (`notifications/`): a plain list in component state at the top-right, newest first, at most three shown, each with title, reason, optional Undo and "Why this?", a dismiss control and a polite live region (Requirement 8). `notifications.ts` is a small pure helper for the add/dismiss/cap-at-three list so it can be unit-tested without the DOM.

### Pages

- `pages/os/index.astro`: keeps the Spec 1 head and the build-time inline `:root` rule from `cssVariablesToRootRule(toCssVariables(DEFAULT_VISUAL_GENOME))`, imports the three Fontsource CSS packages and `global.css`, and renders `<div id="clayos-desktop"><Desktop client:only="react" /></div>` in the body (Requirements 1.1–1.3). No cursor anywhere (Requirement 26.2).
- `pages/os/kit.astro`: the Kit_Gallery. It imports the visual genome files under `genomes/visual/` with Vite's `import.meta.glob` (eager), so a new file adds a section with no code change (Requirement 22.2); each section is a wrapper whose inline `style` holds that genome's `toCssVariables` output, scoping the theme to the section (Requirement 22.3). Inside each section it renders every `KIT_PIECES` entry in each of the five `PieceState`s with `fixtures.ts` blocks and records, a `fixedClock` and a `createRandom(seed)`, and a no-op sink, so every render is identical (Requirements 22.4, 22.5).

## Data Models

### Desktop state

`DesktopState`, `ManagedWindow`, `WorkArea` and `WindowAction` are given above. They are plain serializable data (numbers, strings, a nullable string), which is what lets Properties 2 and 3 generate and replay action sequences directly.

### Installed apps and demo genomes

The Installed_Apps are the three Demo_Genomes, in order 7-Minute Workout, Spending, Dev News (Requirements 25.1, 25.7). Each file in `src/demo/genomes/` passes `parseAppGenome` and `npm run validate` (which routes `src/demo/genomes/**` to the app genome schema), and each is a first generation (`gen: 1`, empty `parents`, id `<species>-v1`) (Requirements 25.2, 25.3). No records are seeded.

| File | Blocks | End |
|---|---|---|
| `7-minute-workout-v1.json` | one `timer` block, 12 exercises at 30 s each with 10 s rests between | `{ when: "timerDone", message: … }` |
| `spending-v1.json` | `form` (one `free-text` field, placeholder "Coffee 180") writing `expenses`; `text` with the week's total; `chart`; `list`, each reading `expenses` | none |
| `dev-news-v1.json` | `text` and `cards` (`markAsRead: true`) reading `news`; this matches the Power's `example-dev-news.json` shape | `{ when: "allRead", message: "You're up to date." }` |

The `expenses` collection is defined in the Active_Profile at startup with fields `entry`, `label`, `amount`, `at` (Requirement 25.8). `news` is the Spec 1 system source, declared by the store bootstrap in every Profile and stays empty until the news spec feeds it.

### Store records in the shell

A `StoreRecord` is `{ id: string } & Record<string, unknown>` (Spec 1). The kit pieces treat `id` and `at` specially (`at` as the Record_Instant when it is a valid ISO 8601 string), read field values defensively, and skip non-finite numbers. The Form piece builds a record with `id` from `Random`, `at` from `Clock`, one value per field name, plus `label`/`amount` for a `free-text` field.

### Visual genome and derived colors

The shell consumes a `VisualGenome` only through `toCssVariables`. `global.css` adds derived variables over the `--clay-*` tokens, so they re-theme with the genome and hold no literal color:

```css
@theme inline {
  /* …existing color/font/radius mappings… */
  --radius-control: calc(var(--clay-shape-radius) * 0.66);   /* 10–14px band from the window radius */
}
:root {
  /* Decorative, so not subject to the AA text rule. Tuned in the kit gallery. */
  --clay-dot-clay:  color-mix(in oklab, var(--clay-color-accent) 55%, var(--clay-color-surface));
  --clay-dot-honey: color-mix(in oklab, var(--clay-color-accent-soft) 72%, var(--clay-color-accent));
  --clay-dot-sage:  color-mix(in oklab, var(--clay-color-life) 52%, var(--clay-color-surface));
  --clay-shadow-window: 0 24px 48px -24px color-mix(in srgb, var(--clay-color-ink) 28%, transparent);
  --clay-surface-translucent: color-mix(in srgb, var(--clay-color-surface) 82%, transparent);
}
```

Only the color part of the window shadow is derived; the offsets (`0 24px 48px -24px`) are lengths, not colors, so they stay as literals, matching `design-language.md`.

### Text color pairs (Requirement 26.3)

Measured with `contrastRatio` over the three shipped genomes; each entry is the minimum ratio across Arcilla viva, Dusk and Library. The kit and shell draw text only on these pairs, all ≥ 4.5:1:

| Text / background | Min ratio | Used for |
|---|---|---|
| `ink` / `ground`, `ink` / `surface`, `ink` / `field` | ≥ 9.85 | body and titles |
| `muted` / `surface`, `muted` / `ground`, `muted` / `field` | ≥ 5.04 | labels, metadata, placeholders |
| `onAccent` / `accent` | ≥ 5.03 | text on primary buttons and the accent bar |
| `accent` / `surface`, `accent` / `field` | ≥ 4.75 | links, "Why this?", the week total |
| `life` / `surface`, `life` / `lifeSoft` | ≥ 5.10 | the sage "survived" accents |

Two pairs are **forbidden for text**: `accent` / `ground` (4.39 in Arcilla viva) and any text in `fossil` (`fossil` / `surface` is 2.52). Accent text sits on `surface`/`field`, never on `ground`; `fossil` is a border and fill color for fossil cards, and fossil labels use `muted` or `ink`. The Kit_Gallery renders every piece under all three genomes so a new text pair is caught before it ships, and `npm run validate` keeps checking the four required pairs per genome.

### i18n catalog growth

`en.json` gains the keys this spec introduces (App_Content is never a key). Representative keys, with the existing flat dotted convention the `en.test.ts` shape rules require:

```
topbar.wordmark, environment.default.name,
generation.gen, generation.born, generation.evolved, generation.ago,
window.close, placeholder.evolution-lab.title, placeholder.fossil-record.title, placeholder.body,
dock.new-app, dock.evolution-lab, dock.fossil-record,
notification.undo, notification.why, notification.dismiss, notification.memory-only.title, notification.memory-only.reason,
request-bar.placeholder, request-bar.suggestion-1, request-bar.suggestion-2, request-bar.suggestion-3,
kit.error.generic, kit.retry, kit.empty.generic, form.submit, form.number-invalid, form.saved, form.undo,
genome.still-forming, block.custom.growing
```

Every segment starts with a letter (`KEY_PATTERN` in `src/i18n/en.test.ts`), hence `suggestion-1`, not `suggestion.1`. Kit and shell read strings only through `t` from `src/i18n/translate.ts`, which fills `{name}` placeholders (for example "Exercise {current} of {total}" and the Generation_Label) and returns the key itself for a missing key. End_Messages are genome `App_Content`, not catalog keys. Spanish stays absent (Spec 8), so `en.test.ts`'s "es.json does not exist" check still holds.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

This spec is mostly UI rendering, interaction and wiring, which the requirements cover with example tests per piece and per shell surface. Only four acceptance criteria are property-shaped, and the requirements fix the set at exactly these four. Two are universal invariants over the pure window-manager reducer (plain data, so testable with no DOM); two are totality guarantees over rendering. After the prework the four are already disjoint — two about window geometry/focus, two about "renders without throwing" over different domains — so no consolidation is needed.

### Property 1: Window z-order and focus invariant

*For any* Work_Area and *any* sequence of open, focus, resize and close actions folded over `windowReducer` from `initDesktop`, after every action the open windows have pairwise-distinct z-indexes and at most one window is focused (and a non-null `focusedId` always names an open window).

**Validates: Requirements 2.10**

### Property 2: Windows stay inside the Work_Area

*For any* Work_Area (including a Work_Area smaller than the minimum window size) and *any* sequence of move, resize, snap, side-by-side and viewport-resize actions folded over `windowReducer`, after every action every open window lies fully within the Work_Area, so its Title_Bar stays inside the Viewport.

**Validates: Requirements 3.6**

### Property 3: Every valid genome renders without throwing

*For any* value accepted by `parseAppGenome`, rendering it through the GenomeRenderer (with a stub `DataStore`, a fixed `Clock`, a seeded `Random` and a no-op sink) produces markup and does not throw.

**Validates: Requirements 20.14**

### Property 4: The gallery renders every piece, state and genome without throwing

*For any* kit piece in `KIT_PIECES`, *any* `PieceState`, and *any* visual genome file under `genomes/visual/`, rendering that piece in that state under that genome's CSS variables with gallery fixtures (a fixed `Clock`, a seeded `Random` and a no-op sink) does not throw.

**Validates: Requirements 22.6**

## Error Handling

ClayOS treats bad input and failed I/O as normal, never as a crash, and always in its own voice (`voice.md`): a short reason and, where it applies, an Undo.

- **Invalid genome.** `parseAppGenome` fails closed: the GenomeRenderer shows `genome.still-forming` ("This app is still forming.") and renders no block (Requirement 20.13). The app window still opens, so the dock tile and close control keep working. Property 3 covers only valid genomes; this invalid path is an example test.
- **Store open failure.** If `createIndexedDbStore` rejects (private-mode or blocked IndexedDB), the Desktop falls back to `createInMemoryStore` and posts a Notification that changes last only until the tab closes (Requirement 1.5). The desktop stays fully usable; only persistence is lost.
- **Read/write rejection.** A rejected read or write puts that one block in the `error` state with a ClayOS sentence and a retry (Requirements 20.6, 10.7); the retry repeats exactly the failed operation (20.7). One block's failure never blanks the window; the other blocks keep their state. The store rejects with a typed `StoreError` (Spec 1), which the renderer maps to the piece's `error` state without showing the raw message.
- **Form validation.** A `number` field with no number shows a per-field message from `t` and emits no Write_Request (Requirement 18.5); an all-empty submit emits nothing (18.6); a block with no `writes` renders the Form in `error` (18.9). None of these throw.
- **Malformed template or foreign collection.** The Text piece shows an em dash in place of a bad Template_Expression rather than failing the whole line (Requirement 19.6).
- **Custom block.** A `custom` block shows the `block.custom.growing` line in place of the block; the sandbox host arrives in a later spec (Requirement 20.10).
- **Defensive record reading.** Pieces never assume a field exists or has a given type: missing fields render empty, non-finite numbers are skipped (Requirements 15.3, 19.2), and a `url` that is not `http`/`https` is shown as plain text, never linked (Requirements 13.2, 13.3). This is what keeps Property 3 true for arbitrary records.
- **Window manager.** `windowReducer` is total: an action naming an unknown id, or with out-of-bounds or negative coordinates, is clamped or ignored, never thrown. This is what keeps Properties 1 and 2 true for arbitrary action sequences.

### Updated boot-page tests (Spec 1 continuity)

Mounting the island changes what two Spec 1 test files assert; the design updates them rather than leaving them red:

- `src/pages/os/_index.test.ts` (container render): keeps the head, the single inline `:root` rule with the 20 `--clay-*` declarations, and the "no cursor" checks (Spec 1 Requirements 10.2, 10.4, 10.5, 13.1 still hold). It replaces the "empty body / no island / no script" assertions with: the body contains exactly one desktop mount that is a `client:only="react"` island, and no other UI is server-rendered. The test loads the React container renderer (`loadRenderers([getContainerRenderer])` from `@astrojs/react/container-renderer`) so the island is recognized.
- `src/pages/os/_index.build.test.ts` (production build): keeps the route (`os/index.html`), the inlined 20 declarations, the stylesheet-from-`/_astro/` and the "no custom cursor" checks. It replaces "ships no script, no island" with: the page mounts exactly one island and ships its hydration script and the island runtime, and still sets no cursor in the HTML or any built CSS.

Both keep the intent of Spec 1 Requirement 10.3 ("no interface beyond what the page needs"): with `client:only`, no product interface is server-rendered; the desktop is created in the browser.

## Testing Strategy

Tests live next to the code as `*.test.ts` (unit, example, integration) and `*.prop.test.ts` (property), per `structure.md`. The spec adds exactly the four property tests above plus example tests; it adds no other property and does not duplicate the example coverage with properties.

### Property-based tests (fast-check, ≥ 100 runs each)

Each of the four Correctness Properties is one fast-check property configured for at least 100 runs, tagged with a comment of the form `// Feature: clayos-desktop, Property {n}: {property text}`.

- **Property 1** — `src/shell/desktop/window-manager.prop.test.ts`. Arbitraries: `arbWorkArea` (positive, plus some below `NARROW` and below the min size) and `arbWindowActions` (a sequence over a fixed id pool from `open`/`focus`/`close`/`moveTo`/`resizeTo`). Fold `windowReducer` from `initDesktop`; after each step assert z-indexes over open windows are pairwise distinct and `focusedId` is `null` or names an open window.
- **Property 2** — same file or `window-geometry.prop.test.ts`. Arbitraries: `arbWorkArea` and `arbGeometryActions` (`moveTo`/`resizeTo`/`snap`/`sideBySide`/`viewportResize` with possibly out-of-bounds or negative targets). Fold the reducer with some windows open; after each step assert every open window is contained in the current Work_Area.
- **Property 3** — `src/shell/renderer/render-genome.prop.test.ts`. Reuses the Spec 1 `arbAppGenome`. For each genome, render through `resolveBlocks`/the renderer to static markup (`react-dom/server`) with a stub `DataStore` (`read` resolves `[]`, `put`/`remove` resolve `{ ok: true }`, `subscribe` returns a no-op unsubscribe), `fixedClock`, `createRandom(seed)` and a no-op sink; assert no throw and non-empty markup.
- **Property 4** — `src/kit/gallery.prop.test.ts`. Over the product of `KIT_TYPES`, the five `PieceState`s and the genomes parsed from `genomes/visual/` (via `import.meta.glob`), render each piece with `fixtures.ts` data under the genome's CSS variables, a `fixedClock`, a seeded `Random` and a no-op sink; assert no throw. The product is finite, so the test enumerates it, written as one property.

A stub `DataStore` and the `fixtures.ts` blocks/records are the only shared test helpers added; the Spec 1 arbitraries (`arbAppGenome`) and the visual genome files are reused as-is.

### Example and integration tests

Per the requirements, every non-property criterion gets a few example or interaction tests:

- **Window manager (examples):** cascade placement and 560×480 default (2.7, 2.8), narrow full-width (2.9), focus-on-open and focus-on-close-picks-highest-z (2.1–2.6), min size and clamp (3.1–3.4), viewport re-clamp (3.5), snap to an edge and side-by-side in both orientations (4).
- **Pure helpers (examples):** `app-identity` (`7-minute-workout` → "7-Minute Workout" / "Wo", `dev-news` → "Dev News" / "Dn", `spending` → "Spending" / "Sp"), `generation-label` wording for gen 1 vs later and the relative-time phrasing, `template.ts` (`count`/`sum`, `today`/`week`, malformed → em dash), `free-text.ts` ("Coffee 180" → label/amount; trailing-number vs none), `clock-format` (24-hour no leading zero, short date), `notifications` (cap at three, newest first, undo removes).
- **Kit pieces (examples/interaction, in jsdom via Vitest):** per piece, the five states render; and the piece-specific behaviors of Requirements 12–19 (grouping and remove+undo for list; links, mark-as-read and `allRead` for cards; sort toggle for table; current-day bar and text alternative for chart; week/month and day select for calendar; start/pause/skip/auto-advance and `timerDone` for timer; valid/invalid/empty submit, free-text storage, success+undo for form; template values and em dash for text). Event emission (`taskStarted`, one `step` per control, one `step`/`search` per keystroke burst, `abandoned` on unmount, `undo`) is asserted through the `emit` prop.
- **GenomeRenderer (examples/interaction):** binds `reads` and shows `loading` then records (20.2), re-reads on a store notification (20.3), unsubscribes on close (20.4), applies and reports a write (20.5), `error` + retry on rejection (20.6, 20.7), end condition shows the message and `ended` blocks (20.8, 20.9), custom placeholder (20.10), event delivery with ids and instant (20.11), scroll step (20.12), invalid genome line (20.13), and streaming keeps earlier blocks mounted (21).
- **Shell surfaces (examples/interaction):** top bar date/time from a `fixedClock` and minute refresh (6), dock tiles, open-dots, new-app focuses the field, placeholder windows (7), request bar emit/clear/empty/char-limit/suggestions (9), notifications undo/why/dismiss/cap (8), theme applier writes variables and (with motion) tweens colors over 400 ms while setting type/shape/motion at once, reduced-motion sets immediately (24), motion wrappers honor `prefers-reduced-motion` (23).
- **Demo genomes (integration):** each of the three files passes `parseAppGenome` and is routed to the app schema by `npm run validate`; each is `gen: 1` with empty `parents` and an `id` of `<species>-v1`; the shapes of Requirements 25.4–25.6 (block types, the timer's 12 exercises, the form field, the cards `markAsRead`, the end conditions).
- **Boot page (integration):** the two updated files above (container render and production build).

### Why only four properties

The window-manager invariants (focus/z-order and containment) and the two totality guarantees (any valid genome renders, every gallery cell renders) are the parts whose behavior varies meaningfully across a large input space and where 100+ generated cases find edge orderings and genome shapes that examples miss. Everything else is fixed-shape UI, interaction, configuration or store-effect behavior, best pinned by a few representative examples and the live Kit_Gallery harness; adding properties there would duplicate those example tests without probing a larger space, so none are added, as the requirements direct.

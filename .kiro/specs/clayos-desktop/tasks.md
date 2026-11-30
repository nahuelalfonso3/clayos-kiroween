# Implementation Plan: ClayOS desktop

## Overview

This plan turns the blank `/os` boot page into the ClayOS desktop, in the order that gets the demo path working early. It starts with tooling and the kit import boundary scan, so every kit file is checked from its first line. Then comes the pure window-manager reducer and the shell surfaces, which put a working desktop at `/os`. The eight kit pieces come next, then the GenomeRenderer that binds a genome to the store, then the three demo genomes in the dock. The kit gallery and the GSAP motion and runtime theme close the plan.

All code is TypeScript with `strict: true`. New code lives in `src/shell/`, `src/kit/`, `src/pages/`, `src/demo/`, `src/styles/`, `src/i18n/` and `scripts/`; `src/core/` gains nothing. The four property tests use fast-check with at least 100 runs each, live in `*.prop.test.ts` files next to the code, and carry the tag `// Feature: clayos-desktop, Property {n}: {property text}`. Component tests run in jsdom, opted in per file with `// @vitest-environment jsdom`.

Three small additions to the design's interfaces are made here because the requirements need them:

- `src/kit/types.ts` declares its own `KitRecord` (`{ readonly id: string } & Record<string, unknown>`), structurally compatible with `StoreRecord`, instead of importing `StoreRecord` from `src/core/store/`. Requirement 10.3 forbids that import and the scan from task 2 flags type imports too.
- `KitPieceProps` gains `random: Random` (the Form piece's record id comes from the Random, Requirement 18.2) and `reportEnd(condition: "allRead" | "timerDone")` (pieces report End_Conditions, Requirements 13.6, 17.6, 20.8). The Kit_Event types stay the six of Requirement 11.1.
- i18n keys follow the existing `KEY_PATTERN` in `src/i18n/en.test.ts`, where every segment starts with a letter. The design's `request-bar.suggestion.1` therefore becomes `request-bar.suggestion-1`.

## Tasks

- [x] 1. Add the fonts and the component-test tooling
  - Add `@fontsource/geist`, `@fontsource/geist-mono` and `@fontsource/instrument-serif` (OFL) to `dependencies`, latest stable. Check that each package's `@font-face` family name equals the genome value (`"Geist"`, `"Geist Mono"`, `"Instrument Serif"`)
  - Add `jsdom` and `@testing-library/react` to `devDependencies`
  - `vitest.config.ts`: add `src/**/*.test.tsx` to `include` and keep `passWithNoTests`. The default environment stays `node`, so the existing tests are unchanged; DOM tests opt in with `// @vitest-environment jsdom`
  - `npm test` stays green with no new test files
  - _Requirements: 24.6_

- [x] 2. Extend the boundary scan to the kit
  - [x] 2.1 Add `findKitBoundaryViolations` to `scripts/scans.ts` and wire it into `npm run validate`
    - Factor the module-reference walk out of `scanBoundary` into a shared helper that lists every `{ node, verb, specifier }` in a file: static imports (including `import type` and `import { type X }`), `export * from`, `export { x } from`, `import x = require()`, `import("...")` calls, `import("...")` type nodes and `require("...")` calls. `findCoreBoundaryViolations` keeps exactly its current behavior and findings
    - New sibling `findKitBoundaryViolations(files: readonly SourceFile[]): Finding[]`, following the same conventions: pure; applies only to `src/kit/**` files whose extension matches `CORE_EXTENSION` (test files included); paths normalized with `normalizePath`; results passed through `sortAndDedupe`
    - It resolves each specifier with `resolveRepoPath`, so relative, rooted (`src/…`, `/src/…`) and `@/`/`~/` forms all count. It flags targets equal to or under `src/shell`, `src/ai` and `src/core/store`, on segment boundaries, so `src/core/storefront` and `src/shellac` are not flagged. React, `src/core/genome`, `src/core/time`, `src/core/visual`, `src/i18n` and packages stay allowed
    - Reason text names the specifier and the layer, for example `imports "../../shell/x": it resolves into src/shell/, which kit pieces must not depend on (they emit events and write requests instead)`
    - `scripts/validate.ts`: add `kitBoundary: readonly Finding[]` to `ValidationReport`, run the new scan over the same `readSourceFiles` output in `runValidation`, and include it in `ok` and `countProblems`. Add a `Kit import boundary` section to `formatReport` right after `Core import boundary`, and update the module doc comment from five checks to six
    - _Requirements: 10.3_

  - [x] 2.2 Write unit tests for the kit boundary scan
    - `scripts/scans.test.ts`: a new `describe("findKitBoundaryViolations (Requirement 10.3)")` block, written in the style of the core boundary block, with these examples:
      - Flagged forms, each with file, line and the specifier in the reason: a relative import into `src/shell/` (`../../shell/desktop/x` from `src/kit/list/a.tsx`), an `import type` from `../../core/store`, a re-export from `../../ai/client`, a `require` and a dynamic import into `src/shell/`, a rooted `src/core/store/types` and an `@/shell/x` alias
      - Allowed forms: `react`, `../../core/genome`, `../../core/time/clock`, `../../core/visual`, `../../i18n/en.json`, `../shared/Skeleton`, `../../core/storefront/x`
      - File selection: `src/shell/a.ts`, `src/core/a.ts` and `.json` or `.css` files under `src/kit/` are skipped; test files under `src/kit/` are scanned
    - `scripts/validate.test.ts`: add `kitBoundary` to the `CheckName` list used by `failingChecks`. Add one temp-dir fixture: a `src/kit/list/leaky.tsx` that imports from `../../shell/x` makes `runValidation` report one `kitBoundary` finding with `ok` false, and the output contains `FAIL Kit import boundary (1)`
    - _Requirements: 10.3_

- [x] 3. Add the UI strings and the derived color variables
  - [x] 3.1 Extend `src/i18n/en.json` and add a translator
    - Add every UI string this spec needs, in the flat dotted convention, each key matching `KEY_PATTERN`: the design's key list (with `request-bar.suggestion-1` to `-3` for three requests the kit builds well, such as a tracker, a timer and a digest), plus the control labels and per-piece lines the kit needs: find, remove, undo, mark as read, start, pause, resume, skip, next, "Exercise {current} of {total}", total remaining, one empty-state line per piece, the chart text alternative line, and the kit gallery page title
    - Wording follows `.kiro/steering/voice.md`; App_Content (templates, exercise names, End_Messages) is never a key
    - `src/i18n/translate.ts`: `createTranslator(catalog)` returns `t(key, values?)`, which replaces `{name}` placeholders and returns the key itself for a missing key instead of throwing. Kit and shell read UI strings only through it
    - Do not create `es.json`; `src/i18n/en.test.ts` must stay green unchanged
    - _Requirements: 1.5, 5.2, 5.3, 5.4, 6.1, 6.3, 7.8, 7.9, 8.3, 8.5, 9.1, 9.5, 10.7, 18.1, 18.5, 20.10, 20.13, 26.6_

  - [x] 3.2 Add the derived color variables to `src/styles/global.css`
    - Add `--radius-control` to `@theme inline`, and add the `:root` derived variables from the design (`--clay-dot-clay`, `--clay-dot-honey`, `--clay-dot-sage`, `--clay-shadow-window`, `--clay-surface-translucent`), built with `color-mix()` over `--clay-color-*` tokens with no hex value
    - Components reach the derived variables with arbitrary-value utilities (`bg-(--clay-dot-clay)`, `shadow-(--clay-shadow-window)`). If `global.css` itself must reference a derived variable through `var()`, extend the var() rule in `src/pages/os/_index.test.ts` to also accept variables that `global.css` declares, and keep the "no hex" and "no cursor" checks as they are
    - _Requirements: 5.7, 7.1, 26.1, 26.3_

- [x] 4. Build the window manager as a pure reducer
  - [x] 4.1 Implement `src/shell/desktop/window-manager.ts`
    - Export `WorkArea`, `ManagedWindow`, `DesktopState`, `WindowAction`, `MIN_WIDTH` (320), `MIN_HEIGHT` (200), `CASCADE` (32), `NARROW` (640), `initDesktop(work)` and `windowReducer(state, action)` as typed in the design. No DOM, no clock, no randomness
    - `open` of an id that is already open acts as `focus`. A new window is 560×480, placed `CASCADE` right of and below the most recently opened open window, or below the Work_Area's top-left corner when none is open, then clamped; below `NARROW` it opens at full Work_Area width. It becomes focused
    - `focus` assigns `z = nextZ++`. `close` removes the window and, when it was focused, focuses the highest-z remaining window or sets `null`
    - `moveTo`/`resizeTo` enforce the minimum size (or the Work_Area size when the Work_Area is smaller) and clamp the window fully inside the Work_Area. `snap` and `sideBySide` place windows in the left and right halves at full height, or in the top and bottom halves below `NARROW`. `viewportResize` re-clamps every window
    - Total: an unknown id is ignored, and negative or out-of-bounds values are clamped, never thrown
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2, 4.3, 7.7_

  - [x] 4.2 Write property test for the z-order and focus invariant
    - **Property 1: Window z-order and focus invariant**
    - `src/shell/desktop/window-manager.prop.test.ts`: `arbWorkArea` (including widths below `NARROW` and sizes below the minimum) and `arbWindowActions` over a fixed id pool (`open`, `focus`, `close`, `moveTo`, `resizeTo`). Fold `windowReducer` from `initDesktop`; after every action, the z-indexes of open windows are pairwise distinct and `focusedId` is `null` or names an open window
    - **Validates: Requirements 2.10**

  - [x] 4.3 Write property test for Work_Area containment
    - **Property 2: Windows stay inside the Work_Area**
    - `src/shell/desktop/window-geometry.prop.test.ts`: `arbWorkArea` and `arbGeometryActions` (`moveTo`, `resizeTo`, `snap`, `sideBySide`, `viewportResize`, with negative and out-of-bounds targets), folded over a state with some windows open; after every action, every open window lies fully inside the current Work_Area
    - **Validates: Requirements 3.6**

  - [x] 4.4 Write example tests for the window manager
    - `src/shell/desktop/window-manager.test.ts`: the 560×480 first placement and the 32px cascade (2.7, 2.8); full width below 640px (2.9); focus on open, re-focus of an open app, focus picking the highest z after closing the focused window (2.1 to 2.6); minimum size and clamping (3.1 to 3.4); viewport re-clamp (3.5); edge snap and side by side in both orientations (4.1 to 4.3)
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2, 4.3_

- [x] 5. Implement the pure shell helpers
  - [x] 5.1 Implement App_Title, App_Monogram and the Generation_Label
    - `src/shell/desktop/app-identity.ts`: `appTitle(species)` and `appMonogram(title)` exactly as the glossary defines them (`7-minute-workout` → "7-Minute Workout" / "Wo", `dev-news` → "Dev News" / "Dn", `spending` → "Spending" / "Sp")
    - `src/shell/desktop/generation-label.ts`: `generationLabel({ gen, born, now, t })` returns "Gen 1 · born 2 days ago" for the first generation and "Gen 4 · evolved 2 days ago" for later ones. The relative time comes from `Intl.RelativeTimeFormat` and the words from the catalog. It takes instants and never reads a clock
    - _Requirements: 5.1, 5.2, 7.2_

  - [x] 5.2 Implement the top-bar formatting and the notification list
    - `src/shell/topbar/clock-format.ts`: the short date ("Thu 26 Nov") and the 24-hour time without a leading zero ("7:42", "21:05") with `Intl.DateTimeFormat` in the device's time zone, plus `minuteKey(date)` to detect a minute change
    - `src/shell/notifications/notifications.ts`: a pure list helper with `add`, `dismiss` and `visible`. `add` puts the newest first; `visible` returns at most three; `dismiss` removes by id; the undo path runs the action and removes the notification
    - _Requirements: 6.4, 6.5, 8.1, 8.4, 8.7, 8.8_

  - [x] 5.3 Write example tests for the pure shell helpers
    - `app-identity.test.ts`, `generation-label.test.ts` (gen 1 against a later gen, relative phrasing), `clock-format.test.ts` (24-hour time with no leading zero, short date, minute change) and `notifications.test.ts` (newest first, cap at three, dismiss, undo removes), each next to its module
    - _Requirements: 5.2, 6.4, 6.5, 7.2, 8.1, 8.4, 8.7, 8.8_

- [x] 6. Checkpoint - pure desktop logic
  - `npm test` and `npm run validate` both exit 0.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Build the desktop shell at `/os`
  - [x] 7.1 Implement the window chrome and the React binding
    - `src/shell/desktop/useWindowManager.ts`: wraps `useReducer(windowReducer, …)`, measures the Work_Area with a `ResizeObserver` (dispatching `viewportResize`), and turns pointer drags (mouse, pen, touch) on the Title_Bar and Resize_Handle into `moveTo`/`resizeTo`, plus `snap` on a release within 16px of an edge at Work_Area widths of 640px and up. Geometry is never computed here, and nothing is animated while dragging
    - `WindowFrame.tsx`, `TitleBar.tsx`, `ResizeHandle.tsx` and `WorkArea.tsx`: a 48px Title_Bar with three dots (`--clay-dot-*`), the App_Title and an optional Generation_Label; a close control with an accessible name and a 44px target; a pointer-down anywhere in the frame focuses it; a body that scrolls vertically under a fixed Title_Bar; an optional footer line for a Survival_Reason; surface, border, shadow and radius from CSS variables
    - _Requirements: 2.3, 2.5, 3.1, 3.2, 3.5, 4.1, 5.1, 5.3, 5.4, 5.5, 5.6, 5.7, 23.6, 26.1, 26.4, 26.7_

  - [x] 7.2 Implement the Top_Bar
    - `src/shell/topbar/TopBar.tsx` and `EnvironmentChip.tsx`: the Wordmark from the catalog, then the chip with a colored dot, the Default_Environment name and its start time; the date and time at the right from `clock-format.ts`, refreshed by a 1-second interval that reads `clock.now()`. No Wi-Fi or battery glyph
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 26.6_

  - [x] 7.3 Implement the Dock
    - `src/shell/dock/Dock.tsx` and `AppTile.tsx`: centered at the bottom on `--clay-surface-translucent`, above every window. It shows one App_Tile per Installed_App with its serif App_Monogram, then an accent dot while the app has an open window; the dashed New_App_Tile with a drawn plus; the ink Evolution_Lab_Tile and the Fossil_Record_Tile with drawn icons. Every tile has an accessible name from the catalog and a 44px target, and the row scrolls horizontally when it is wider than the Viewport
    - Callbacks: `onOpenApp(appId)`, `onNewApp()` and `onOpenPlaceholder("evolution-lab" | "fossil-record")`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.6, 7.9, 7.10, 26.4, 26.7_

  - [x] 7.4 Implement the Notification_Center
    - `src/shell/notifications/NotificationCenter.tsx` over `notifications.ts`: cards at the top right of the Work_Area above every window, newest first, at most three, each with a title, a one-sentence reason, an optional Undo, an optional "Why this?" that reveals the explanation inline, a dismiss control, and a polite live region announcing title and reason
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9_

  - [x] 7.5 Implement the Request_Bar
    - `src/shell/request-bar/RequestBar.tsx`: 64px tall, centered above the Dock, a field-colored input with a clay seed dot, the catalog placeholder and `maxLength` 500. A submit with a non-space character emits a `typed` Request_Event with the trimmed text and `clock.now()`, then clears the field; an empty or all-space submit does nothing. The three Suggestion_Chips each emit a `suggestion` Request_Event. Below 640px it spans the Viewport minus 16px per side and the chips wrap. It exposes a focus handle for the New_App_Tile. No mic button
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.8_

  - [x] 7.6 Implement the Desktop island and mount it at `/os`, updating the boot-page tests in the same step
    - `src/shell/desktop/Desktop.tsx`: props `clock` (default `systemClock`), `random` (default `createRandom(seed)` with the seed drawn at the shell edge), `onRequest` (Request_Handler, a no-op by default), `sink` (Kit_Event_Sink, a no-op by default) and `installedApps` (empty until task 14)
    - On start it opens `createIndexedDbStore` over `createIdbKeyvalBackend`. On rejection it uses `createInMemoryStore` and posts the memory-only Notification. It keeps only the `store` face, uses `DEMO_PROFILE_ID`, and builds the Default_Environment with its start instant from `clock.now()`
    - Wiring: the Dock opens an App_Window per app (window id = the app id, the genome's `species`) or focuses it, opens or focuses the two Placeholder_Windows (title and one line from the catalog, no Generation_Label), and the New_App_Tile focuses the Request_Bar. Each Request_Event goes to `onRequest`. App_Window bodies are an empty slot that task 13.5 fills. At startup the Desktop shows the Top_Bar, an empty Work_Area, the Request_Bar and the Dock
    - `src/pages/os/index.astro`: keep the head and the build-time `:root` rule, import the three Fontsource CSS packages, and render `<Desktop client:only="react" />` in the body. No cursor declaration anywhere
    - Update `src/pages/os/_index.test.ts` (load `getContainerRenderer` from `@astrojs/react/container-renderer`; replace the empty-body and no-island checks with "exactly one `client:only` React island, no other server-rendered UI") and `src/pages/os/_index.build.test.ts` (replace "ships no script" with "mounts exactly one island and ships its hydration script"). Keep every other check: the 20 declarations, the catalog head, the `/_astro/` stylesheet and no custom cursor. These updates ship with the page change so `npm test` stays green after this task
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2.1, 2.2, 5.3, 6.3, 7.5, 7.7, 7.8, 9.7, 24.6, 26.2, 26.8_

  - [x] 7.7 Write example tests for the shell surfaces
    - jsdom component tests next to each surface. `TopBar.test.tsx`: date and time from a `fixedClock`, refresh after a minute change with fake timers. `Dock.test.tsx`: tile order and monograms, the open dot, the New_App_Tile callback, the placeholder callbacks, accessible names. `RequestBar.test.tsx`: typed emit with a trimmed text and a cleared field, empty and space-only submits emit nothing, the 500-character limit, the suggestion emit, each carrying the Clock instant. `NotificationCenter.test.tsx`: Undo runs and removes, "Why this?" reveals the explanation, dismiss, three newest shown, live region
    - _Requirements: 6.4, 6.5, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.9, 8.1, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 9.2, 9.3, 9.4, 9.5, 9.6_

- [x] 8. Checkpoint - desktop at `/os`
  - `npm test`, `npm run validate` and `npm run build` all succeed; `/os` shows the top bar, the request bar and the dock, and placeholder windows open, move, resize and close.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Define the kit contract and the shared kit parts
  - [x] 9.1 Implement `src/kit/types.ts` and `src/kit/shared/`
    - `types.ts`: `PieceState`, `KitEventType`, `KitEvent`, `KitRecord` (declared locally, not imported from `src/core/store/`), `WriteRequest`, `WriteOutcome`, `EndCondition` (`"allRead" | "timerDone"`), `KitPieceProps` (the design's members plus `random: Random` and `reportEnd`) and `KitPieceComponent`. Imports come only from `src/core/genome`, `src/core/time` and `src/i18n`, which the task 2 scan checks
    - `shared/`: `Skeleton` (sized per piece to its minimum ready height), `ErrorState` (one catalog sentence and a retry that calls `retry`), `EmptyState` (one line and one action), `FindField` (emits one `search` per Keystroke_Burst), `Icon` (inline stroke SVG at 1.8px), and the `useTask` hook (`taskStarted` on the first interaction or after a `taskFinished`, `abandoned` on unmount between the two). Also the `useKeystrokeBurst` hook (one `step` per 1000ms burst, via `setTimeout`, never the wall clock) and record helpers (Record_Instant parsing, local day and Monday-week keys, finite-number reading, prop readers that fall back to defaults)
    - Pieces render App_Content as text, never as markup, and take every color from a CSS variable
    - _Requirements: 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 11.1, 11.2, 11.3, 11.4, 11.6, 11.8, 11.9, 26.1, 26.4, 26.7_

  - [x] 9.2 Implement the Template_Expression parser and the free-text parser
    - `src/kit/text/template.ts`: parses `{{count <collection>}}` and `{{sum <collection>.<field>}}` with an optional `today` or `week`. It evaluates over records with the Clock (records with no Record_Instant count in both periods), formats with `Intl.NumberFormat` for the UI language, and yields an em dash for a malformed expression or a collection other than the block's `reads`. Every other character passes through unchanged
    - `src/kit/form/free-text.ts`: "Coffee 180" → `{ label: "Coffee", amount: 180 }`; text with no trailing number → `{ label: text }`
    - _Requirements: 18.3, 18.4, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6_

  - [x] 9.3 Write example tests for the template and free-text parsers
    - `src/kit/text/template.test.ts`: count, sum, `today`, `week`, records with no instant, number grouping, malformed and foreign-collection expressions become an em dash. `src/kit/form/free-text.test.ts`: trailing number against none
    - _Requirements: 18.3, 18.4, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6_

- [x] 10. Implement the display pieces
  - [x] 10.1 Implement the List piece
    - `src/kit/list/List.tsx`: rows from `fields` (default: the first two record fields other than `id` and `at`), with the second value right-aligned in mono; `groupBy` `day` (newest day first) or a field. When `writes` equals `reads`, each row has a remove control that emits a `remove` Write_Request and shows Undo for 10 seconds; Undo emits a `put` with the removed record and an `undo` event. A FindField appears past 8 records, and an empty collection draws `empty`
    - _Requirements: 11.3, 11.7, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9_

  - [x] 10.2 Write example tests for the List piece
    - `src/kit/list/List.test.tsx`: the five states; default fields; day and field grouping; remove then Undo (write requests and `undo`); the find filter past 8 records with its `search` event; one `step` per control press; `taskStarted` on the first interaction and `abandoned` on unmount
    - _Requirements: 10.5, 11.2, 11.3, 11.6, 11.7, 11.8, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9_

  - [x] 10.3 Implement the Cards piece
    - `src/kit/cards/Cards.tsx`: up to `limit` (7) cards with the title from the first `fields` entry (default `title`, `summary`, `source`). The title is a link with `target="_blank"` and `rel="noopener noreferrer"` only for an `http` or `https` `url`, and plain text otherwise. A mark-as-read control appears when `markAsRead` is true, and read state lasts for the window's lifetime. When every rendered card is read, the piece calls `reportEnd("allRead")` and emits `taskFinished`. A FindField over the whole collection appears past `limit`, and an empty collection draws `empty`
    - _Requirements: 11.5, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8_

  - [x] 10.4 Write example tests for the Cards piece
    - `src/kit/cards/Cards.test.tsx`: the five states; the limit; an `https` link with the right `rel`, and a `javascript:` URL shown as plain text; marking all cards read reports `allRead` and emits `taskFinished`; find past the limit
    - _Requirements: 10.5, 11.5, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8_

  - [x] 10.5 Implement the Table piece
    - `src/kit/table/Table.tsx`: a header from `columns` (default: the first record's fields other than `id`, in key order). Pressing a header sorts ascending, and the next press of the same header sorts descending. Numbers are right-aligned in mono, a FindField appears past 8 records, and an empty collection draws `empty`
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6_

  - [x] 10.6 Write example tests for the Table piece
    - `src/kit/table/Table.test.tsx`: the five states; default columns; the ascending-then-descending sort toggle; the find filter past 8 records
    - _Requirements: 10.5, 14.1, 14.2, 14.3, 14.5, 14.6_

  - [x] 10.7 Implement the Chart piece
    - `src/kit/chart/Chart.tsx`: an inline SVG with one bar per local day over `days` (7) ending on the Clock's day, each bar the sum of `field` (default `amount`) skipping non-finite values. Today's bar uses `accent` and the others `accent-soft`. A text alternative lists each day and its sum, and the piece draws `empty` when every bar is zero
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5_

  - [x] 10.8 Write example tests for the Chart piece
    - `src/kit/chart/Chart.test.tsx`: the five states; per-day sums with a fixed Clock; today's bar uses the accent variable; non-finite values skipped; the text alternative
    - _Requirements: 10.5, 15.1, 15.2, 15.3, 15.4, 15.5_

  - [x] 10.9 Implement the Calendar piece
    - `src/kit/calendar/Calendar.tsx`: a Monday-to-Sunday week (the default) or a month view in weeks starting on Monday, holding the Clock's day, with today marked. Records sit on their local day, showing `label` or else `title`. Pressing a day lists its records below the grid. When no record falls in the shown period, the grid is drawn with the `empty` line below it
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6_

  - [x] 10.10 Write example tests for the Calendar piece
    - `src/kit/calendar/Calendar.test.tsx`: the five states; the week and month grids starting on Monday with a fixed Clock; today marked; `label` falling back to `title`; day selection lists its records
    - _Requirements: 10.5, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6_

- [x] 11. Implement the interactive pieces and the piece registry
  - [x] 11.1 Implement the Timer piece
    - `src/kit/timer/Timer.tsx`: it shows the step label in the display serif, the remaining `m:ss`, the hint, "Exercise 5 of 12", the next label, and the total remaining with a progress bar. Start, pause, resume and skip controls work as named. Each tick reads `clock.now()`, so the shown time stays within 1 second of the Clock. With `autoAdvance` true or missing, the next step starts on its own. At the end the piece calls `reportEnd("timerDone")` and emits `taskFinished`. It draws `empty` when no step has a `label` and a positive whole number of `seconds`
    - _Requirements: 11.5, 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7_

  - [x] 11.2 Write example tests for the Timer piece
    - `src/kit/timer/Timer.test.tsx`: the five states; start and countdown with a controllable Clock and fake timers; auto-advance to the next step; pause, resume and skip; the last step reports `timerDone` and emits `taskFinished`; invalid steps draw `empty`
    - _Requirements: 10.5, 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7_

  - [x] 11.3 Implement the Form piece
    - `src/kit/form/Form.tsx`: one input per `fields` entry with its placeholder, and a submit button from the catalog. A valid submit emits a `put` with `id` from `random`, `at` from `clock.now()` as ISO 8601 and one value per field name, plus `label` and `amount` from `free-text.ts` for `free-text` fields. A `number` field with no number shows a field message and emits nothing, and an all-empty submit emits nothing. When the write succeeds, the piece emits `taskFinished`, clears the fields and shows a confirmation with Undo for 10 seconds; Undo emits a `remove` and an `undo` event. A block with no `writes` draws `error`
    - _Requirements: 11.5, 11.7, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9_

  - [x] 11.4 Write example tests for the Form piece
    - `src/kit/form/Form.test.tsx`: the five states; a valid submit builds the record with a seeded `createRandom` and a `fixedClock`; "Coffee 180" is stored as label and amount; an invalid number shows the message and emits nothing; an empty submit emits nothing; success, then Undo; one `step` per Keystroke_Burst with fake timers; no `writes` draws `error`
    - _Requirements: 10.5, 11.4, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9_

  - [x] 11.5 Implement the Text piece
    - `src/kit/text/Text.tsx`: renders `template` through `template.ts` over the block's `reads` records as plain text, and draws `empty` when the template is missing or empty
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7_

  - [x] 11.6 Write example tests for the Text piece
    - `src/kit/text/Text.test.tsx`: the five states; the week total from Spending-like records with a fixed Clock; an em dash for a foreign collection; a template that holds markup is shown as text
    - _Requirements: 10.5, 10.10, 19.1, 19.6, 19.7_

  - [x] 11.7 Register the pieces in `src/kit/index.ts`
    - Export `KIT_PIECES: Record<KitType, KitPieceComponent>` with one entry per value of `KIT_TYPES`, plus the public kit types
    - _Requirements: 10.1_

- [x] 12. Checkpoint - kit pieces
  - `npm test` and `npm run validate` both exit 0, including the kit import boundary check.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 13. Build the GenomeRenderer and put it in the app windows
  - [x] 13.1 Implement the pure block resolution
    - `src/shell/renderer/render-genome.ts`: `resolveBlocks(input)` runs `parseAppGenome`. It returns either the "still forming" result (no blocks) or one entry per block in order, each holding the `KIT_PIECES` component or the `custom` "still growing" placeholder
    - `src/shell/renderer/block-binding.ts`: the per-block binding type (records, `PieceState`, subscription handle, last failed operation) and the pure transitions the renderer applies
    - _Requirements: 20.1, 20.10, 20.13_

  - [x] 13.2 Implement `src/shell/renderer/GenomeRenderer.tsx`
    - Props as in the design (`input`, `store`, `profileId`, `clock`, `random`, `sink`, `survivalReason`). For each block with `reads`, it subscribes, reads once and shows `loading` until the read settles; a notification re-reads and passes the new records to every block that reads the collection; unmount calls every unsubscribe it registered
    - It applies `put`/`remove` Write_Requests to the block's `writes` collection and resolves the piece's `WriteOutcome`. A rejected read or write puts only that block in `error`, and `retry` repeats exactly the failed operation. A `reportEnd` that matches `end.when` shows the End_Message and puts every block in `ended`; an `end.when` that no piece reports never ends the app
    - Each Kit_Event goes to `sink` with the genome id, the block id and `clock.now()`. Each scroll gesture of the body (300ms with no movement) sends one `step`
    - Blocks are keyed by block id, so a genome whose block list extends the current one keeps the rendered blocks mounted and only appends the new ones
    - The Survival_Reason is passed to the window footer when it is present
    - _Requirements: 5.5, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7, 20.8, 20.9, 20.11, 20.12, 21.1, 21.2_

  - [x] 13.3 Write property test for rendering any valid genome
    - **Property 3: Every valid genome renders without throwing**
    - `src/shell/renderer/render-genome.prop.test.ts`: for every `arbAppGenome` from the Spec 1 arbitraries, `renderToStaticMarkup` of `GenomeRenderer` with a stub `DataStore` does not throw and returns non-empty markup. The stub lives in `src/shell/renderer/testing/stub-store.ts`: `read` resolves `[]`, `put`/`remove` resolve, `subscribe` returns a no-op. The render also uses `fixedClock`, `createRandom(seed)` and a no-op sink
    - **Validates: Requirements 20.14**

  - [x] 13.4 Write example tests for the GenomeRenderer
    - `src/shell/renderer/GenomeRenderer.test.tsx` (jsdom, over `createInMemoryStore` and the stub store): `loading` then records (20.2); re-read on a store change (20.3); unsubscribe on unmount (20.4); a write applied and reported (20.5); a rejected read gives `error`, and retry repeats it (20.6, 20.7); `allRead` ends the app with the message and `ended` blocks, while an unknown `end.when` keeps it running (20.8, 20.9); the custom placeholder (20.10); a sink event carries the ids and the instant (20.11); one scroll `step` per gesture (20.12); an invalid genome shows "This app is still forming." (20.13); streaming keeps the earlier block elements mounted and in place (21.1, 21.2)
    - _Requirements: 20.2, 20.3, 20.4, 20.5, 20.6, 20.7, 20.8, 20.9, 20.10, 20.11, 20.12, 20.13, 21.1, 21.2_

  - [x] 13.5 Render genomes in the App_Windows
    - `Desktop.tsx`: each App_Window body hosts a `GenomeRenderer` with the `DataStore` face, `DEMO_PROFILE_ID`, the injected `clock` and `random`, and the `sink`. The title bar shows `appTitle(species)` and `generationLabel(…)`. Closing the window unmounts the renderer, which releases its subscriptions
    - _Requirements: 1.6, 5.2, 20.1, 20.4_

- [x] 14. Seed the three demo genomes
  - [x] 14.1 Write the demo genome files
    - Follow `powers/clayos-genome/skills/write-app-genome/SKILL.md` and `genome-format.md`. Write `src/demo/genomes/7-minute-workout-v1.json` (one `timer` block with the twelve exercises at 30 seconds each and 10-second rests between them, and `end.when` `timerDone`), `spending-v1.json` (a `form` block with one `free-text` field, placeholder "Coffee 180", writing `expenses`, then `text` with the week total, then `chart`, then `list`, each reading `expenses`) and `dev-news-v1.json` (`text` and `cards` with `markAsRead: true` reading `news`, with `end` `{ when: "allRead", message: "You're up to date." }`, matching `example-dev-news.json`)
    - Each has `gen: 1`, `parents: []` and the id `<species>-v1`, and passes `npm run validate` (the `validate-genomes` hook runs on save). If one fails, fix the genome, never the schema
    - _Requirements: 25.1, 25.2, 25.3, 25.4, 25.5, 25.6_

  - [x] 14.2 Install the demo apps on the desktop
    - `src/demo/genomes/index.ts`: `DEMO_GENOMES`, the three files parsed with `parseAppGenome`, in the order 7-Minute Workout, Spending, Dev News
    - `Desktop.tsx`: `installedApps` defaults to `DEMO_GENOMES`. On start, it defines the `expenses` collection with the fields `entry`, `label`, `amount` and `at` in the Active_Profile before any window reads it. No records are seeded
    - _Requirements: 25.7, 25.8_

  - [x] 14.3 Write integration tests for the demo genomes
    - `src/demo/genomes/demo-genomes.test.ts`: each file passes `parseAppGenome` and `routeFile` sends it to the app genome schema; `gen` 1, empty `parents` and the `<species>-v1` id; the shapes of 25.4 to 25.6 (the timer's twelve 30-second exercises with 10-second rests and `timerDone`; the Spending block order, `free-text` field, placeholder and `expenses` bindings; the Dev News `markAsRead` and `allRead` end with its message)
    - _Requirements: 25.2, 25.3, 25.4, 25.5, 25.6_

- [x] 15. Checkpoint - demo path
  - `npm test`, `npm run validate` and `npm run build` all succeed; at `/os` the three apps open from the dock, Spending logs "Coffee 180" and shows it in the text, chart and list, and the workout timer moves on by itself.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 16. Build the kit gallery at `/os/kit`
  - [x] 16.1 Write the gallery fixtures and the gallery components
    - `src/kit/fixtures.ts`: one sample block and a record set per kit piece, with fixed ISO instants and no clock read
    - `src/kit/gallery.tsx`: `GalleryCell` renders one piece in one `PieceState` with its fixtures, a `fixedClock`, a seeded `createRandom`, a no-op `emit`, a resolving `write`, a no-op `reportEnd` and the catalog `t`. `GallerySection` renders every `KIT_PIECES` entry in all five states inside a wrapper whose inline `style` holds that genome's `toCssVariables` output
    - _Requirements: 22.3, 22.4, 22.5_

  - [x] 16.2 Implement `src/pages/os/kit.astro`
    - Loads `genomes/visual/*.json` with `import.meta.glob` (eager) and parses each with `parseVisualGenome`. It renders one `GallerySection` per file, labeled with the genome's `name`, so a new file adds a section with no code change. The page keeps the Fontsource imports, `global.css` and the catalog title, and sets no cursor
    - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5_

  - [x] 16.3 Write property test for the gallery
    - **Property 4: The gallery renders every piece, state and genome without throwing**
    - `src/kit/gallery.prop.test.ts`: over the finite product of `KIT_TYPES`, the five `PieceState`s and the genomes loaded from `genomes/visual/` with `import.meta.glob`, `renderToStaticMarkup` of `GalleryCell` inside that genome's variables does not throw. Written as one fast-check property over the product. Every cell is passed in the `examples` option, so all of them are rendered, and the property runs at least 100 times
    - **Validates: Requirements 22.6**

- [x] 17. Add motion and the runtime theme
  - [x] 17.1 Implement the Theme_Applier and apply the default genome at start
    - `src/shell/theme/theme-applier.ts`: `applyTheme(root, genome, { animate })` writes `toCssVariables(genome)` onto `root`. On a re-theme with `animate` and no Reduced_Motion, it writes the type, shape and motion variables first, then tweens each `--clay-color-*` from its current value to the new one over 400ms with GSAP. On the first apply, or under Reduced_Motion, it sets every variable at once
    - `Desktop.tsx`: call `applyTheme(document.documentElement, DEFAULT_VISUAL_GENOME)` on start. No component branches on the theme
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5_

  - [x] 17.2 Implement the window and block motion and wire it in
    - `src/shell/motion/motion.ts`: `animateWindowOpen` (scale 0.96 → 1, opacity 0 → 1), `animateWindowClose` (the reverse, resolving when done) and `animateBlockIn` (opacity 0 → 1 with a delay). They use the current genome's `motion.durationMs` and `power2.out`, inside a shared `gsap.matchMedia` that, under `(prefers-reduced-motion: reduce)`, animates opacity only
    - `WindowFrame.tsx`: open animation on mount; on close, play the close animation, then dispatch `close`. Only appearance is animated; position, size, z-index and focus stay as the reducer sets them
    - `GenomeRenderer.tsx`: newly appended blocks enter with `animateBlockIn`, 40ms after the previous new block; blocks already mounted are not animated again
    - _Requirements: 21.3, 23.1, 23.2, 23.3, 23.4, 23.5, 23.6_

  - [x] 17.3 Write example tests for the theme applier and the motion wrappers
    - `src/shell/theme/theme-applier.test.ts` (jsdom): writes all 20 variables; a re-theme sets type, shape and motion at once and tweens colors over 400ms; reduced motion sets everything at once. `src/shell/motion/motion.test.ts` (jsdom, mocked `matchMedia`): duration and ease from the genome; scale only when motion is allowed; opacity only under reduced motion; close resolves after the reverse
    - _Requirements: 23.1, 23.2, 23.3, 23.4, 24.1, 24.2, 24.3_

- [x] 18. Final checkpoint - desktop complete
  - `npm test`, `npm run validate` and `npm run build` all succeed; `/os` and `/os/kit` build; the four property tests run at least 100 cases each.
  - `git diff --exit-code -- genomes/visual powers/clayos-genome/skills/write-app-genome/references` shows the shipped genome files unedited, and `src/core/` has no changes.
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Every task is required, tests included, as the user asked: no task carries the optional `*` marker.
- Testing budget: exactly the four design properties (tasks 4.2, 4.3, 13.3, 16.3), example tests per kit piece and per shell surface, the boot-page test updates (inside task 7.6), the demo genome integration tests (14.3) and the kit boundary scan tests (2.2). No other property tests.
- Hooks: `tests-after-task` runs `npm test` after every task, so each task leaves the suite green. This is why the boot-page test updates ship in the same sub-task as the `/os` page change. `validate-genomes` runs `npm run validate` on saves under `src/demo/` and `genomes/`. `no-custom-cursor` checks saved `src/` files.
- Test files under `src/` are scanned too. They must not contain the literal cursor forms; assert absence with `/cursor/`. Files under `src/kit/`, tests included, must not import from `src/shell/`, `src/ai/` or `src/core/store/`; kit tests build records as plain literals.
- `src/kit/` imports only `src/core/` (outside `store/`) and `src/i18n/`; `src/shell/` imports `src/kit/`, `src/core/`, `src/i18n/` and `src/demo/`; `src/core/` imports none of them.
- Every color comes from a CSS variable; text uses only the pairs in the design's text color table; font sizes stay on the 12 to 60px scale and spacing on multiples of 4px; every control has a 44px target, an accessible name and a visible focus ring (Requirement 26).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "3.1", "3.2", "4.1", "5.1", "5.2"] },
    { "id": 2, "tasks": ["2.2", "4.2", "4.3", "4.4", "5.3"] },
    { "id": 3, "tasks": ["6"] },
    { "id": 4, "tasks": ["7.1", "7.2", "7.3", "7.4", "7.5"] },
    { "id": 5, "tasks": ["7.6"] },
    { "id": 6, "tasks": ["7.7"] },
    { "id": 7, "tasks": ["8"] },
    { "id": 8, "tasks": ["9.1", "9.2"] },
    { "id": 9, "tasks": ["9.3", "10.1", "10.3", "10.5", "10.7", "10.9", "11.1", "11.3", "11.5"] },
    { "id": 10, "tasks": ["10.2", "10.4", "10.6", "10.8", "10.10", "11.2", "11.4", "11.6", "11.7"] },
    { "id": 11, "tasks": ["12"] },
    { "id": 12, "tasks": ["13.1"] },
    { "id": 13, "tasks": ["13.2"] },
    { "id": 14, "tasks": ["13.3", "13.4", "13.5"] },
    { "id": 15, "tasks": ["14.1"] },
    { "id": 16, "tasks": ["14.2"] },
    { "id": 17, "tasks": ["14.3"] },
    { "id": 18, "tasks": ["15"] },
    { "id": 19, "tasks": ["16.1"] },
    { "id": 20, "tasks": ["16.2", "16.3"] },
    { "id": 21, "tasks": ["17.1", "17.2"] },
    { "id": 22, "tasks": ["17.3"] },
    { "id": 23, "tasks": ["18"] }
  ]
}
```

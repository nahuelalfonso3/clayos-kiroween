# Implementation Plan: ClayOS OS layer

## Overview

This plan builds Spec 9 in the order of Requirement 1.1: Desktop_Icons (Requirement 2), real window management (Requirement 3), the Launcher (Requirement 4), wallpapers in the Visual DNA (Requirement 5) and the Clock_Piece (Requirement 6). Each block lands its pure module first, then its property test, then the React surface and its wiring in `src/shell/desktop/ProfileDesktop.tsx`, and ends with a checkpoint where `npm test`, `npm run validate` and `npm run build` all exit 0 before the next block starts (Requirement 1.2). Requirements 7 and 8 close the plan: a strings and accessibility pass, the README, the Demo_Keeper checks and a final checkpoint with no environment variables set.

All code is TypeScript with `strict: true`. The four property tests use fast-check with `{ numRuns: 200 }`, live in `*.prop.test.ts` files next to the code they test, and carry the tag `// Feature: clayos-os-layer, Property {n}: {property title}`. Shell tests opt into jsdom per file with `// @vitest-environment jsdom`. Tests use the existing fakes (`createInMemoryStore`, `fixedClock` or `scriptedClock`, `createRandom(seed)`, the Spec 3 `FakeAiProvider`, the visual arbitraries in `src/core/visual/testing/arbitraries.ts`). No test calls the Anthropic API or reads `.env`.

A few points fixed here because the existing code and the build order need them:

- **New strings go into both catalogs in the same change.** `src/i18n/es.json` exists since Spec 8, and `src/i18n/catalogs.prop.test.ts` fails on any drift, so every task that adds a key adds it to `en.json` and `es.json` together. Task 17.1 is the final audit (Requirement 7.1).
- **`isDoublePress` lands with the Desktop_Icons.** The design places `src/shell/desktop/double-press.ts` under Requirement 3, but `DesktopIcon.tsx` (Requirement 2) uses it first, so it is written in task 2.2 and reused by the TitleBar in task 5.1.
- **The Work_Area reserve lands with the Launcher.** Until the Request_Bar row leaves `ProfileDesktop` (task 8.6), the Work_Area already ends above that row (`shrink-0 pb-24`), so a maximized window from task 5 fills the space between the Top_Bar and the Request_Bar. Task 8.6 swaps the row for the `--clay-dock-reserve` spacer, and from then on a maximized window fills exactly the space between the Top_Bar and the Dock (Requirement 3.5).
- **The `openLauncher()` helper comes before the switch.** `src/shell/desktop/testing/launcher.ts` opens the Launcher only when the Request_Bar field is not already on screen, so the six Desktop test files adopt it while the Request_Bar is still visible (task 8.5) and stay green when the Launcher replaces it (task 8.6).
- **The week re-run keeps only wallpaper changes.** Task 12.5 re-runs `npm run simulate-week -- --seed=7` (the seed recorded in `src/demo/week/simulated-week.json`, no key needed) and keeps the new file only when the diff touches nothing but `wallpaper` objects inside visual genomes.

## Tasks

- [x] 1. Build the Icon_Grid and placement rules (Desktop_Icons core)
  - [x] 1.1 Implement `src/shell/desktop/icon-layout.ts`
    - Pure, no DOM, store or React: `ICON_CELL` (96×104), `ICON_PAD` (16), `IconCell`, `IconLayout`, `IconGrid`, `iconGrid`, `cellOrder`, `cellOrigin`, `cellAt`, `resolveIcons`, `withNewIcons`, `dropIcon`, `pruneIcons` and `iconInDirection` as typed in the design
    - `iconGrid`: `cols = max(1, floor((width − 2·ICON_PAD) / 96))`, `fitRows = max(1, floor((height − 2·ICON_PAD) / 104))`, `rows = max(fitRows, ceil(count / cols))`, so the grid grows downward instead of dropping icons (design decision 8)
    - `cellOrder` reads columns top to bottom, from the left; `cellAt` clamps into the grid
    - `resolveIcons`: pass 1 keeps every saved cell inside the grid and not taken by an earlier species in Dock_Order, pass 2 puts the rest in the first free cells of `cellOrder`; it never changes `saved` (design decision 7)
    - `dropIcon` swaps with the species displayed at the target and drops other saved claims on either cell
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.7, 2.8_

  - [x] 1.2 Write property test for the icon layout
    - **Property 1: The icon layout gives every app exactly one cell**
    - `src/shell/desktop/icon-layout.prop.test.ts`, `{ numRuns: 200 }`: species from a pool of 1 to 40 short names, Work_Areas from 120×120 to 3000×2000 (phone widths included), saved layouts with cells from −2 to 40 and duplicates, drop points anywhere in or past the layer, and sequences of `add`, `remove`, `drop` and `resize` steps through `iconGrid`, `resolveIcons`, `withNewIcons`, `dropIcon` and `pruneIcons`
    - After every step: each listed species has exactly one cell, no two share a cell, every cell is inside the current grid, and a saved in-grid cell not claimed earlier in Dock_Order is displayed as saved; `add` lands in the first free cell of `cellOrder`, `remove` leaves no cell, `drop` puts the dragged species at `cellAt(point)` and the displaced one at the dragged species' previous cell, and `resize` never changes the saved layout
    - **Validates: Requirements 2.9, 2.2, 2.3, 2.5, 2.7**

  - [x] 1.3 Write example tests for the icon layout
    - `src/shell/desktop/icon-layout.test.ts`: grid sizes for 1440×900 (14 × 7 with the Dock reserve) and 390×700 (3 columns), `cellAt` at the edges and past them, rows growing when apps outnumber cells, and an `iconInDirection` table for all four arrows
    - _Requirements: 2.2, 2.7, 2.8_

- [x] 2. Put the Desktop_Icons on the Work_Area (Desktop_Icons shell)
  - [x] 2.1 Add the `desktop-icons` collection and `src/shell/desktop/icon-layout-store.ts`
    - `src/shell/profile/shell-collections.ts`: add `{ name: "desktop-icons", fields: ["cells"], systemSource: false }`
    - `src/core/genome/bindable.ts`: add `"desktop-icons"` to `INTERNAL_COLLECTIONS`, so it is never bindable, never sent to the model, and a sync merge that touches it remounts the desktop through `handleMerged`
    - `icon-layout-store.ts`: `ICONS_COLLECTION`, `ICON_LAYOUT_ID = "layout"`, `IconLayoutRecordSchema` (from the design's Data Models), `readIconLayout` (missing or invalid record → `{}`, duplicate species keep the first entry) and `writeIconLayout` with writes queued in order; a failed write keeps the layout in memory and the next change writes the whole record again (design decision 6)
    - _Requirements: 2.6_

  - [x] 2.2 Implement `src/shell/desktop/double-press.ts` and the icon appear animation
    - `isDoublePress(previous, current)`: true when two `pointerup` events on the same target are within 350ms and 24px, the same rule for mouse, touch and pen; the native `dblclick` is never used
    - `src/shell/motion/motion.ts`: `animateIconAppear(el, durationMs)`, scale from 0.9 and fade in over the motion duration, a fade only under reduced motion
    - _Requirements: 2.2, 2.4_

  - [x] 2.3 Implement `src/shell/desktop/useIconLayout.ts`
    - Inputs: `store`, `profileId`, the Dock_Order user-app species, the Work_Area size from `state.work`, and `ready`; returns `displayed`, `selected`, `select(species)` and `drop(species, point)`
    - Reads the record once; writes nothing until `ready`; writes `withNewIcons` when a displayed species has no saved cell (birth, hybrid, grown piece, phone arrival); writes `pruneIcons` when a species leaves the list after `ready` (extinct, removed, birth undone); a Work_Area resize never writes
    - _Requirements: 2.2, 2.3, 2.5, 2.6, 2.7_

  - [x] 2.4 Implement `src/shell/desktop/DesktopIcon.tsx` and `src/shell/desktop/DesktopIcons.tsx`
    - `DesktopIcon`: one `<button>` the size of its cell at `cellOrigin(cell)`, a 56px tile with `appMonogram(appTitle(species))` and `accentVars(accent)` when the genome has an accent, the title in 13px `ink` (two lines at most) on a pill with `background: var(--clay-wallpaper-plate)`, `touch-action: none`, `data-icon-species`, `aria-pressed` for the selection (an `accentSoft` ring plus the focus outline), the name `t("desktop.icon", { title })` or `t("desktop.icon.featured", { title })` with a small `life` dot for a Featured_App (design decision 9)
    - Pointer handling per the design's gesture table: `setPointerCapture` on `pointerdown`, drag past 6px with a transform and an outlined target cell, `drop` on `pointerup` after a drag, one touch tap opens, a mouse or pen press selects and `isDoublePress` opens, Enter opens, `pointercancel` and `lostpointercapture` end the drag with no change; a new icon plays `animateIconAppear`
    - `DesktopIcons`: absolutely positioned layer drawn before the windows, scrolling when `rows > fitRows`, `role="group"` named `t("desktop.icons")` with a roving `tabIndex` (Tab enters on the selected or first icon, arrows use `iconInDirection`, Enter opens, Escape clears)
    - Add `desktop.icons`, `desktop.icon` and `desktop.icon.featured` to `src/i18n/en.json` and `src/i18n/es.json` with the same placeholders
    - _Requirements: 2.2, 2.4, 2.5, 2.8, 7.1, 7.2, 7.3_

  - [x] 2.5 Wire the Desktop_Icons into `src/shell/desktop/ProfileDesktop.tsx`
    - Render `<DesktopIcons>` first inside `<WorkArea>`, fed by `useIconLayout` with the Dock user apps (no system tiles); "open" calls the same `openTile(id)` the Dock uses, so live trials open side by side
    - A press on the empty Work_Area clears the selection
    - Remove `<FirstUpRow>` and delete `src/shell/environments/FirstUpRow.tsx` and `src/shell/environments/FirstUpRow.test.tsx`; the Dock keeps putting Featured_Apps first
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.6_

  - [x] 2.6 Write example tests for the Desktop_Icons
    - `src/shell/desktop/icon-layout-store.test.ts`: round trip in the in-memory store, an invalid record reads empty, a failed write is retried with the whole record
    - `src/shell/desktop/double-press.test.ts`: inside and outside 350ms and 24px
    - `src/shell/desktop/DesktopIcon.test.tsx`: a mouse click selects, a double press opens, one touch tap opens, Enter opens, a drag past 6px moves, `pointercancel` reverts, the accessible name and the featured mark
    - `src/shell/desktop/DesktopIcons.test.tsx`: Tab enters the grid, arrow keys move the selection, Escape clears
    - `src/shell/desktop/Desktop.icons.test.tsx`: the demo profile with the bundled week shows one Desktop_Icon per Dock user app and none for the Evolution lab, Fossil record, Visual DNA or Settings; positions survive a remount; a removed app's icon goes away
    - `src/core/sync/snapshot.test.ts` (extended): `desktop-icons` records are in a sync snapshot
    - `src/shell/motion/motion.test.ts` (extended): the appear animation is a fade only under reduced motion
    - _Requirements: 2.1, 2.3, 2.4, 2.5, 2.6, 2.8_

- [x] 3. Checkpoint - Desktop icons
  - `npm test`, `npm run validate` and `npm run build` all exit 0; Property 1 runs 200 cases.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 4. Add Window_State to the window manager (window management core)
  - [x] 4.1 Extend `src/shell/desktop/window-manager.ts`
    - `WindowState`, `Rect`, `ManagedWindow.state` and `ManagedWindow.restoreRect`; new actions `minimize`, `toggleMaximize` and `restoreUnder`; exported `clampRect` and `visibleWindows`
    - Apply the design's action table per state: `open` and `focus` restore a minimized window (refit to the Work_Area when `restoreRect` is set, else `clampRect` of its last rect), `minimize` moves focus to the visible window with the highest z or `null`, `toggleMaximize` saves or restores the Restore_Rect, `restoreUnder` takes the Restore_Rect size under the pointer (`x = px − ratio·width`, `y = py − 24`, clamped), `moveTo` and `resizeTo` are ignored unless `normal`, `snap` and `sideBySide` drop the Restore_Rect, `close` focuses the highest visible window, `viewportResize` refits maximized windows and keeps `restoreRect` unclamped
    - `open` sets `state: "normal"` and `restoreRect: null`; existing actions keep their meaning for a normal window; the reducer stays total (unknown ids ignored, bad numbers clamped, never throws); narrow screens keep full-width windows
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.7, 3.8_

  - [x] 4.2 Write property test for Window_State
    - **Property 2: Window_State keeps z-order, focus and the Restore_Rect**
    - `src/shell/desktop/window-state.prop.test.ts`, `{ numRuns: 200 }`: the existing `arbWorkArea` and window ids from `window-manager.prop.test.ts` (widths below `NARROW` and heights below `MIN_HEIGHT` included), sequences of `open`, `focus`, `close`, `moveTo`, `resizeTo`, `snap`, `sideBySide`, `minimize`, `toggleMaximize`, `restoreUnder` (any `px`, `py`, `ratio` from 0 to 1) and `viewportResize`, with a small model of each window's Restore_Rect and minimized rect
    - After every action: z values are distinct and `focusedId` is `null` or an open, non-minimized window; restoring a maximized window gives `clampRect(work, R)`; a focused or opened minimized window comes back at `clampRect(work, M)`, or refit to the Work_Area when minimized from maximized; after `restoreUnder` the size equals the clamped size of R
    - **Validates: Requirements 3.9, 3.3, 3.4, 3.5, 3.7, 3.8**

  - [x] 4.3 Write example tests for the window manager
    - `src/shell/desktop/window-manager.test.ts` (extended): minimize moves focus to the highest visible window; maximize fills the Work_Area; `restoreUnder` puts the TitleBar under the pointer; snap from maximized drops the Restore_Rect; `rename` keeps `state` and `restoreRect`; a narrow width stays full width and minimize still works
    - _Requirements: 3.3, 3.5, 3.7, 3.8_

- [x] 5. Give windows real controls (window management shell)
  - [x] 5.1 Update `src/shell/desktop/useWindowManager.ts`
    - `startDrag` calls `event.currentTarget.setPointerCapture(pointerId)` and listens on the capturing element (`pointermove`, `pointerup`, `pointercancel`, `lostpointercapture`) instead of `window`
    - On a maximized window, the first move past 4px dispatches `restoreUnder` with the pointer in Work_Area coordinates and `ratio` from the press position along the TitleBar; edge snapping is skipped for that drag
    - A press that does not move is a tap; two taps on the same TitleBar that pass `isDoublePress` dispatch `toggleMaximize`
    - New `minimize(id)` helper: plays `animateWindowMinimize(el, dockTile)` (new in `src/shell/motion/motion.ts`: shrink and fade toward `[data-app-tile-id]`, a fade only under reduced motion), then dispatches `minimize`
    - _Requirements: 3.3, 3.5, 3.6, 3.7_

  - [x] 5.2 Add the controls to `TitleBar.tsx`, `WindowMenu.tsx` and `WindowFrame.tsx` in `src/shell/desktop/`
    - `TitleBar`: props `onMinimize` and `onToggleMaximize`; a 44px minimize button before the close button, `aria-label t("window.minimize", { title })`, a 1.8px stroke dash icon
    - `WindowMenu`: drawn for every window; first item "Maximize" or "Restore size" (`window.maximize`, `window.restore-size`); the Focused / Free `menuitemradio` items follow only when `species` is given; arrow keys cover all items
    - `WindowFrame`: gets `windowState`; while minimized the `<section>` has `hidden` and `inert` and stays mounted (design decision 10); while maximized the radius is 0 and no ResizeHandle is drawn; restoring plays `animateWindowOpen`
    - Add `window.minimize`, `window.maximize` and `window.restore-size` to both catalogs
    - _Requirements: 3.2, 3.3, 3.5, 7.1, 7.2_

  - [x] 5.3 Show minimized apps in `src/shell/dock/Dock.tsx` and `src/shell/dock/AppTile.tsx`
    - `DockProps` gains `minimizedAppIds`; a minimized app's dot becomes a ring (`accent` border, transparent fill), its tile gets `data-minimized="true"` and every app tile gets `data-app-tile-id`; its name becomes `t("dock.open-app.minimized", { title })`
    - Add `dock.open-app.minimized` to both catalogs
    - _Requirements: 3.3, 3.4, 7.1_

  - [x] 5.4 Wire Window_State into `src/shell/desktop/ProfileDesktop.tsx`
    - Pass `windowState`, `onMinimize` and `onToggleMaximize` to every window, and `minimizedAppIds` to the Dock; a Dock tile or a Desktop_Icon of a minimized app goes through `openTile`, which restores and focuses it
    - `RemountCarry.windows` gains `state`, so a sync remount reopens a minimized window minimized and a maximized one maximized
    - _Requirements: 3.1, 3.3, 3.4, 3.5_

  - [x] 5.5 Write example tests for the window controls
    - `src/shell/desktop/TitleBar.test.tsx` (extended): minimize button name and 44px size
    - `src/shell/desktop/WindowMenu.test.tsx` (extended): Maximize and Restore size; mode items only with a species
    - `src/shell/desktop/WindowFrame.test.tsx` (new): hidden and inert while minimized, content still mounted; no ResizeHandle while maximized
    - `src/shell/dock/Dock.test.tsx` (extended): the minimized ring and name
    - `src/shell/desktop/useWindowManager.test.tsx` (new): `setPointerCapture` is called, a touch pointer drag moves the window, a double press toggles maximize, a drag from maximized restores under the pointer
    - _Requirements: 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_

- [x] 6. Checkpoint - window management
  - `npm test`, `npm run validate` and `npm run build` all exit 0; Property 2 runs 200 cases and the existing window geometry and z-order properties still pass.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 7. Detect look requests and rank results (Launcher core)
  - [x] 7.1 Implement `src/core/visual/look-intent.ts`
    - `LookIntent` and `detectLookIntent(text, language)`: fold case and diacritics (`NFD`, drop combining marks), check the English and Spanish lists whatever the UI_Language (`language` only orders them)
    - Strong phrases always mean `look`; weak words mean `look` only when no app cue appears; everything else is `app`, using the exact lists in the design
    - Imports only `src/core/` and `src/i18n` types; no DOM
    - _Requirements: 5.6, 5.7_

  - [x] 7.2 Implement `src/shell/launcher/launcher-model.ts`
    - `LauncherApp`, `LauncherUnborn`, `LauncherItem`, `launcherResults` (empty query → `[]`; up to 5 apps in Dock_Order and 3 unborn species newest first; then one `grow` action with `route` from `detectLookIntent`) and `routeRequest` (Suggestion_Chips always go to birth)
    - Matching folds case and diacritics and matches when every query word is a prefix of a word in the title or unborn request
    - _Requirements: 4.4, 5.6_

  - [x] 7.3 Write example tests for look intent and the launcher model
    - `src/core/visual/look-intent.test.ts`: English and Spanish positives ("a forest-at-night wallpaper", "un fondo de pantalla de bosque de noche", "make it feel like a library", "que se sienta como el mar", "modo oscuro"); app-cue negatives ("a theme park checklist", "una app de notas por tema"); every request in `src/demo/requests.json` and every Suggestion_Chip is `app`; the Visual_Demo_Request is `look`
    - `src/shell/launcher/launcher-model.test.ts`: accents and case, word prefixes, the 5 and 3 limits, the action is last, chips route to birth
    - _Requirements: 4.4, 5.6, 5.7_

- [x] 8. Replace the Request_Bar with the Launcher (Launcher shell)
  - [x] 8.1 Move `askOutcomeText` into `src/shell/visual-dna/ask-outcome.ts`
    - Export `askOutcomeText(result, t, locale)` from the new module; `src/shell/visual-dna/AskMutation.tsx` imports it, with no change in behavior (`AskMutation.test.tsx` stays green)
    - _Requirements: 5.6_

  - [x] 8.2 Extend `src/shell/request-bar/RequestBar.tsx` and the Evolution lab
    - New optional props `autoFocus`, `onQueryChange(text)` and `onKeyNav(event)` (ArrowUp, ArrowDown and Enter); the field keeps its label `request-bar.label`, the Voice_Button, Suggestion_Chips with the piece chip, "Grow it" and the daily-cap messages unchanged
    - `src/shell/evolution-lab/EvolutionLab.tsx`: the `scrollTo` union gains `"unborn"`, scrolling to the `UnbornList`
    - _Requirements: 4.3, 4.4_

  - [x] 8.3 Implement `src/shell/launcher/Launcher.tsx`
    - Modal overlay: `role="dialog"`, `aria-modal="true"`, `aria-label t("launcher.label")`, on a `color-mix(in srgb, var(--clay-color-ink) 24%, transparent)` scrim; 640px wide at 20vh from the top; below `NARROW` a bottom sheet with `env(safe-area-inset-bottom)` padding
    - Mounts `<RequestBar autoFocus>`; a `role="listbox"` of results under it (apps, separator, unborn species, then the action reading `t("launcher.grow", { text })` or `t("launcher.look", { text })`) with `aria-activedescendant`
    - Selecting an app calls `openTile(id)` and closes; an unborn species opens the Evolution lab with `scrollTo: "unborn"` and closes
    - Submit goes through `routeRequest`: `"birth"` passes the Request_Event to the existing `handleRequest` and closes; `"look"` calls `lookHost.ask(text)` and shows `t("launcher.looking")`, closes on `born` (the Look_Host posts the notification with Undo), stays open on `rejected` or `error` with the title and sentence from `askOutcomeText`
    - Escape or a press on the scrim closes, returning focus to the element that had it when the Launcher opened
    - Add the `launcher.*` keys of the design's table to both catalogs
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.7, 5.6, 7.1, 7.2_

  - [x] 8.4 Write the shared `openLauncher()` test helper
    - `src/shell/desktop/testing/launcher.ts`: when the Request_Bar field (label `request-bar.label`) is not in the document, press the "+" Dock tile and wait for the field; then return the field. It works both before and after the Launcher replaces the Request_Bar
    - _Requirements: 1.3, 4.2_

  - [x] 8.5 Adopt `openLauncher()` in the six Desktop test files that type into the Request_Bar
    - `src/shell/desktop/Desktop.birth.test.tsx`, `Desktop.profile.test.tsx`, `Desktop.sync.test.tsx`, `Desktop.tour.test.tsx`, `Desktop.week.test.tsx` and `Desktop.language.test.tsx`: get the field through `openLauncher()` before typing; each file stays green with the Request_Bar still visible
    - _Requirements: 1.3_

  - [x] 8.6 Wire the Launcher into the desktop
    - `src/shell/desktop/ProfileDesktop.tsx`: remove the always-visible Request_Bar row and its Suggestion_Chips, replace it with the spacer `h-[--clay-dock-reserve]`, render `<Launcher>`, open it from the "+" Dock tile (`onNewApp`), and listen for `keydown` on `document` where `(metaKey || ctrlKey) && key.toLowerCase() === "k"` calls `preventDefault()` and opens it (a repeat while open focuses the field)
    - `src/styles/global.css`: `--clay-dock-reserve: 84px`
    - `src/shell/topbar/TopBar.tsx`: a 44px search button with a 1.8px stroke magnifier and `aria-label t("topbar.search")`, left of the date, that opens the Launcher
    - The welcome path, `tourAsk` and `tourMutate` without a ready app call `openLauncher()` instead of `requestBar.current?.focus()`, so the Judge_Tour step "Ask for an app" opens the Launcher
    - Change `landing.moment.birth` in both catalogs to name the "+" tile and ⌘K / Ctrl+K; add `topbar.search` to both catalogs
    - _Requirements: 3.5, 4.1, 4.2, 4.6, 7.1, 7.2_

  - [x] 8.7 Write example tests for the Launcher
    - `src/shell/launcher/Launcher.test.tsx`: opens from the "+" tile, Cmd+K, Ctrl+K and the Top_Bar search with focus in the field; Escape and the scrim close and return focus; chips and the Voice_Button are present; typing lists matching apps and unborn species above the action; a look request goes to a fake Look_Host and not to birth; a failed look keeps its sentence; the sheet layout below `NARROW`
    - `src/shell/desktop/Desktop.tour.test.tsx` (extended): "Ask for an app opens the Launcher with the field focused"
    - `src/shell/topbar/TopBar.test.tsx` (extended): the search control's name and 44px target
    - `src/pages/_landing/index.test.ts` (extended): the new `landing.moment.birth`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 5.6_

- [x] 9. Checkpoint - Launcher
  - `npm test`, `npm run validate` and `npm run build` all exit 0; the six Desktop test files pass through `openLauncher()`.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 10. Add the Wallpaper_Genes and the wallpaper check (wallpaper core)
  - [x] 10.1 Add the wallpaper genes to the visual schema, genes and bounds
    - `src/core/visual/schema.ts`: `WallpaperSchema` (strict object of `kind`, `from`, `to`, `angle`, `pattern`) as `wallpaper: WallpaperSchema.exactOptional()`
    - `src/core/visual/genes.ts`: `GENE_PATHS` gains the five `wallpaper.*` paths (25 genes); `geneValue` returns `DEFAULT_WALLPAPER` values when the genome has no `wallpaper`; `GENE_TILES` gains the `wallpaper` tile and `GeneTileId` gains `"wallpaper"`; `"wallpaper"` and `"wallpaper.<gene>"` are lockable paths
    - `src/core/visual/gene-bounds.ts`: `VISUAL_GENE_BOUNDS.wallpaper` (kinds, patterns, integer angle 0 to 360, colors as a `colors` key or `#RRGGBB`), checked in `inBounds`
    - `src/core/visual/gene-changes.ts`: `applyGeneChanges` creates `wallpaper` from `DEFAULT_WALLPAPER` before writing a `wallpaper.*` change into a genome without one
    - _Requirements: 5.1_

  - [x] 10.2 Implement `src/core/visual/wallpaper.ts`
    - `DEFAULT_WALLPAPER` (`none`, `ground`, `ground`, 180, `none`), `PATTERN_ALPHA`, `PATTERN_LAYERS`, `PLATE_ALPHA`, `WALLPAPER_AA`, `wallpaperOf` (defaults for missing or out-of-bounds values), `resolveWallpaperColor`
    - `wallpaperLegibility`: builds the Wallpaper_Backdrop segments (none → `ground`; gradient `from → to`; pattern `from`; the pattern overlay toward `ink` up to the stacked alpha), samples 257 steps along the segment and 17 steps of α, widens the luminance range by the design's ε, and returns `bare`, `plate` (composited with `surface` at `PLATE_ALPHA`) or `fail`; `kind: "none"` is exactly the existing `ink`/`ground` check (design decision 2)
    - `toWallpaperVariables`: `--clay-wallpaper` and `--clay-wallpaper-plate` from validated parts only, per the design's CSS table (`linear-gradient(<angle>deg in srgb, …)`, tokens as `var(--clay-color-<kebab>)`), never emitting `;`, `{`, `}`, `<`, `url(` or `data:`
    - _Requirements: 5.3, 5.4_

  - [x] 10.3 Add the wallpaper check to `src/core/visual/acceptance.ts`
    - After `checkAa` passes, run `wallpaperLegibility`; `fail` rejects with `{ kind: "contrast", failing: [{ pair: ["ink", "wallpaper"], ratio }] }`; check order stays invalid → locked → bounds → contrast → no-change, and `no-change` covers the wallpaper genes through `GENE_PATHS`
    - `src/shell/visual-dna/rejection-text.ts`: `geneLabel` maps `wallpaper` and `wallpaper.*` to `visual.gene.wallpaper`; add `visual.gene.wallpaper` to both catalogs
    - _Requirements: 5.4, 7.1_

  - [x] 10.4 Write property test for wallpaper legibility
    - **Property 3: Accepted looks keep ink legible over the wallpaper**
    - `src/core/visual/wallpaper.prop.test.ts`, `{ numRuns: 200 }`: extend `src/core/visual/testing/arbitraries.ts` with wallpapers (kind, palette-token or hex colors, angle, pattern) biased toward near-threshold pairs, plus random palette changes on a current Visual_Genome
    - Whenever `acceptVisual` accepts the candidate, `ink` reaches at least 4.5:1 against every color of an independently computed backdrop: 1025 gradient steps, 33 pattern-opacity steps up to the stacked maximum, 8-bit rounding per channel, composited on the plate at `PLATE_ALPHA` when `wallpaperLegibility` says `plate`; a genome without a wallpaper is checked against `ground` alone
    - **Validates: Requirements 5.8, 5.4**

  - [x] 10.5 Write example tests for the wallpaper core
    - `src/core/visual/wallpaper.test.ts`: a wallpaper near `ink` gives `plate`; `ink` equal to the wallpaper gives `fail`; CSS has no `url(` or `data:` and passes `cssVariablesToRootRule`; a missing wallpaper gives exactly the `ground` check; `wallpaperOf` replaces out-of-bounds values
    - `src/core/visual/acceptance.test.ts` (extended): the `ink/wallpaper` rejection; a locked `wallpaper` gene is rejected
    - `schema.test.ts`, `gene-bounds.test.ts`, `genes.test.ts` and `gene-changes.test.ts` in `src/core/visual/` (extended): the optional `wallpaper`, its bounds, 25 gene paths and the new tile, and a wallpaper created from defaults
    - _Requirements: 5.1, 5.3, 5.4_

- [x] 11. Draw and edit the wallpaper (wallpaper shell)
  - [x] 11.1 Apply the wallpaper to the desktop
    - `src/shell/theme/theme-applier.ts`: write `toWallpaperVariables(genome)` after the color variables on every apply, with no tween of its own
    - `src/styles/global.css`: `.clay-wallpaper { background: var(--clay-wallpaper, var(--clay-color-ground)); }`
    - `src/shell/desktop/ProfileDesktop.tsx`: the root `div` swaps `bg-ground` for `clay-wallpaper`
    - `src/shell/topbar/TopBar.tsx`: the header gets `bg-(--clay-wallpaper-plate)` and the time-recovered label moves from `text-muted` to `text-ink` (design decision 4)
    - `src/pages/os/index.astro`: inline `toWallpaperVariables(DEFAULT_VISUAL_GENOME)` next to the color variables for the first paint
    - `src/shell/visual-dna/LivePreview.tsx`: declare the draft's wallpaper variables on its own scope
    - _Requirements: 5.3, 5.4, 7.3_

  - [x] 11.2 Add the Wallpaper tile to the Visual DNA window
    - `src/shell/visual-dna/GenesGrid.tsx`: the Wallpaper tile with a 40px swatch of `--clay-wallpaper` scoped to the current genome, and its lock like other tiles
    - `src/shell/visual-dna/GeneEditor.tsx`: `kindOf` gains `wallpaper.kind` and `wallpaper.pattern` as choices, `wallpaper.angle` as a number (0 to 360, step 1), and `wallpaper.from` / `wallpaper.to` as a `wallpaperColor` kind (a select of the 12 palette tokens plus "Custom color", which reveals the existing color input); edits go through `host.editGene`
    - Add the `visual.gene.wallpaper-*`, `visual.wallpaper.kind.*`, `visual.wallpaper.pattern.*` and `visual.wallpaper.color.custom` keys to both catalogs
    - _Requirements: 5.5, 7.1, 7.2_

  - [x] 11.3 Write example tests for drawing and editing the wallpaper
    - `src/shell/theme/theme-applier.test.ts` (extended): the wallpaper variables are written, and no tween runs under reduced motion
    - `src/shell/visual-dna/GenesGrid.test.tsx` and `GeneEditor.test.tsx` (extended): the Wallpaper tile, the token select, the custom color, the lock, and an edit that passes through the Acceptance_Gate with Undo
    - `src/shell/visual-dna/LivePreview.test.tsx` (extended): the preview scope declares its own `--clay-wallpaper`
    - `src/shell/topbar/TopBar.test.tsx` (extended): the time-recovered label uses `ink`
    - _Requirements: 5.3, 5.5_

- [x] 12. Ship the wallpapers and teach the visual prompt
  - [x] 12.1 Add a wallpaper to each shipped look
    - `genomes/visual/arcilla-viva.json`: gradient, `ground` → `accentSoft`, 160°, `grain`, after `motion`
    - `genomes/visual/dusk.json`: gradient, `ground` → `accentSoft`, 200°, `topography`
    - `genomes/visual/library.json`: gradient, `ground` → `lifeSoft`, 180°, `lines`
    - The locked lists stay `["type", "shape.radius"]`; update `src/core/visual/default.ts` if it embeds Arcilla viva rather than reading the file
    - _Requirements: 5.2_

  - [x] 12.2 Describe the Wallpaper_Genes in `src/pages/api/_visual/prompt.ts`
    - Bounds lines for the kinds, patterns, angle range and color form (a palette token, preferred, or `#RRGGBB`); a new `WALLPAPER_RULE` section (what each kind and pattern draws, `ink` keeps 4.5:1 over every wallpaper color with the plate as a fallback, two close tones, a wallpaper request mostly changes `wallpaper.*` genes); examples carry the shipped wallpapers
    - `VISUAL_FIXED_PROMPT` stays byte-identical across requests; the recorded Visual_Cache stays keyed by request text
    - _Requirements: 5.7_

  - [x] 12.3 Check wallpapers in `scripts/validate.ts`
    - Run `wallpaperLegibility` on every visual genome already checked with `checkAa` (shipped looks, cache results applied to the default, the week's looks) and report `fail` in the contrast section as `ink/wallpaper` with the ratio
    - _Requirements: 5.4, 5.8_

  - [x] 12.4 Write example tests for the shipped wallpapers, the prompt and validation
    - `src/core/visual/wallpaper.test.ts` (extended): the three shipped looks are `bare`; the cached `library-at-night.json` look applied to the new Arcilla viva is `bare`
    - `src/pages/api/_visual/prompt.test.ts` (new, or the existing prompt checks in `schemas.test.ts` extended): the five wallpaper paths and the wallpaper rule are in the Fixed_Prompt, which stays byte-identical across requests
    - `scripts/validate.test.ts` (extended): an `ink/wallpaper` failure is reported
    - _Requirements: 5.2, 5.4, 5.7_

  - [x] 12.5 Re-run the Simulated_Week with the recorded seed
    - Run `npm run simulate-week -- --seed=7` (the seed in `src/demo/week/simulated-week.json`; no key needed)
    - Diff `src/demo/week/simulated-week.json` against the committed file; keep it only when every change is inside a `wallpaper` object of a visual genome; otherwise restore the committed file with `git checkout -- src/demo/week/simulated-week.json` and report the difference to the user
    - `npm run validate` passes on whichever file is kept
    - _Requirements: 1.3, 5.2_

- [x] 13. Checkpoint - wallpapers
  - `npm test`, `npm run validate` and `npm run build` all exit 0; Property 3 runs 200 cases; the existing visual schema, locked-gene and acceptance properties pass with the wallpaper genes in `GENE_PATHS`; every recorded visual cache entry is still accepted.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 14. Add the `clock` block to the genome (Clock_Piece core)
  - [x] 14.1 Add `clock` to the kit types, the time zones and the genome schema
    - `src/core/genome/kit-types.ts`: `KIT_TYPES` gains `"clock"` (nine kit pieces, ten block types with `custom`), so the schema union, `FALLBACK_TEMPLATES`, the `BlockSchema` options, `isBindableGenome` and the model's `ModelBlock` enum all include it
    - `src/core/genome/time-zones.ts` (new): `isTimeZoneName(name)` (the design's pattern, then `new Intl.DateTimeFormat("en-US", { timeZone })` must not throw) and `zoneLabel(name)` (last segment, `_` as spaces)
    - `src/core/genome/schema.ts`: `LOOK_PROPS.clock` = `{ title, zones, labels, hour12, showSeconds }` per the design's Data Models, every prop optional, `labels.length` equal to `zones.length` when both are present, a bad zone failing at `blocks.<i>.props.zones`
    - _Requirements: 6.1, 6.3, 6.6_

  - [x] 14.2 Implement `src/kit/clock/clock-face.ts`
    - `clockFace(instant, zone, { locale, hour12, showSeconds })` returns `{ text, hour, minute, second }`: the numbers from `formatToParts` with `hourCycle: "h23"` and `hour % 24`, the `text` from `Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit", second?: "2-digit", hour12 })`
    - `nextTickDelay(instant, showSeconds)`: milliseconds to the next second or minute boundary
    - _Requirements: 6.2, 6.5_

  - [x] 14.3 Write property test for the clock face
    - **Property 4: The clock shows the zone's real time**
    - `src/kit/clock/clock-face.prop.test.ts`, `{ numRuns: 200 }`: `fc.date` between 1970 and 2100, `fc.constantFrom(...Intl.supportedValuesOf("timeZone"), "UTC")`, both values of `hour12` and `showSeconds`, locales `en-GB` and `es-UY`
    - `isTimeZoneName` accepts the zone; `hour` (0 to 23) and `minute` equal the UTC time shifted by the offset read from `Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })`, computed in the test's own arithmetic; `text` equals the matching `Intl.DateTimeFormat` output
    - **Validates: Requirements 6.7, 6.5**

  - [x] 14.4 Write example tests for the clock genome rules
    - `src/core/genome/validate.test.ts` (extended): bad zones rejected (lower case, unknown, empty list, five zones, labels of the wrong length)
    - `src/core/genome/time-zones.test.ts` (new): `UTC`, `America/Argentina/Buenos_Aires`, `america/new_york` rejected, `zoneLabel("America/New_York")` is "New York"
    - `src/core/genome/fallback.test.ts` (extended): the clock fallback template is valid with empty props
    - `npm run validate` still passes every existing genome in `genomes/` and `src/demo/`
    - _Requirements: 6.1, 6.3, 6.6_

- [x] 15. Render the Clock_Piece and teach the birth prompt (Clock_Piece kit)
  - [x] 15.1 Implement `src/kit/clock/Clock.tsx` and register it
    - One row per zone: the label (`labels[i]`, else `zoneLabel`) in 13px `muted` and the time in the display face at 32px with tabular numbers; each row named `t("clock.zone", { label, time })`, the container `role="group"`
    - Reads `clock.now()` and schedules with `setTimeout(nextTickDelay)`; stops while `visible === false` or `document.visibilityState === "hidden"` and catches up at once when shown; emits `taskStarted` and `taskFinished` once on mount; `loading`, `error`, `ended` and `empty` (`t("clock.empty")`) states; no `zones` shows the device's own zone
    - `src/kit/types.ts`: `KitPieceProps` gains optional `visible` (default `true`) and `locale` (default `"en-GB"`)
    - `src/kit/index.ts`: `KIT_PIECES.clock = Clock`; `src/kit/fixtures.ts`: `GALLERY_BLOCKS.clock` (Montevideo, New York, Tokyo) and `GALLERY_RECORDS.clock = []`
    - Add `clock.zone` and `clock.empty` to both catalogs
    - _Requirements: 6.1, 6.2, 6.5, 7.1_

  - [x] 15.2 Pass visibility and locale through the renderer
    - `src/shell/renderer/GenomeRenderer.tsx`: new optional `visible` prop, passed to every piece together with `locale("clock")`
    - `src/shell/desktop/ProfileDesktop.tsx`: pass `visible={win.state !== "minimized"}`
    - _Requirements: 6.2, 6.5_

  - [x] 15.3 Add the clock to the birth, mutation and piece prompts
    - `src/pages/api/_birth/kit-pieces.ts`: "The kit has nine pieces" and the design's `clock` line (shared by both Fixed_Prompts)
    - `src/pages/api/_birth/prompt.ts`: "one of the eight kit pieces" becomes "one of the kit pieces" (twice), the composition-guide line for clocks, and clocks in "Requests that work well"
    - `src/pages/api/_birth/model-output-schema.ts`: `APP_TYPES` gains `"clock"`; `src/pages/api/_birth/birth-templates.ts` gains the `clock` template (one `clock` block, Montevideo and New York, title "World clock")
    - `src/pages/api/_piece/piece-prompt.ts`: "the eight kit pieces" becomes "the kit pieces"
    - Recorded birth and mutation caches stay valid
    - _Requirements: 6.4, 6.6_

  - [x] 15.4 Document the clock in the open genome standard
    - `.kiro/steering/genome-format.md`: `clock` joins the list of kit pieces with its props
    - `powers/clayos-genome/skills/write-app-genome/SKILL.md` and its `references/`: the clock piece and its props
    - _Requirements: 6.4_

  - [x] 15.5 Write example tests for the Clock_Piece
    - `src/kit/clock/Clock.test.tsx` (new): with fake timers, updates on the minute, or on the second with `showSeconds`; no updates while `visible` is false; catches up when shown; labels and accessible names; `taskStarted` and `taskFinished` once
    - `src/shell/renderer/GenomeRenderer.test.tsx` (extended): renders a clock block and passes `visible`
    - `src/pages/api/_birth/helpers.test.ts` (extended): both Fixed_Prompts contain the clock line through `KIT_PIECES`, and the `clock` template validates
    - `src/kit/gallery.prop.test.ts` or `src/kit/index.test.ts` (extended): the kit gallery includes `clock` in every state
    - _Requirements: 6.1, 6.2, 6.4, 6.5_

- [x] 16. Checkpoint - Clock_Piece
  - `npm test`, `npm run validate` and `npm run build` all exit 0; Property 4 runs 200 cases; the genome round-trip and block-type properties pass with `clock` included; every recorded cache validates.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 1.2, 1.3_

- [x] 17. Strings, accessibility and visual rules
  - [x] 17.1 Audit the new strings and controls
    - Every key of the design's Requirement 7 table is in `src/i18n/en.json` and `src/i18n/es.json` with the same placeholders, in the voice of `.kiro/steering/voice.md`
    - Every new control (Desktop_Icon, minimize button, WindowMenu item, Top_Bar search, Launcher results, Wallpaper editors) is a native `<button>`, `<select>` or `role="option"` with an accessible name, the global `:focus-visible` outline and a 44px target; new UI uses only theme tokens; no rule touches `cursor`
    - Fix anything found in the files of tasks 2 to 15
    - _Requirements: 7.1, 7.2, 7.3_

  - [x] 17.2 Write example tests for the strings and accessibility rules
    - `src/i18n/catalogs.prop.test.ts` passes over the new keys unchanged
    - `src/i18n/index.test.ts` (extended): `catalogDrift` reports nothing for the real catalogs
    - `npm run validate` reports no custom cursor in `src/`
    - _Requirements: 7.1, 7.3_

- [x] 18. Write the README section "The desktop"
  - `README.md`: Desktop_Icons (drag to arrange, double-click or tap to open, arrows and Enter), window controls (minimize, double-press the title or "…" to maximize, drag from maximized), the Launcher ("+" tile, Cmd+K / Ctrl+K, the Top_Bar search; look requests go to Visual DNA), wallpapers (the Visual DNA tile, or ask "a forest at night wallpaper") and the clock ("a clock for Montevideo and New York")
  - `scripts/docs.test.ts` (extended): the README names the desktop icons, the window controls, the Launcher with Cmd+K / Ctrl+K, wallpapers and the clock
  - _Requirements: 4.6, 8.1_

- [x] 19. Extend the Demo_Keeper checks
  - `.kiro/agents/demo-keeper.md`: three checks after the existing ones: `npm test -- src/shell/desktop/Desktop.icons.test.tsx` passes (one Desktop_Icon per Dock user app, none for system apps); `npm test -- src/shell/desktop/Desktop.tour.test.tsx` passes, including "Ask for an app opens the Launcher with the field focused"; `wallpaperLegibility(DEFAULT_VISUAL_GENOME)` is `bare` (covered by `src/core/visual/wallpaper.test.ts`) and `npm run validate` reports no `ink/wallpaper` failure
  - The existing visual-cache check reads "accepted by Visual_Acceptance, including the wallpaper check"
  - _Requirements: 8.2_

- [x] 20. Final checkpoint - Demo_Keeper and clean build
  - Run the Demo_Keeper and fix every FAIL until all its checks pass; then `npm test`, `npm run validate` and `npm run build` all exit 0 with no environment variables set (no `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` or `ANTHROPIC_FALLBACK_MODEL`).
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.2, 1.3, 8.2, 8.3_

- [x] 21. Redesign the Launcher as one panel (a user test on the live site found it ugly)
  - [x] 21.1 Make the Launcher one Spotlight-style card
    - Problems seen on the live site: two focus rings at once (the global `:focus-visible` outline on the input inside the form's `focus-within` outline), the field still looks like the old 64px pill, the Suggestion_Chips wrap into a centered pyramid floating on the wallpaper with no container, the results sit in a second floating card, and the judge tour and notifications stay undimmed above the overlay
    - `src/shell/launcher/Launcher.tsx`: the dialog is ONE card: `bg-surface`, 1px `border-border`, `rounded-window`, `shadow-(--clay-shadow-window)`, `overflow-hidden`, width `min(640px, calc(100vw - 32px))`, its top at 18vh. The overlay is `color-mix(in srgb, var(--clay-color-ink) 32%, transparent)` with `backdrop-blur-sm`, and its z-index sits above the Top_Bar, the notifications and the Judge_Tour card
    - `src/shell/request-bar/RequestBar.tsx`: add `variant?: "bar" | "launcher"` (default `"bar"` keeps today's markup); the Launcher passes `"launcher"`, which renders a field row with no pill, no border, no shadow, no outline and no chips: 56px tall, `px-4`, `gap-3`; a 20px magnifier icon (inline stroke SVG, 1.8px stroke, `text-muted`) in place of the clay dot; the input fills the row at 17px; the Voice_Button becomes a 36px ghost icon button (`rounded-control`, `hover:bg-accent-soft`, listening: `bg-accent text-on-accent`); "Grow it" becomes a compact 32px button (`rounded-control bg-accent text-on-accent text-[13px] px-3`) shown only while the field holds text. Enter still submits
    - One focus indicator only: the input itself draws no outline (`focus:outline-none`, `focus-visible:outline-none`), the form drops `focus-within:outline-*`, and the 1px divider under the field row turns into a 2px `accent` line while the field has focus (`focus-within`). Every other control keeps the global focus-visible ring
    - The body sits under the divider in the same card: padding 8px, `max-h-[min(60vh,480px)]`, scrolls. All rows share one style: min height 44px, `rounded-control`, `px-3`, `gap-3`, a 28px square leading badge, the label at 15px `text-ink`, active row `bg-accent-soft`
      - Empty field: a section label (Geist Mono 12px, uppercase, `tracking-[0.06em]`, `text-muted`, `px-3 pt-2 pb-1`) "Suggestions", then one row per Suggestion_Chip (the same keys, including the piece suggestion when `PIECE_DEMO_READY`, sending the same English request with `source: "suggestion"`) with a `bg-accent-soft text-accent` badge holding a small seed icon. When the person has apps, a second section "Apps" lists up to 6 in Dock_Order, each with the app's two-letter serif monogram badge (as on its Dock tile); choosing one opens it
      - Typed field: today's results as the same rows: apps with the monogram badge, unborn species with a dashed `border-fossil` badge and `text-muted italic`, and the grow or look action with an accent badge (seed icon for grow, palette icon for look); section labels "Apps" and "Unborn species" only when that section has rows
      - Looking and the Ask_Outcome show inside the body as a row-sized block, never as separate floating cards
    - Keyboard: Arrow keys move through every row of the body, suggestions and apps included when the field is empty; Enter activates the active row, or submits the field when no row is active; Escape closes and returns focus (unchanged)
    - Footer on wide screens with a fine pointer only (hidden under 640px and under `pointer: coarse`): 36px, top border, `px-4`, Geist Mono 12px `text-muted`, right-aligned hints "↑↓ move · ↵ open · esc close" with each key glyph in a small keycap (`rounded-[4px] border border-border px-1`)
    - Under 640px the same card is the bottom sheet: rounded top corners only, field row first, body scrolls, no footer, bottom padding `env(safe-area-inset-bottom)`
    - Motion: the card fades in and scales from 0.98 over 160ms (CSS transition is fine); under `prefers-reduced-motion` it only fades
    - New strings in `src/i18n/en.json` and `src/i18n/es.json` together: `launcher.section.suggestions` ("Suggestions" / "Sugerencias"), `launcher.section.apps` ("Apps" / "Apps"), `launcher.section.unborn` ("Unborn species" / "Especies no nacidas"), `launcher.hint.move` ("move" / "moverse"), `launcher.hint.open` ("open" / "abrir"), `launcher.hint.close` ("close" / "cerrar")
    - Only theme tokens; every text pair passes AA on `surface` and on `accent-soft` in arcilla-viva, dusk and library; never a custom cursor
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.7, 7.3_
  - [x] 21.2 Update the tests to the new Launcher
    - `src/shell/launcher/Launcher.test.tsx`, the RequestBar tests, `src/shell/desktop/Desktop.tour.test.tsx` and the i18n catalog tests: the field has focus on open; the input carries no outline class and the form no `focus-within:outline` class; with an empty field the suggestions are `role="option"` rows inside the listbox (not chip buttons) and Arrow keys reach them; Enter on a suggestion row sends its English request with `source: "suggestion"`; typing still lists apps, unborn species and the action; Escape closes and returns focus; the "bar" variant of RequestBar still renders its chips
    - _Requirements: 4.2, 4.3, 4.4, 4.5_
  - [x] 21.3 Checkpoint - Launcher panel
    - `npm test`, `npm run validate` and `npm run build` all exit 0 with no environment variables set.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 4.3, 8.3_

- [x] 22. Remove the second focus ring in the Launcher field
  - [x] 22.1 Move the global focus ring into the base layer
    - On the live site the Launcher field still draws a 2px accent rectangle around the input, inside the card and above the accent divider. The global `:focus-visible` rule in `src/styles/global.css` is unlayered, so it beats the input's `focus-visible:outline-none` utility: Tailwind utilities live in a cascade layer, and unlayered styles always win over layered ones
    - Wrap that rule in `@layer base { … }` so a utility can override it; nothing else changes. The Launcher input is the only `outline-none` in `src/`, so every other control keeps the ring
    - Add a small test that reads `src/styles/global.css` and checks that the `:focus-visible` rule sits inside `@layer base`
    - _Requirements: 4.2, 7.3_
  - [x] 22.2 Checkpoint - one focus indicator
    - `npm test`, `npm run validate` and `npm run build` all exit 0 with no environment variables set.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 8.3_

- [x] 23. Fix what a full QA pass of the live site found in the demo-video path
  - A QA pass on submission day walked every demo-video shot on the live site (Playwright, 1440x900, 1280x800 and 390x844, English and Spanish, day and night). No page errors and no failed API calls; the findings below are layout and wording problems a judge would see. Keep every change small and local; do not refactor
  - [x] 23.1 Keep the title bar's title and buttons inside the window
    - Seen: at the default 560px width the generation label "Gen 1 · born 7 days ago · Simulated week" is `shrink-0`, so the title `<span>` shrinks to 0px and the Close button lands at x 571–615 inside a 560px window with `overflow-hidden` (invisible, not clickable); in Spanish Minimize is half clipped too
    - `src/shell/desktop/TitleBar.tsx`: the title gets `min-w-[6rem] flex-1 truncate`; the generation label goes from `shrink-0` to `min-w-0 shrink truncate` (font classes unchanged); `src/shell/evolution/MutateNowButton.tsx`: `shrink-0` becomes `shrink-0 max-w-[9rem]`, and its text span hides under 700px of window width so it becomes icon-only
    - Expected: the title is always readable and Minimize and Close always sit inside the window, in English and Spanish
    - _Requirements: 3.1, 7.3_
  - [x] 23.2 Stop the judge tour card covering icons and new windows
    - Seen: `JudgeTourCard` is `absolute top-3 left-3 w-[340px] z-[9000]`, exactly over the Desktop_Icon column and where windows spawn, so on first load the icons are hidden and Settings, the Lab or a new app open with their title bar under the card
    - `src/shell/judge-tour/JudgeTourCard.tsx`: from 640px up, anchor it bottom-right above the Dock (`min-[640px]:top-auto min-[640px]:bottom-[104px] min-[640px]:left-auto min-[640px]:right-4`); the phone placement is unchanged
    - _Requirements: 2.1, 4.6_
  - [x] 23.3 Open new windows to the right of the icon column
    - Seen: the cascade origin is x=32 (`src/shell/desktop/window-manager.ts`, `const x = latest ? latest.x + CASCADE : CASCADE;`) while Desktop_Icons sit at x≈16–112, so a newborn app hides its own new icon and icons behind a window can't be double-clicked
    - Add `export const ICON_COLUMN = 120;` and start the cascade at `ICON_COLUMN` on wide work areas (keep 0 under the existing narrow breakpoint); update `src/shell/desktop/window-manager.test.ts` and any property bounds that assumed x=32
    - _Requirements: 2.1, 3.1_
  - [x] 23.4 Make the simulated week show its extinction where the presenter looks
    - Seen: in the Evolution lab's "Simulated week" panel, Play keeps the family picker on 7-Minute Workout (no extinction), so "Dev News went extinct" only shows in the event log further down
    - `src/shell/evolution-lab/EvolutionLab.tsx` (and `src/shell/time-slider/TimeSlider.tsx` if the panel owns Play): when Play is pressed, select the family that has the extinction event in `src/demo/week/simulated-week.json` (Dev News) and scroll the panel into view; do not change the desktop or Dock during playback
    - _Requirements: 1.3_
  - [x] 23.5 Spanish fixes that a judge sees in the language shot
    - `src/i18n/es.json` `lab.counts`: `"{alive} {alive:viva|vivas} · {fossils} {fossils:fósil|fósiles} · {unborn} {unborn:no nacida|no nacidas}"` (it reads "1 vivas" today)
    - `evolution.survived.steps` in both catalogs: `"This version survived: {survivor} {survivor:step|steps} instead of {other}."` / `"… {survivor} {survivor:paso|pasos} …"` (it reads "1 steps" today)
    - The three shipped looks (arcilla-viva, dusk, library) show their English `name` and `reason` in Visual DNA under Español: add `visual.shipped.<id>.name` and `visual.shipped.<id>.reason` to both catalogs and have `src/shell/visual-dna/visual-dna-model.ts` use them for those ids
    - Leave recorded demo data (app titles, stored verdicts) as it is
    - _Requirements: 7.1_
  - [x] 23.6 Checkpoint - demo path fixes
    - `npm test`, `npm run validate` and `npm run build` all exit 0 with no environment variables set.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 8.3_

- [x] 24. Polish what the QA pass found around the demo path
  - [x] 24.1 Windows and their menu
    - `src/shell/desktop/ProfileDesktop.tsx` (the `<WindowMenu …>` around line 1380): pass `windowState={win.state}` and `onToggleMaximize={() => dispatch({ type: "toggleMaximize", id: win.id })}` so the "…" menu shows Maximize / Restore (WindowMenu already draws the item)
    - `src/shell/desktop/window-manager.ts`: the default height becomes `Math.min(640, workArea.height - 2 * EDGE_MARGIN)` computed when a window opens (newborn apps cut their list, the sketch pad's buttons and the timer chart at 480px); on narrow work areas open every window full height; open the Evolution lab with `fullHeight: true` like Visual DNA; update the geometry tests and property bounds that assumed 480
    - `src/shell/notifications/NotificationCenter.tsx`: start the notice column at `top-[60px]` so it never covers a maximized window's Minimize and Close
    - _Requirements: 3.1, 3.2_
  - [x] 24.2 Evolution lab wording and selection
    - `src/shell/evolution-lab/lab-model.ts`: when either side of the selected trial has `taskCount === 0`, show only the "Why it survived" sentence, without the "Steps to finish 2 → 0", "4.6 sec → 0 sec" and "Measured over 0 uses" rows
    - A hybrid's card lists both parents (look them up in all specimens, not only the same family) with `lab.card.parents`; `hybrid.request` becomes `"A mix of “{a}” and “{b}”"` / `"Una mezcla de “{a}” y “{b}”"`; the hybrid notice joins its last list item with " and " / " y " (`src/core/evolution/hybrid-text.ts`)
    - After "Let it be born" in Cross two species, the Lab selects the hybrid's family and the hybrid
    - `src/shell/evolution/TrialMeter.tsx`: show medians under 10 seconds with one decimal; dismiss the Early Result card when the Evolution lab, Visual DNA or Settings opens
    - _Requirements: 1.3, 7.1_
  - [x] 24.3 Visual DNA, Launcher and sketch pad
    - `src/shell/visual-dna/VisualDnaWindow.tsx`: render "Ask for a mutation" above the generations list in both layouts; `src/shell/visual-dna/AskMutation.tsx`: the input gets `min-w-0 flex-1` so its placeholder isn't clipped
    - `src/shell/launcher/Launcher.tsx`: while a birth or look request is pending, hide the Suggestions and Apps sections and show the request text with a "Growing…" / "Looking for a new look…" row, so an 8–15 s live answer doesn't look stuck
    - `src/shell/pieces/grow-piece.ts`: when "Try growing it" succeeds, also close the window that holds the "I can't grow that one yet" card; `src/shell/pieces/piece-bootstrap.ts`: inject a style so pieces use the theme's UI and display stacks (`:root{font-family:var(--clay-font-ui, system-ui)} h1,h2,h3{font-family:var(--clay-font-display, Georgia, serif);font-weight:400}`), never loading fonts from the network
    - `src/shell/topbar/TopBar.tsx`: when the environment's `since` is more than 24 hours old (the demo seed says "Night since 9:00" at 0:46), show the session start instead
    - _Requirements: 4.4, 5.6, 7.1_
  - [x] 24.4 Phone width and small fixes
    - Under 480px: Dock tiles 44px with a 6px gap so the Settings tile isn't cut off (`src/shell/dock/Dock.tsx`, `AppTile.tsx`); the environment chip hides its "since" text and the Top_Bar hides the date, so nothing wraps
    - `src/pages/index.astro`: `.foot` gets `align-items: center` ("MIT licensed" sits 10px above "Source on GitHub")
    - `/os/kit` gets `<link rel="icon" href="/icon.svg" type="image/svg+xml">` (it 404s on /favicon.ico today)
    - The Visual DNA live preview `div` with `aria-label` gets `role="group"` (axe `aria-prohibited-attr`)
    - _Requirements: 4.7, 7.2_
  - [x] 24.5 Checkpoint - polish
    - `npm test`, `npm run validate` and `npm run build` all exit 0 with no environment variables set.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 8.3_

- [x] 25. Talk with ClayOS in the Launcher (a user test asked to talk with the AI, not only ask for apps)
  - Today the Launcher only grows apps and changes looks. Add a small conversation mode: a question gets a short answer right in the Launcher card, and any answer can become an app. Keep it small; no new window, no persistence
  - [x] 25.1 Add the `/api/chat` route
    - `src/pages/api/chat.ts` + `src/pages/api/_chat/handle-chat.ts`, wired exactly like `src/pages/api/visual.ts` / `_visual/handle-visual.ts` (same `readServerEnv`, `createAnthropicAdapter`, `instanceUsage` rate limits and daily caps, demo ceiling, `consoleSink`, method-not-allowed `ALL`)
    - Request (Zod): `{ profileId, lang: "en" | "es", messages: [{ role: "user" | "assistant", content }] }`, 1 to 8 messages, each content trimmed 1 to 1,000 characters, the last one from the user
    - Model call: per-call `timeoutMs: 20_000`, `maxTokens: 700`; system prompt: ClayOS is an operating system made of clay that molds itself to the person; answer in the person's language (`lang`), warmly and briefly (at most about 120 words), plain text with no markdown headings; when the person describes a need an app could serve, end with one short sentence suggesting they make it an app; never claim to have done something on the device
    - Response: `{ reply: string, suggestApp: boolean }` (`suggestApp` true when the reply suggests an app); typed errors reuse the existing `TypedError` shape and codes (no key or cache-only mode → a friendly "can't talk right now" code; caps reached → the existing cap codes)
    - Never log message content, only lengths
    - _Requirements: 4.3_
  - [x] 25.2 Add the client and the Launcher conversation
    - `src/ai/chat-client.ts` like `visual-client.ts` (POST `/api/chat`, 30 s timeout, returns reply or typed error)
    - `src/shell/launcher/launcher-model.ts`: when the field holds text, the action rows are "Ask ClayOS: “{text}”" and "Grow “{text}” as a new app" (or the look action when look intent wins). A pure `detectChatIntent(text, lang)` puts "Ask" first when the text ends with "?" or starts with a question or conversation word (en: what, why, how, who, when, where, which, can, could, should, is, are, do, does, explain, tell me, help me; es: qué, por qué, cómo, quién, cuándo, dónde, cuál, puedo, podés, deberías, es, son, explicame, contame, ayudame, hola), otherwise "Grow" stays first. Enter activates the first action row when no row is active. Suggestion rows keep going to birth
    - `src/shell/launcher/Launcher.tsx`: choosing Ask switches the card body to a conversation: the person's message (right-aligned, `bg-accent-soft`), then "Thinking…" and the reply (left-aligned, `bg-field`, 15px, `whitespace-pre-wrap`), up to the last 8 messages, scrolled to the newest; the field stays focused for a follow-up, which continues the same conversation (kept only in component state, gone when the Launcher closes). Under each reply, a small "Make it an app" button sends the person's last message to the existing birth handler (`source: "typed"`) and closes the Launcher. Errors show as a reply-sized line in ClayOS's voice with Retry. Same row styles, tokens and focus rules as the rest of the card
    - New strings in both catalogs: `launcher.ask` ("Ask ClayOS: “{text}”" / "Preguntarle a ClayOS: “{text}”"), `launcher.thinking` ("Thinking…" / "Pensando…"), `launcher.make-app` ("Make it an app" / "Hacelo una app"), `launcher.chat.error` ("I can't talk right now. Try again in a moment." / "Ahora no puedo conversar. Probá de nuevo en un momento."), `launcher.chat.retry` ("Retry" / "Reintentar"), `launcher.section.conversation` ("Conversation" / "Conversación")
    - _Requirements: 4.3, 4.4, 7.1_
  - [x] 25.3 Tests and README
    - `handle-chat.test.ts` with the existing `FakeAiProvider`: valid request → reply; invalid body → 400; no key → typed error; caps respected; message content never logged
    - `launcher-model.test.ts`: `detectChatIntent` for the listed words in both languages and for plain app requests ("a tracker for my daily water" stays Grow)
    - `Launcher.test.tsx`: Ask shows the person's message and the reply from a stubbed client, a follow-up keeps the thread, "Make it an app" calls the birth handler with the last message
    - README "The Launcher": one sentence that you can also ask ClayOS a question and turn an answer into an app
    - _Requirements: 4.3, 8.1_
  - [x] 25.4 Checkpoint - conversation
    - `npm test`, `npm run validate` and `npm run build` all exit 0 with no environment variables set.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 8.3_

- [x] 26. Make the dark looks real (a user test found dark mode reuses the light shadows)
  - [x] 26.1 Shadows and veils from a dark base, and a dark tone flag
    - Seen: `--clay-shadow-window` in `src/styles/global.css` is `color-mix(in srgb, var(--clay-color-ink) 28%, transparent)`, so in a dark look (light ink) every window, card, menu and the Dock cast a LIGHT glow; the Launcher overlay (`src/shell/launcher/Launcher.tsx`, `color-mix(in_srgb,var(--clay-color-ink)_32%,transparent)`) turns into a light veil the same way
    - Add `--clay-shadow-color: color-mix(in oklab, var(--clay-color-ground) 25%, black)` and build `--clay-shadow-window` from it (`0 24px 48px -24px color-mix(in srgb, var(--clay-shadow-color) 40%, transparent), 0 2px 6px color-mix(in srgb, var(--clay-shadow-color) 12%, transparent)`); the Launcher overlay uses `--clay-shadow-color` at 45%
    - `src/shell/theme/theme-applier.ts`: set `data-tone="dark"` on the root when the ground's relative luminance is below 0.2 (else `light`); under `[data-tone="dark"]` make shadows deeper (alpha 60% / 30%) and give windows, cards, menus, notices and the Dock a 1px inner top highlight (`inset 0 1px 0 color-mix(in srgb, white 7%, transparent)`) so surfaces separate from the ground like macOS dark mode
    - Check every `shadow-(--clay-shadow-window)` user still reads well in arcilla-viva, dusk and library; tests for the tone flag in `theme-applier.test.ts`
    - _Requirements: 7.3_
  - [x] 26.2 Checkpoint - dark looks
    - `npm test`, `npm run validate` and `npm run build` all exit 0 with no environment variables set.
    - _Requirements: 8.3_

- [x] 27. Let the AI build any app by itself (a user test asked for a browser and a code editor, and wants the AI to make them, not predefined pieces)
  - No new kit piece. The model writes these apps itself through the existing model-written piece path (`/api/piece`, sandboxed iframe); this task removes the extra step and lets pieces show web pages
  - [x] 27.1 Grow straight from a request
    - When a birth answers "not yet" (the kit can't build it) for a typed or spoken request, start growing a model-written piece for that same request right away (the same path "Try growing it" uses), in a window titled with the request and a "Growing it…" state, instead of showing the "I can't grow that one yet" card first. The not-yet card (and saving the idea as unborn) stays for when growing fails, times out or the daily caps are reached. The demo profile's recorded sketch pad flow keeps working from cache
    - _Requirements: 4.3_
  - [x] 27.2 Let pieces embed web pages and design freely
    - `PIECE_CSP` gains `frame-src https:` and nothing else (no connect, fetch, image or script from the network); the piece iframe sandbox gains `allow-popups` so an "Open in a new tab" link works; update `piece-frame.test.ts` and the piece security property tests to the new policy
    - `src/pages/api/_piece/piece-prompt.ts`: a piece may show web pages with a nested `<iframe src="https://…">` (for example a browser with an address field, Back and Forward over its own history list, and words searched at `https://en.wikipedia.org/w/index.php?search=…`), and must then show "Some sites don't allow being opened inside another app" with an "Open in a new tab" link; a piece may run code the person writes (for example a JavaScript editor with a Run button and an output pane), only inside the piece; use the theme CSS variables but compose a layout that fits the app instead of a generic list or card stack
    - _Requirements: 4.3, 7.3_
  - [x] 27.3 Checkpoint - grow by itself
    - `npm test`, `npm run validate` and `npm run build` all exit 0 with no environment variables set.
    - _Requirements: 8.3_

- [x] 28. Adapt the OS to a person's needs from words (a user test asked for an accessibility demo)
  - Today `type.scale`, `shape.density`, `motion.style` and `motion.durationMs` exist in the visual genome but the theme never applies them, so asking for "bigger, easier to tap" changes nothing a person can feel. Keep it lean: this is for a demo today
  - [x] 28.1 Apply the size, density and motion genes
    - `src/shell/theme/theme-applier.ts`: write `--clay-scale` from `type.scale` (clamped 0.9–1.5) and set the root `font-size` to `calc(16px * var(--clay-scale))`; write `--clay-target` (44px at normal density, 52px at "comfortable", 60px at "spacious") and `data-motion="reduced"` when `motion.style` is reduced or `motion.durationMs` is 0
    - Use `--clay-target` for the minimum size of the Dock tiles, title bar buttons, Launcher rows, desktop icons and kit buttons (a `min-h-[var(--clay-target)] min-w-[var(--clay-target)]` utility or a small class); text classes that use px for the main UI text (15px rows, 13px labels) switch to rem equivalents so they follow the scale; under `data-motion="reduced"` window and Launcher transitions become fades only
    - _Requirements: 7.2, 7.3_
  - [x] 28.2 Route needs to Visual DNA and teach the visual prompt
    - `src/core/visual/look-intent.ts`: strong look cues for needs in both languages: "bigger", "larger text", "hard to read", "can't see well", "low vision", "my hands", "tremor", "hard to tap", "hard to click", "easier to tap", "dyslexia", "can't hear", "deaf", "less motion", "motion sickness" / "más grande", "letra más grande", "me cuesta leer", "no veo bien", "baja visión", "mis manos", "temblor", "me cuesta tocar", "dislexia", "no escucho", "sordo", "menos movimiento", "me mareo"
    - `src/pages/api/_visual/prompt.ts`: an "Adapting to a person" section that explains what each gene does for a person (`type.scale` sizes text and targets, `shape.density` spaces controls, `motion.*` calms movement, `type.ui` can be a highly legible face such as "Atkinson Hyperlegible", colors can go well past AA) and lets the model decide which genes and values fit the need the person describes; no fixed recipes per condition; the reason sentence names the need in the person's words, warmly
    - Tests: look-intent examples in both languages route to look; theme-applier writes `--clay-scale`, `--clay-target` and `data-motion`
    - _Requirements: 5.6, 7.2_
  - [x] 28.3 Checkpoint - adaptation
    - `npm test`, `npm run validate` and `npm run build` all exit 0 with no environment variables set.
    - _Requirements: 8.3_

## Notes

- Every task is required, tests included, matching Specs 4 to 8: no task carries the optional `*` marker.
- Testing budget: exactly the four design properties (task 1.2 for Property 1, 4.2 for Property 2, 10.4 for Property 3 and 14.3 for Property 4), each with `{ numRuns: 200 }` and the property tag, placed next to the code it tests, plus the example tests from the design's Testing Strategy. No other property tests.
- Build order: each requirement ends with a checkpoint (tasks 3, 6, 9, 13, 16) before the next one starts, so the work can stop after any of them with a working app.
- Done by hand, outside this plan: the pointer and double-press checks on real devices in Chrome (desktop and Android) and Safari (macOS and iOS) listed under "Manual checks" in the design, before the final checkpoint; and deploying (the Vercel project redeploys on push).
- Boundaries: `src/core/visual/look-intent.ts`, `src/core/visual/wallpaper.ts` and `src/core/genome/time-zones.ts` import only `zod`, `src/core/` and `src/i18n` types; `src/shell/desktop/icon-layout.ts`, `src/shell/desktop/double-press.ts` and `src/shell/launcher/launcher-model.ts` stay pure and DOM-free like the window-manager reducer.
- Hooks: `tests-after-task` runs `npm test` after every task, and `validate-genomes` runs `npm run validate` on saves under `src/demo/`, which covers the shipped looks in task 12.1 and the week re-run in task 12.5.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.1", "2.2"] },
    { "id": 2, "tasks": ["2.3"] },
    { "id": 3, "tasks": ["2.4"] },
    { "id": 4, "tasks": ["2.5"] },
    { "id": 5, "tasks": ["2.6"] },
    { "id": 6, "tasks": ["3"] },
    { "id": 7, "tasks": ["4.1"] },
    { "id": 8, "tasks": ["4.2", "4.3", "5.1"] },
    { "id": 9, "tasks": ["5.2"] },
    { "id": 10, "tasks": ["5.3"] },
    { "id": 11, "tasks": ["5.4"] },
    { "id": 12, "tasks": ["5.5"] },
    { "id": 13, "tasks": ["6"] },
    { "id": 14, "tasks": ["7.1", "8.1", "8.2"] },
    { "id": 15, "tasks": ["7.2"] },
    { "id": 16, "tasks": ["7.3", "8.3"] },
    { "id": 17, "tasks": ["8.4"] },
    { "id": 18, "tasks": ["8.5"] },
    { "id": 19, "tasks": ["8.6"] },
    { "id": 20, "tasks": ["8.7"] },
    { "id": 21, "tasks": ["9"] },
    { "id": 22, "tasks": ["10.1"] },
    { "id": 23, "tasks": ["10.2"] },
    { "id": 24, "tasks": ["10.3"] },
    { "id": 25, "tasks": ["10.4", "10.5", "11.1"] },
    { "id": 26, "tasks": ["11.2", "12.1", "12.3"] },
    { "id": 27, "tasks": ["11.3", "12.2"] },
    { "id": 28, "tasks": ["12.4"] },
    { "id": 29, "tasks": ["12.5"] },
    { "id": 30, "tasks": ["13"] },
    { "id": 31, "tasks": ["14.1"] },
    { "id": 32, "tasks": ["14.2", "14.4"] },
    { "id": 33, "tasks": ["14.3", "15.1"] },
    { "id": 34, "tasks": ["15.2", "15.3", "15.4"] },
    { "id": 35, "tasks": ["15.5"] },
    { "id": 36, "tasks": ["16"] },
    { "id": 37, "tasks": ["17.1"] },
    { "id": 38, "tasks": ["17.2"] },
    { "id": 39, "tasks": ["18", "19"] },
    { "id": 40, "tasks": ["20"] },
    { "id": 41, "tasks": ["21.1"] },
    { "id": 42, "tasks": ["21.2"] },
    { "id": 43, "tasks": ["21.3"] },
    { "id": 44, "tasks": ["22.1"] },
    { "id": 45, "tasks": ["22.2"] },
    { "id": 46, "tasks": ["23.1"] },
    { "id": 47, "tasks": ["23.2"] },
    { "id": 48, "tasks": ["23.3"] },
    { "id": 49, "tasks": ["23.4"] },
    { "id": 50, "tasks": ["23.5"] },
    { "id": 51, "tasks": ["23.6"] },
    { "id": 52, "tasks": ["24.1"] },
    { "id": 53, "tasks": ["24.2"] },
    { "id": 54, "tasks": ["24.3"] },
    { "id": 55, "tasks": ["24.4"] },
    { "id": 56, "tasks": ["24.5"] },
    { "id": 57, "tasks": ["25.1"] },
    { "id": 58, "tasks": ["25.2"] },
    { "id": 59, "tasks": ["25.3"] },
    { "id": 60, "tasks": ["25.4"] },
    { "id": 61, "tasks": ["26.1"] },
    { "id": 62, "tasks": ["26.2"] },
    { "id": 63, "tasks": ["28.1"] },
    { "id": 64, "tasks": ["28.2"] },
    { "id": 65, "tasks": ["28.3"] },
    { "id": 66, "tasks": ["27.1"] },
    { "id": 67, "tasks": ["27.2"] },
    { "id": 68, "tasks": ["27.3"] }
  ]
}
```

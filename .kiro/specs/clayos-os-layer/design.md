# Design Document: ClayOS OS layer (Spec 9)

## Overview

Spec 9 adds the layer that makes ClayOS read as an operating system: Desktop_Icons for every user app, minimize and maximize with drag that works for mouse, touch and pen, a Launcher in place of the always-visible Request_Bar, a wallpaper that is part of the Visual_Genome, and a ninth Kit_Piece, `clock`.

Everything here is additive. Existing genomes, the recorded caches (`src/demo/cache/**`), the demo genomes (`src/demo/genomes/`), the Simulated_Week and the shipped looks in `genomes/visual/` keep validating unchanged. New genome fields are optional with defaults, and no endpoint changes shape.

The build follows Requirement 1: Requirements 2, 3, 4, 5 and 6 are built in that order, and after each one `npm test`, `npm run validate` and `npm run build` exit 0 before the next starts. Requirements 7 and 8 apply to every step and finish at the final checkpoint.

### Research notes

- **Gradient interpolation.** Without an explicit color space, CSS gradients between legacy colors (hex, `rgb()`) interpolate in sRGB ([MDN, `<color-interpolation-method>`](https://developer.mozilla.org/docs/Web/CSS/color-interpolation-method)). The wallpaper CSS names it anyway (`linear-gradient(160deg in srgb, …)`), so the contrast model in `src/core/visual/wallpaper.ts` and what the browser paints agree by construction. A browser that does not know the `in srgb` syntax drops the declaration and shows the base color, which the model also covers.
- **Pointer capture.** `Element.setPointerCapture()` sends every later event of that pointer to the capturing element until release or `lostpointercapture` ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture)). On touch screens the browser only hands the gesture to the page when the element has `touch-action: none`; without it the capture is cancelled after a few pixels and scrolling or zoom takes over. The TitleBar already has `touch-none`; Desktop_Icons get it too.
- **Double tap.** iOS Safari does not reliably fire `dblclick` for a double tap, and a quick double tap can still trigger zoom ([Apple Developer Forums](https://developer.apple.com/forums/thread/103975)). ClayOS detects a double press itself from two `pointerup` events (`isDoublePress`, below), the same code for mouse, touch and pen, and ignores the native `dblclick`.
- **Time zones.** `new Intl.DateTimeFormat(locale, { timeZone })` throws `RangeError` for an unknown zone and accepts names case-insensitively (`"america/new_york"` resolves to `America/New_York`). `Intl.supportedValuesOf("timeZone")` lists the canonical zones (418 in Node 24) but leaves out `"UTC"`. Hour parts can come back as `"24"` at midnight in some engines even with `hourCycle: "h23"`; `src/core/visual/look-detector.ts` already handles that with `% 24`, and the clock does the same.
- **Measured contrast of the shipped wallpapers** (ink over a 257-step gradient with the pattern composited at its stacked opacity, 8-bit rounding): Arcilla viva 12.1:1, Dusk 8.0:1, Library 7.8:1. `muted` text over the same wallpapers falls to 4.0:1 in Arcilla viva, so the design keeps `muted` text off the wallpaper (decision 4).

Content was rephrased for compliance with licensing restrictions.

### Design decisions

These decisions fill gaps the requirements leave open. Each one can change on review.

1. **Wallpaper colors are palette tokens or hex.** `wallpaper.from` and `wallpaper.to` hold either a Visual DNA color token name (`"ground"`, `"accentSoft"`, …) or a `#RRGGBB` string. The shipped looks use tokens, so a cached look such as "make it feel like a library at night" (recorded before wallpapers existed; it changes only colors) gives a dark wallpaper that matches the dark palette instead of leaving a light clay gradient behind a dark UI. This follows the App accent rule in `genome-format.md` (a palette token, never a raw color), and still lets the model or the person pick an exact color.
2. **No wallpaper means the old look.** A Visual_Genome without `wallpaper` reads as `kind: "none"`, which draws plain `colors.ground`, exactly what every look draws today. Its wallpaper check is the existing `ink`/`ground` pair, so no stored look can start failing.
3. **One contrast model, CSS-only drawing.** `src/core/visual/wallpaper.ts` produces both the CSS (gradients and patterns, never an image or a data URI) and the set of colors that CSS can paint, so the Acceptance_Gate checks what is drawn.
4. **Text over the wallpaper is `ink` only.** Desktop_Icon labels and the Top_Bar draw their text in `ink`. The Top_Bar's time-recovered label moves from `muted` to `ink`. The Environment_Chip already sits on `surface` and is unaffected.
5. **The plate is a fallback.** When `ink` fails over the bare wallpaper, labels and the Top_Bar get a translucent plate (`surface` at 88%). When it fails over the plate too, the look is rejected with the existing `contrast` reason, pair `["ink", "wallpaper"]`.
6. **Icon positions are per species, saved as one record.** The Icon_Layout is a single record (`id: "layout"`) in a new Internal_Collection `desktop-icons`. One record means a sync merge (last write wins per record) can never leave two species claiming one cell. Species is the key because it survives mutations, trials and reverts (`spending-v1` and `spending-v4` share one icon).
7. **Relocations caused by a smaller screen are display-only.** When a saved cell does not exist on the current Icon_Grid, the icon is drawn in the first free cell but its saved cell is kept. A phone and a desktop share one Icon_Layout, and each keeps the arrangement that fits it. Only a new app, a drop and a removal write the layout.
8. **The Icon_Grid grows downward instead of dropping icons.** When there are more apps than cells that fit, the grid adds rows and the icon layer scrolls, so every app always has a cell.
9. **Desktop_Icons replace the First-up row.** The `FirstUpRow` (Spec 6) sat in the middle of the empty Work_Area, where icons now live. Every Featured_App already has a Desktop_Icon, so its icon carries a small "First up" mark instead, and the Dock keeps putting Featured_Apps first.
10. **Minimized windows stay mounted.** A minimized window is hidden (`hidden` and `inert`), not unmounted, so a running Timer keeps its time and a form keeps its draft. Focusing a minimized window restores it, so every existing "open" path (Dock tile, Desktop_Icon, the Judge_Tour's "Press Mutate now") also restores.
11. **Maximize lives in the WindowMenu for every window.** The WindowMenu ("…") shows on system windows too. It holds Maximize or Restore size, and app windows keep their Focused / Free choices under it. Double-pressing the TitleBar does the same.
12. **The Launcher reuses the Request_Bar.** `RequestBar` stays the field (same labels, voice, chips, caps), mounted inside the Launcher overlay. The Launcher adds results and look routing around it.
13. **`zones` is optional.** A clock with no `zones` shows the device's own zone, so the fallback template for `clock` (empty props) stays valid and "a clock" works without naming a city.
14. **A clock App_Type for birth.** `APP_TYPES` gains `"clock"` with a Birth_Template, and the composition guide names it, so "a clock that shows Montevideo and New York" has an example to adapt.

## Architecture

```mermaid
flowchart TB
  subgraph core["src/core (pure, no DOM)"]
    KT["genome/kit-types.ts<br/>KIT_TYPES + clock"]
    GS["genome/schema.ts<br/>clock props"]
    TZ["genome/time-zones.ts<br/>isTimeZoneName"]
    VS["visual/schema.ts<br/>wallpaper (optional)"]
    VG["visual/genes.ts<br/>+5 wallpaper genes, tile"]
    VB["visual/gene-bounds.ts<br/>wallpaper bounds"]
    WP["visual/wallpaper.ts<br/>resolve, legibility, CSS"]
    AC["visual/acceptance.ts<br/>+ wallpaper check"]
    LI["visual/look-intent.ts<br/>detectLookIntent"]
  end
  subgraph shellpure["src/shell (pure modules)"]
    WM["desktop/window-manager.ts<br/>Window_State actions"]
    IL["desktop/icon-layout.ts<br/>Icon_Grid, resolve, drop"]
    LM["launcher/launcher-model.ts<br/>results, routing"]
  end
  subgraph shellui["src/shell (React)"]
    PD["desktop/ProfileDesktop.tsx"]
    DI["desktop/DesktopIcons.tsx"]
    WF["desktop/WindowFrame, TitleBar, WindowMenu"]
    LA["launcher/Launcher.tsx<br/>(RequestBar inside)"]
    TB["topbar/TopBar.tsx<br/>search control, plate"]
    DK["dock/Dock.tsx<br/>minimized tiles"]
    VD["visual-dna/GeneEditor, GenesGrid"]
    TA["theme/theme-applier.ts"]
    GR["renderer/GenomeRenderer"]
  end
  subgraph kit["src/kit"]
    CL["clock/Clock.tsx + clock-face.ts"]
  end
  subgraph api["src/pages/api"]
    KP["_birth/kit-pieces.ts (KIT_PIECES)"]
    BP["_birth/prompt.ts, birth-templates.ts"]
    VP["_visual/prompt.ts"]
  end
  KT --> GS --> TZ
  VS --> VG --> VB --> WP --> AC
  PD --> WM & IL & LM & DI & WF & LA & TB & DK & GR
  LA --> LM --> LI
  LA -- "look" --> LH["visual-dna/look-host.ask"] --> AC
  LA -- "app" --> BH["birth/birth-handler"]
  TA --> WP
  GR --> CL
  KP --> BP
  VG --> VP
```

The boundaries from `structure.md` hold. `src/core/` gains only pure modules. `window-manager.ts` and `icon-layout.ts` live next to each other in `src/shell/desktop/`, pure and DOM-free like the reducer already is. The Clock_Piece renders a block and emits nothing new; it reads time only from the injected Clock. `ProfileDesktop` wires the store, the hosts and the pieces.

### Launcher routing

```mermaid
sequenceDiagram
  actor P as Person
  participant L as Launcher
  participant M as launcher-model
  participant LH as Look_Host
  participant BH as Birth handler
  P->>L: Cmd/Ctrl+K, "+" tile or Top_Bar search
  L->>L: focus the Request_Bar field
  P->>L: types "a forest-at-night wallpaper"
  L->>M: launcherResults(query, apps, unborn)
  M-->>L: matching apps, unborn species, action "look"
  P->>L: Enter
  L->>M: routeRequest(event, language)
  M-->>L: "look"
  L->>LH: ask(text)  (POST /api/visual, cache-first)
  LH-->>L: born (notification with Undo) | rejected | error
  Note over L: born closes the Launcher; rejected or error stays open with the sentence
  P->>L: "a clock for Montevideo and New York"
  L->>M: routeRequest
  M-->>L: "birth"
  L->>BH: Request_Event (typed)
  L->>L: close, return focus
```

### Window_State

```mermaid
stateDiagram-v2
  [*] --> normal: open
  normal --> maximized: toggleMaximize (Restore_Rect saved)
  maximized --> normal: toggleMaximize / restoreUnder (Restore_Rect, clamped)
  normal --> minimized: minimize
  maximized --> minimized: minimize (Restore_Rect kept)
  minimized --> normal: focus or open (no Restore_Rect)
  minimized --> maximized: focus or open (Restore_Rect present, refit)
  normal --> normal: snap / sideBySide / moveTo / resizeTo
  maximized --> normal: snap / sideBySide (Restore_Rect dropped)
  normal --> [*]: close
  maximized --> [*]: close
  minimized --> [*]: close
```

## Components and Interfaces

### Requirement 2: Desktop icons

#### `src/shell/desktop/icon-layout.ts` (new, pure)

All geometry and every placement rule. No DOM, no store, no React.

```ts
export const ICON_CELL = { width: 96, height: 104 } as const;
export const ICON_PAD = 16;

export interface IconCell { readonly col: number; readonly row: number }
/** The saved form: species → cell. */
export type IconLayout = Readonly<Record<string, IconCell>>;
export interface IconGrid { readonly cols: number; readonly rows: number; readonly fitRows: number }

/** Columns and rows that fit the Work_Area; rows grow so `count` icons always fit (decision 8). */
export function iconGrid(work: WorkArea, count: number): IconGrid;
/** Cells in placement order: columns top to bottom, from the left. */
export function cellOrder(grid: IconGrid): IconCell[];
/** Pixel origin of a cell inside the icon layer. */
export function cellOrigin(cell: IconCell): { left: number; top: number };
/** Nearest cell to a point in icon-layer coordinates, clamped into the grid. */
export function cellAt(point: { x: number; y: number }, grid: IconGrid): IconCell;

/**
 * Displayed cells for `species` (Dock_Order user apps). Pass 1 keeps every saved cell that is
 * inside the grid and not already taken by an earlier species. Pass 2 puts the rest, in order,
 * in the first free cells of `cellOrder`. Never changes `saved`.
 */
export function resolveIcons(saved: IconLayout, species: readonly string[], grid: IconGrid): Map<string, IconCell>;
/** `saved` plus the displayed cell of every species that has no saved cell (new apps). */
export function withNewIcons(saved: IconLayout, displayed: ReadonlyMap<string, IconCell>): IconLayout;
/**
 * Moves `species` to `target`; the species displayed there, if any, takes the dragged icon's
 * displayed cell. Saved entries of other species that claim either cell are dropped, so both
 * claims are unique and the swap shows exactly as dropped.
 */
export function dropIcon(saved: IconLayout, displayed: ReadonlyMap<string, IconCell>, species: string, target: IconCell): IconLayout;
/** `saved` without the species that are no longer installed. */
export function pruneIcons(saved: IconLayout, species: readonly string[]): IconLayout;
/** The icon to select from `from` with an arrow key: nearest along the axis, then across it. */
export function iconInDirection(displayed: ReadonlyMap<string, IconCell>, from: string, dir: "up" | "down" | "left" | "right"): string;
```

`iconGrid` uses `cols = max(1, floor((width − 2·ICON_PAD) / 96))`, `fitRows = max(1, floor((height − 2·ICON_PAD) / 104))` and `rows = max(fitRows, ceil(count / cols))`. With the Work_Area ending above the Dock (Requirement 3, Work_Area reserve), a 1440×900 screen fits 14 × 7 cells and a 390px phone fits 3 columns.

#### `src/shell/desktop/icon-layout-store.ts` (new)

Reads and writes the one Icon_Layout record of a Profile.

```ts
export const ICONS_COLLECTION = "desktop-icons";
export const ICON_LAYOUT_ID = "layout";
export function readIconLayout(store: DataStore, profileId: string): Promise<IconLayout>;  // invalid or missing → {}
export function writeIconLayout(store: DataStore, profileId: string, layout: IconLayout): Promise<void>;
```

Writes are queued in order, like the Look_Host's writes. A failed write keeps the layout in memory, and the next change writes the whole record again.

#### `src/shell/desktop/useIconLayout.ts` (new)

The hook `ProfileDesktop` uses. Inputs: `store`, `profileId`, the Dock_Order user-app species (`dockApps` without system tiles; the Dock never lists system apps), the Work_Area size from `state.work`, and `ready` (true once the store, the week and the saved apps have loaded). It returns `displayed`, `selected`, `select(species)`, `drop(species, point)`.

- On load it reads the record once. Until `ready`, nothing is written.
- Whenever `displayed` holds a species with no saved cell, it writes `withNewIcons` (a birth, a hybrid, a grown piece, a phone arrival).
- When a species leaves the list after `ready`, it writes `pruneIcons` (extinct, removed, birth undone). Its cell is free at once, because `resolveIcons` only places listed species.
- A Work_Area resize never writes (decision 7).
- A sync merge that touches `desktop-icons` remounts the desktop through the existing Internal_Collection path (`handleMerged`), and the hook reads the merged record on the new mount.

#### `src/shell/desktop/DesktopIcons.tsx` and `DesktopIcon.tsx` (new)

`DesktopIcons` is an absolutely positioned layer inside the `WorkArea`, drawn before the windows so every window (z ≥ 1) covers it. It scrolls vertically when `rows > fitRows`. It is a `role="group"` named `t("desktop.icons")` with a roving `tabIndex`: Tab enters on the selected icon (or the first), arrow keys call `iconInDirection`, Enter opens, Escape clears the selection.

Each `DesktopIcon` is one `<button>` the size of its cell (96×104, above the 44px target), absolutely placed at `cellOrigin(cell)`:

- a 56px tile with the App_Identity monogram (`appMonogram(appTitle(species))`, serif), drawn with `accentVars(accent)` when the genome has an `accent`;
- the title under it in 13px `ink`, at most two lines, on a pill with `background: var(--clay-wallpaper-plate)`;
- the accessible name `t("desktop.icon", { title })`, or `t("desktop.icon.featured", { title })` for a Featured_App, which also shows a small `life` dot (decision 9);
- `touch-action: none`, `data-icon-species`, and `aria-pressed` for the selected state (an `accentSoft` ring plus the focus outline).

Pointer handling, one path for all pointer types:

| Gesture | Result |
|---|---|
| `pointerdown` | `setPointerCapture`, remember the start point |
| moved more than 6px | drag: the icon follows the pointer (transform only), the target cell is outlined |
| `pointerup` after a drag | `drop(species, point)`: `cellAt` then `dropIcon` (swap when taken), saved |
| `pointerup`, no drag, `pointerType === "touch"` | open (Requirement 2.4: one tap on a touch screen) |
| `pointerup`, no drag, mouse or pen | select; a second press within 350ms and 24px (`isDoublePress`) opens |
| `Enter` | open |
| `pointercancel` / `lostpointercapture` | the drag ends with no change |

"Open" calls the same `openTile(id)` the Dock uses, so live trials open side by side and a minimized window is restored (Requirement 3.4).

A new icon plays `animateIconAppear(el, durationMs)` in `src/shell/motion/motion.ts`: scale from 0.9 and fade in over the motion duration, a fade only under reduced motion, per the motion rules in `design-language.md`.

#### Wiring changes

- `src/shell/profile/shell-collections.ts`: add `{ name: "desktop-icons", fields: ["cells"], systemSource: false }`.
- `src/core/genome/bindable.ts`: add `"desktop-icons"` to `INTERNAL_COLLECTIONS`, so it is never sent to the model, never bindable, and a merge that touches it remounts the desktop.
- `ProfileDesktop.tsx`: render `<DesktopIcons>` first inside `<WorkArea>`. Remove `<FirstUpRow>` (decision 9), and delete `src/shell/environments/FirstUpRow.tsx` and its test. A click on the empty Work_Area clears the selection.

### Requirement 3: Real window management

#### `src/shell/desktop/window-manager.ts` (changed)

```ts
export type WindowState = "normal" | "minimized" | "maximized";
export interface Rect { x: number; y: number; width: number; height: number }

export interface ManagedWindow {
  id: string;
  kind: "app" | "placeholder";
  x: number; y: number; width: number; height: number;
  z: number;
  openOrder: number;
  /** New. */
  state: WindowState;
  /** New. Non-null while maximized, and while minimized from maximized. */
  restoreRect: Rect | null;
}

export type WindowAction =
  | /* every existing action, unchanged in shape */
  | { type: "minimize"; id: string }
  | { type: "toggleMaximize"; id: string }
  /** A maximized window dragged by its TitleBar: Restore_Rect size, under the pointer. */
  | { type: "restoreUnder"; id: string; px: number; py: number; ratio: number };

/** Exported so tests and the hook share one rule. */
export function clampRect(work: WorkArea, x: number, y: number, width: number, height: number): Rect;
export function visibleWindows(state: DesktopState): ManagedWindow[];
```

Action rules (the reducer stays total: unknown ids are ignored, bad numbers clamped, it never throws):

| Action | On a `normal` window | On a `maximized` window | On a `minimized` window |
|---|---|---|---|
| `open` (existing id) | focus | focus | restore, then focus |
| `focus` | raise to `nextZ`, focus | same | restore: `maximized` (refit to the Work_Area) when `restoreRect` is set, else `normal` at `clampRect(work, last rect)`; raise and focus |
| `minimize` | `minimized`; focus moves to the visible window with the highest z, or `null` | same, `restoreRect` kept | ignored |
| `toggleMaximize` | `restoreRect = rect`; rect = `{0, 0, work.width, work.height}`; `maximized`; focus | rect = `clampRect(work, restoreRect)`; `restoreRect = null`; `normal`; focus | ignored |
| `restoreUnder` | ignored | size = `restoreRect` size; `x = px − ratio·width`, `y = py − 24`, clamped; `normal`; `restoreRect = null` | ignored |
| `moveTo`, `resizeTo` | as today | ignored | ignored |
| `snap`, `sideBySide` | as today | as today, then `normal`, `restoreRect = null` | restore first, then as today |
| `close` | as today; next focus is the visible window with the highest z | same | same |
| `viewportResize` | clamp as today | refit to the new Work_Area; `restoreRect` kept unclamped | rect kept as it was; restoring clamps it |
| `rename` | keeps `state` and `restoreRect` | same | same |

The focus rule today (`focusedId === id` returns the state unchanged) stays: the focused window always holds the highest z, so pressing it again needs no raise (Requirement 3.1). `WindowFrame` already focuses on `pointerdown` capture anywhere in the window.

Existing callers keep working: `open` sets `state: "normal"` and `restoreRect: null`, and no existing action changes meaning for a normal window.

#### Work_Area reserve

The Work_Area ends above the Dock. `ProfileDesktop` replaces the Request_Bar row (`shrink-0 pb-24`) with a spacer `h-[--clay-dock-reserve]` (`--clay-dock-reserve: 84px` in `global.css`: the 44px tiles, their padding and the `bottom-4` gap). A maximized window then fills exactly the Work_Area between the Top_Bar and the Dock (Requirement 3.5), and the Icon_Grid never sits under the Dock.

#### `src/shell/desktop/useWindowManager.ts` (changed)

- `startDrag` calls `event.currentTarget.setPointerCapture(pointerId)` and listens on the capturing element (`pointermove`, `pointerup`, `pointercancel`, `lostpointercapture`) instead of `window`, so touch and pen drags in Safari and Chrome stay with the TitleBar.
- When the window is `maximized`, the first move past 4px dispatches `restoreUnder` with the pointer in Work_Area coordinates and `ratio` = the press position along the TitleBar width (0 to 1). The drag then continues from the restored rect (Requirement 3.7).
- A press that does not move is a tap. Two taps on the same TitleBar within 350ms and 24px (`isDoublePress` in `src/shell/desktop/double-press.ts`, pure) dispatch `toggleMaximize` (Requirement 3.5).
- Clamping stays in the reducer, so the TitleBar can never go above the Top_Bar or leave the Work_Area (Requirement 3.6). Edge snapping stays as it is and is skipped for a drag that started maximized.
- New `minimize(id)` helper: plays `animateWindowMinimize(el, dockTile)` (shrink and fade toward the app's Dock tile, `[data-app-tile-id]`; a fade only under reduced motion), then dispatches `minimize`.

#### Controls

- `TitleBar.tsx`: new props `onMinimize` and `onToggleMaximize`. A minimize button (44px, `aria-label t("window.minimize", { title })`, a 1.8px stroke dash icon) sits just before the close button. The double press goes through the hook.
- `WindowMenu.tsx`: drawn for every window. The first item is a `menuitem` "Maximize" or "Restore size" (`window.maximize` / `window.restore-size`). The Focused / Free `menuitemradio` items follow only when `species` is given. Arrow-key movement covers all items.
- `WindowFrame.tsx`: gets `windowState`. While minimized the `<section>` has `hidden` and `inert` and stays mounted (decision 10). While maximized the radius drops to 0 and the ResizeHandle is not drawn. Restoring plays `animateWindowOpen`.
- `Dock.tsx` and `AppTile.tsx`: `DockProps` gains `minimizedAppIds`. A minimized app's dot becomes a ring (`border` in `accent`, transparent fill), its tile gets `data-minimized="true"` and `data-app-tile-id`, and its name becomes `t("dock.open-app.minimized", { title })`.
- Narrow screens (below `NARROW`): `open` keeps full-width windows. Minimize and maximize work the same way (Requirement 3.8).
- `RemountCarry.windows` gains `state`, so a sync remount reopens a minimized window minimized and a maximized one maximized.

### Requirement 4: The Launcher

#### `src/shell/launcher/launcher-model.ts` (new, pure)

```ts
export interface LauncherApp { id: string; species: string; title: string }
export interface LauncherUnborn { id: string; request: string }
export type LauncherItem =
  | { kind: "app"; id: string; title: string }
  | { kind: "unborn"; id: string; request: string }
  | { kind: "grow"; text: string; route: "birth" | "look" };

/** Up to 5 apps and 3 unborn species matching `query`, then one action. Empty query → []. */
export function launcherResults(query: string, apps: readonly LauncherApp[], unborn: readonly LauncherUnborn[], lang: UiLanguage): LauncherItem[];
/** Where a submitted request goes. Suggestion_Chips always go to birth. */
export function routeRequest(event: RequestEvent, lang: UiLanguage): "birth" | "look";
```

Matching folds case and diacritics (`NFD`, then drop combining marks) and matches when every word of the query is a prefix of a word in the title or the unborn request. Apps come in Dock_Order and unborn species newest first.

#### `src/core/visual/look-intent.ts` (new, pure)

```ts
export type LookIntent = "look" | "app";
export function detectLookIntent(text: string, language: UiLanguage): LookIntent;
```

The detector checks the English and Spanish lists whatever the UI_Language, because a person may type either. `language` only orders the lists. After folding case and diacritics:

- **Strong phrases** always mean `look`: `wallpaper`, `background image`, `color scheme`, `colour scheme`, `make it feel like`, `make it look like`, `dark mode`, `light mode`, `fondo de pantalla`, `que se sienta como`, `que parezca`, `modo oscuro`, `modo claro`.
- **Weak words** mean `look` only when no app cue appears: `background`, `theme`, `colors`, `colours`, `palette`, `fondo`, `tema`, `colores`, `paleta`. App cues: `app`, `tracker`, `track`, `log`, `list`, `timer`, `clock`, `planner`, `checklist`, `digest`, `music`, `noise`, `check`, `park`, `aplicacion`, `lista`, `registro`, `temporizador`, `reloj`, `musica`, `ruido`. So "a theme park checklist" and "una app de notas por tema" stay apps.
- Everything else is `app` (Requirement 5.7: deliberately narrow; anything missed goes to birth as today).

It lives in `src/core/visual/` because it is pure and the future native shell needs it too. `src/shell/launcher/launcher-model.ts` calls it.

#### `src/shell/launcher/Launcher.tsx` (new)

A modal overlay: `role="dialog"`, `aria-modal="true"`, `aria-label t("launcher.label")`, on a `color-mix(in srgb, var(--clay-color-ink) 24%, transparent)` scrim. Centered at 640px wide and 20vh from the top. Below `NARROW` it is a sheet from the bottom with `env(safe-area-inset-bottom)` padding (Requirement 4.7).

- It mounts `<RequestBar>` with three new optional props: `autoFocus` (focus on mount), `onQueryChange(text)` (drives the results), and `onKeyNav(event)` (ArrowUp, ArrowDown and Enter move through the results list with `aria-activedescendant`). Typing, the Voice_Button, the Suggestion_Chips with the piece chip, "Grow it" and their messages all stay in the Request_Bar (Requirement 4.3).
- The results list is a `role="listbox"` under the field: apps, a separator, unborn species, then the action. The action reads `t("launcher.grow", { text })`, or `t("launcher.look", { text })` when `detectLookIntent` says `look`.
- Select an app: `openTile(id)` and close. Select an unborn species: `openPlaceholder("evolution-lab")` with `scrollTo: "unborn"` (the `EvolutionLab` `scrollTo` union gains `"unborn"`) and close.
- Submit (Enter with no active result, "Grow it", a chip): `routeRequest`. `"birth"` passes the Request_Event to the existing `handleRequest` and closes; the forming window and any daily-cap notification come from the birth handler as today. `"look"` calls `lookHost.ask(text)` and shows `t("launcher.looking")`. `born` closes; the Look_Host has already posted its notification with Undo (Requirement 5.6). `rejected` or `error` stay open with the title and sentence from `askOutcomeText`.
- Escape, or a press on the scrim, closes. On close, focus returns to the element that had it when the Launcher opened (Requirement 4.5).

`askOutcomeText(result, t, locale)` moves out of `AskMutation.tsx` into `src/shell/visual-dna/ask-outcome.ts`, and both callers use it, so a look asked in the Launcher reads exactly like one asked in Visual DNA.

#### Opening the Launcher

- The "+" Dock tile (`onNewApp`) opens it.
- `TopBar.tsx` gains a search control: a 44px button with a 1.8px stroke magnifier and `aria-label t("topbar.search")`, left of the date.
- `ProfileDesktop` listens for `keydown` on `document`: `(metaKey || ctrlKey) && key.toLowerCase() === "k"` calls `preventDefault()` and opens it. A repeat while it is open focuses the field.
- `requestBar.current?.focus()` calls (welcome, `tourAsk`, `tourMutate` without a ready app) become `openLauncher()`. `RequestBarHandle` stays for the field inside.
- The landing page string `landing.moment.birth` and the README name the "+" tile and Cmd+K / Ctrl+K (Requirement 4.6).

The Desktop test files that type into the Request_Bar (`Desktop.birth`, `Desktop.profile`, `Desktop.sync`, `Desktop.tour`, `Desktop.week`, `Desktop.language`) first open the Launcher through one shared helper, `openLauncher()` in `src/shell/desktop/testing/launcher.ts`. The field keeps its label `request-bar.label`, so each test changes one line.

### Requirement 5: Wallpaper in the Visual DNA

#### Genes, schema and bounds

- `src/core/visual/schema.ts`: `wallpaper: WallpaperSchema.exactOptional()` (see Data Models). The types are checked here and the allowed values in the bounds, the same split the other genes use.
- `src/core/visual/genes.ts`: `GENE_PATHS` gains `wallpaper.kind`, `wallpaper.from`, `wallpaper.to`, `wallpaper.angle` and `wallpaper.pattern` (25 genes). `geneValue` returns `DEFAULT_WALLPAPER` values when the genome has no `wallpaper`. `GENE_TILES` gains `{ id: "wallpaper", genes: [the five] }`, and `GeneTileId` gains `"wallpaper"`. A lock is a Locked_Path like any other (`"wallpaper"` or `"wallpaper.pattern"`).
- `src/core/visual/gene-bounds.ts`: `VISUAL_GENE_BOUNDS.wallpaper` (see Data Models), checked in `inBounds`.
- `src/core/visual/gene-changes.ts`: `applyGeneChanges` creates `wallpaper` from `DEFAULT_WALLPAPER` before writing a `wallpaper.*` change into a genome that has none.

#### `src/core/visual/wallpaper.ts` (new, pure)

```ts
export const DEFAULT_WALLPAPER: Wallpaper;
export const PATTERN_ALPHA = 0.06;
export const PATTERN_LAYERS: Record<WallpaperPattern, number>;   // none 0, dots 1, lines 1, grain 2, topography 2
export const PLATE_ALPHA = 0.88;
export const WALLPAPER_AA = 4.5;

/** The wallpaper with defaults filled in and every out-of-bounds value replaced by its default. */
export function wallpaperOf(genome: VisualGenome): Wallpaper;
/** A token name or #RRGGBB → #RRGGBB, through the genome's colors. */
export function resolveWallpaperColor(genome: VisualGenome, value: string): string;

/**
 * The legibility of `ink` over the wallpaper. `bare`: passes without a plate. `plate`: passes only
 * on the plate. `fail`: fails even on the plate; `ratio` is the worst ratio found on the plate.
 */
export function wallpaperLegibility(genome: VisualGenome):
  | { kind: "bare"; ratio: number }
  | { kind: "plate"; ratio: number }
  | { kind: "fail"; ratio: number };

/** `--clay-wallpaper` (a `background` shorthand) and `--clay-wallpaper-plate`. */
export function toWallpaperVariables(genome: VisualGenome): CssVariables;
```

**What can be painted (the Wallpaper_Backdrop).** Every color the wallpaper can put behind a label lies on a small set of segments between two colors. `kind: "none"` is `ground` alone. `"gradient"` is the segment `from → to`. `"pattern"` is `from` alone. When `pattern` is not `none`, the pattern overlay (`ink` at alpha α, with α from 0 up to `1 − (1 − PATTERN_ALPHA)^layers` where layers stack) adds every point of that segment composited toward `ink`. The plate composites each point with `surface` at `PLATE_ALPHA`. All compositing is linear per sRGB channel, which is how browsers blend.

**The check.** `wallpaperLegibility` samples the backdrop at 257 steps along the segment and 17 steps of α. It then widens the sampled luminance range by ε, a Lipschitz bound for the points between samples plus 8-bit rounding: `ε = 2.275 × (half the largest channel step + 0.5) / 255`, where 2.275 is the largest slope of the WCAG linearization over [0, 1]. `ink` passes when its contrast with the nearest edge of the widened range is at least 4.5, and fails when its luminance falls inside the range. `kind: "none"` is a single exact color, so it needs no ε and its check is exactly the existing `ink`/`ground` pair (decision 2). The check runs in well under a millisecond.

**The CSS.** `toWallpaperVariables` writes the shorthand from validated parts only (enums, integers, tokens as `var(--clay-color-<kebab>)`, hex). It never emits `;`, `{`, `}` or `<`, so the output also passes `cssVariablesToRootRule`. Token colors use `var()`, so the existing 400ms color tween in `theme-applier.ts` animates the wallpaper for free. With P = `color-mix(in srgb, var(--clay-color-ink) 6%, transparent)`:

| Part | CSS |
|---|---|
| gradient base | `linear-gradient(<angle>deg in srgb, <from>, <to>) <from>` |
| pattern base | `<from>` |
| none | `var(--clay-color-ground)` |
| dots | `radial-gradient(circle, P 1px, transparent 1.5px) 0 0 / 24px 24px` |
| lines | `repeating-linear-gradient(<angle + 90>deg, P 0 1px, transparent 1px 14px)` |
| grain | `radial-gradient(circle, P 0.5px, transparent 1px) 0 0 / 3px 3px, radial-gradient(circle, P 0.5px, transparent 1px) 1px 2px / 5px 7px` |
| topography | `repeating-radial-gradient(circle at 18% 28%, transparent 0 22px, P 22px 23px), repeating-radial-gradient(circle at 78% 72%, transparent 0 30px, P 30px 31px)` |

`--clay-wallpaper-plate` is `transparent` for `bare`, and `color-mix(in srgb, var(--clay-color-surface) 88%, transparent)` for `plate`.

The wallpaper never animates on its own. Under reduced motion the theme applier already skips the tween (Requirement 5.3).

#### `src/core/visual/acceptance.ts` (changed)

After `checkAa` passes, `wallpaperLegibility` runs. `fail` rejects with `{ kind: "contrast", failing: [{ pair: ["ink", "wallpaper"], ratio }] }`. `rejectionSentence` already lists pairs, and `geneLabel("wallpaper")` resolves to the new key `visual.gene.wallpaper` (Requirement 5.4). The `no-change` check covers the wallpaper genes through `GENE_PATHS`. Check order stays invalid → locked → bounds → contrast → no-change.

#### Applying the wallpaper

- `src/shell/theme/theme-applier.ts`: writes `toWallpaperVariables(genome)` after the color variables, on every apply, without a tween of its own.
- `src/styles/global.css`: `.clay-wallpaper { background: var(--clay-wallpaper, var(--clay-color-ground)); }`, plus `--clay-dock-reserve`.
- `ProfileDesktop.tsx`: the root `div` swaps `bg-ground` for `clay-wallpaper`. The wallpaper covers the Top_Bar, the Icon_Grid and the space behind windows.
- `TopBar.tsx`: the header gets `bg-(--clay-wallpaper-plate)`. The time-recovered label moves to `text-ink` (decision 4).
- `src/pages/os/index.astro` (the boot page) inlines `toWallpaperVariables(DEFAULT_VISUAL_GENOME)` next to the color variables, so the first paint already shows the wallpaper.
- `LivePreview.tsx` sets the wallpaper variables on its own scope, so the preview shows the draft's wallpaper. A `var()` inside a custom property resolves where the property is declared, so a scope must declare its own `--clay-wallpaper`.

#### Visual DNA window

- `GenesGrid.tsx`: the Wallpaper tile shows a 40px swatch of `--clay-wallpaper` (scoped to the current genome) and the lock like other tiles.
- `GeneEditor.tsx`: `kindOf` gains `wallpaper.kind` and `wallpaper.pattern` as choices, `wallpaper.angle` as a number (0 to 360, step 1), and `wallpaper.from` / `wallpaper.to` as a new `wallpaperColor` kind: a select of the 12 palette tokens plus "Custom color", which reveals the existing color input. Edits go through `host.editGene`, so they pass the Acceptance_Gate, post a notification with Undo and feed the Look_Signal path as today (Requirement 5.5).
- `rejection-text.ts`: `geneLabel` maps `wallpaper.*` paths to `visual.gene.wallpaper`.

#### Shipped looks (Requirement 5.2)

| File | `wallpaper` | Ink contrast (measured) |
|---|---|---|
| `genomes/visual/arcilla-viva.json` | gradient, `ground` → `accentSoft`, 160°, `grain` | 12.1:1 |
| `genomes/visual/dusk.json` | gradient, `ground` → `accentSoft`, 200°, `topography` | 8.0:1 |
| `genomes/visual/library.json` | gradient, `ground` → `lifeSoft`, 180°, `lines` | 7.8:1 |

These are two close tones of the look's own palette with a 6% pattern. That keeps them a subtle texture, within the "no gradient washes" rule of `design-language.md`. The locked lists stay `["type", "shape.radius"]`.

The recorded Visual_Cache entry (`library-at-night.json`) changes colors only. Applied to the new Arcilla viva, its wallpaper follows the dark palette (`#1C2520` → `#3D3A2A`), and ink `#EFE6D2` passes on it.

The Simulated_Week embeds a look born from `visual-dusk` (`visual-dusk-2`) that predates wallpapers. It stays valid (no wallpaper means `none`), but the time slider would show Dusk's wallpaper vanish at that step. The build re-runs `npm run simulate-week` with the week's recorded seed, which needs no key. It keeps the new file only when the diff touches nothing but `wallpaper` objects inside visual genomes; otherwise it restores the committed file and reports the difference.

#### Look requests from the Launcher (Requirement 5.6, 5.7)

See Requirement 4. The visual prompt (`src/pages/api/_visual/prompt.ts`) changes as follows:

- `GENES` already lists `GENE_PATHS`, so the five wallpaper genes appear automatically. New bounds lines name the kinds, the patterns, the angle range and the color form (a palette token name, preferred because it follows the palette, or `#RRGGBB`).
- A new `WALLPAPER_RULE` section: what each kind and pattern draws; that `colors.ink` must keep 4.5:1 over every color of the wallpaper (the plate is a fallback); that a wallpaper should be two close tones; and that a request about a wallpaper should mostly change `wallpaper.*` genes.
- The examples now carry the shipped wallpapers.

`VISUAL_FIXED_PROMPT` changes bytes once in this build and stays byte-identical across requests (the existing test). The Visual_Cache is keyed by request text, so the recorded entry still answers.

#### Validation

`scripts/validate.ts` runs `wallpaperLegibility` on every visual genome it already checks with `checkAa` (shipped looks, cache results applied to the default, the week's looks). It reports `fail` in the contrast section as `ink/wallpaper` with the ratio.

### Requirement 6: The Clock_Piece

#### Core

- `src/core/genome/kit-types.ts`: `KIT_TYPES` gains `"clock"` (nine kit pieces, ten block types with `custom`). The schema's discriminated union, `FALLBACK_TEMPLATES`, the `BlockSchema` options, `isBindableGenome` and the model's `ModelBlock` enum all derive from it.
- `src/core/genome/time-zones.ts` (new): `isTimeZoneName(name)` is true when the name matches `^(UTC|[A-Z][A-Za-z_+-]*(\/[A-Za-z0-9_+-]+){1,2})$` and `new Intl.DateTimeFormat("en-US", { timeZone: name })` does not throw. The pattern rejects lower-case spellings that `Intl` would quietly accept. `zoneLabel(name)` gives the last segment with `_` as spaces ("New York").
- `src/core/genome/schema.ts`: `LOOK_PROPS.clock` = `{ title, zones, labels, hour12, showSeconds }` (see Data Models), checked by the existing `checkLookProps`. A bad zone fails at `blocks.<i>.props.zones` (Requirement 6.3).

#### Kit

- `src/kit/clock/clock-face.ts` (new, pure): `clockFace(instant, zone, { locale, hour12, showSeconds })` returns `{ text, hour, minute, second }`. `hour`, `minute` and `second` come from `formatToParts` with `hourCycle: "h23"` and `hour % 24`. `text` comes from `Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit", second?: "2-digit", hour12 })` (Requirement 6.5). `nextTickDelay(instant, showSeconds)` returns the milliseconds to the next second or minute boundary.
- `src/kit/clock/Clock.tsx` (new): one row per zone with the label (from `labels[i]`, else `zoneLabel`) in 13px `muted` and the time in the display face at 32px with tabular numbers. Each row has the accessible name `t("clock.zone", { label, time })`, and the container has `role="group"`. It reads `clock.now()` and schedules the next update with `setTimeout(nextTickDelay)`, so it updates on the boundary, every second or every minute (Requirement 6.2). It stops scheduling while `visible === false` or `document.visibilityState === "hidden"`, and catches up at once when shown again. It emits `taskStarted` and `taskFinished` once on mount, so a glance at the time counts as a finished task with no steps. States: `loading` → `Skeleton`, `error` → `ErrorState`, `ended` → the end message, `empty` → `EmptyState` with `t("clock.empty")`.
- `src/kit/types.ts`: `KitPieceProps` gains optional `visible?: boolean` (default `true`) and `locale?: string` (default `"en-GB"`). Existing pieces ignore both.
- `src/kit/index.ts`: `KIT_PIECES.clock = Clock`. `src/kit/fixtures.ts`: `GALLERY_BLOCKS.clock` (Montevideo, New York, Tokyo) and `GALLERY_RECORDS.clock = []`, so `/os/kit` shows the clock in every state under each generation.
- `src/shell/renderer/GenomeRenderer.tsx`: new optional `visible` prop, passed to every piece with `locale("clock")`. `ProfileDesktop` passes `visible={win.state !== "minimized"}`.

#### Prompts and docs (Requirement 6.4)

- `src/pages/api/_birth/kit-pieces.ts`: "The kit has nine pieces", plus the line: `clock: needs no collection. props: "zones" (1 to 4 IANA time zone names such as "America/Montevideo"; leave it out for the device's zone), "labels" (one short label per zone), "hour12" (boolean, default false), "showSeconds" (boolean, default false). Use it whenever the person asks for a clock or the time somewhere; a timer counts down, a clock tells the time.` Both Fixed_Prompts share it.
- `src/pages/api/_birth/prompt.ts`: "one of the eight kit pieces" becomes "one of the kit pieces" (twice), a composition-guide line ("A clock or a world clock uses the clock piece with the cities' zones"), and clocks join "Requests that work well".
- `src/pages/api/_birth/model-output-schema.ts`: `APP_TYPES` gains `"clock"`. `birth-templates.ts` gains `clock`: one `clock` block with `zones: ["America/Montevideo", "America/New_York"]`, `labels: ["Montevideo", "New York"]` and `title: "World clock"`.
- `src/pages/api/_piece/piece-prompt.ts`: "the eight kit pieces" becomes "the kit pieces".
- `.kiro/steering/genome-format.md`: `clock` joins the list of kit pieces, with its props.
- `powers/clayos-genome/skills/write-app-genome/` (SKILL.md and references): the clock piece and its props, so the open standard stays accurate.

Recorded birth and mutation caches never name `clock` and stay valid. Adding an enum value invalidates nothing.

### Requirement 7: Strings, accessibility and visual rules

New keys in `src/i18n/en.json` and `src/i18n/es.json`, with the same placeholders (the existing `catalogs.prop.test.ts` enforces it):

| Key | English |
|---|---|
| `desktop.icons` | Apps on the desktop |
| `desktop.icon` | {title} |
| `desktop.icon.featured` | {title}, first up |
| `window.minimize` | Minimize {title} |
| `window.maximize` | Maximize |
| `window.restore-size` | Restore size |
| `dock.open-app.minimized` | Open {title} (minimized) |
| `launcher.label` | Ask for an app or find one |
| `launcher.apps` | Apps |
| `launcher.unborn` | Unborn species |
| `launcher.grow` | Grow “{text}” |
| `launcher.look` | Change the look: “{text}” |
| `launcher.looking` | Mixing a new look… |
| `topbar.search` | Ask for an app or find one (⌘K or Ctrl+K) |
| `visual.gene.wallpaper` | Wallpaper |
| `visual.gene.wallpaper-kind`, `-from`, `-to`, `-angle`, `-pattern` | Style, From, To, Angle (degrees), Pattern |
| `visual.wallpaper.kind.none` / `.gradient` / `.pattern` | None, Gradient, Pattern |
| `visual.wallpaper.pattern.none` / `.dots` / `.grain` / `.lines` / `.topography` | None, Dots, Grain, Lines, Topography |
| `visual.wallpaper.color.custom` | Custom color |
| `clock.zone` | {label}: {time} |
| `clock.empty` | This clock has no time zones yet. |
| `landing.moment.birth` (changed) | Press + in the Dock or ⌘K / Ctrl+K, ask for an app, and it's born in seconds. |

Every new control is a native `<button>` or `<select>` with an accessible name, the global `:focus-visible` outline, and a 44px target (Requirement 7.2). New UI uses only theme tokens and the derived variables. Icons are inline 1.8px stroke SVG, and no rule touches `cursor` (Requirement 7.3), which `npm run validate` keeps checking.

### Requirement 8: Documentation, Demo_Keeper and final checkpoint

- `README.md` gains a "The desktop" section: Desktop_Icons (drag to arrange, double-click or tap to open, arrows and Enter), window controls (minimize, double-press the title or use "…" to maximize, drag from maximized), the Launcher ("+" tile, Cmd+K / Ctrl+K, the Top_Bar search; look requests go to Visual DNA), wallpapers (Visual DNA tile, or ask "a forest at night wallpaper"), and the clock ("a clock for Montevideo and New York").
- `.kiro/agents/demo-keeper.md` gains three checks after the existing ones:
  1. Desktop_Icons: `npm test -- src/shell/desktop/Desktop.icons.test.tsx` passes. Its first test opens the demo profile with the bundled week and expects one Desktop_Icon per Dock user app and none for a system app.
  2. Judge_Tour: `npm test -- src/shell/desktop/Desktop.tour.test.tsx` passes, including "Ask for an app opens the Launcher with the field focused".
  3. Default wallpaper: `wallpaperLegibility(DEFAULT_VISUAL_GENOME)` is `bare` (covered by `src/core/visual/wallpaper.test.ts`), and `npm run validate` reports no `ink/wallpaper` failure.
  The existing visual-cache check reads "accepted by Visual_Acceptance, including the wallpaper check".
- Final checkpoint (Requirement 8.3): run the Demo_Keeper until every check is PASS, then `npm test`, `npm run validate` and `npm run build` with no environment variables set.

## Data Models

### Window manager

```ts
type WindowState = "normal" | "minimized" | "maximized";
interface Rect { x: number; y: number; width: number; height: number }
interface ManagedWindow {
  id: string; kind: "app" | "placeholder";
  x: number; y: number; width: number; height: number;
  z: number; openOrder: number;
  state: WindowState;          // new
  restoreRect: Rect | null;    // new: the Restore_Rect
}
```

Invariants (Property 2): z values are distinct; `focusedId` is `null` or an open window that is not minimized; `restoreRect !== null` exactly when `state === "maximized"` or the window was minimized from maximized; a maximized window's rect equals the Work_Area.

### Icon layout record (collection `desktop-icons`)

```ts
const IconLayoutRecordSchema = z.strictObject({
  id: z.literal("layout"),
  cells: z.array(z.strictObject({
    species: z.string().min(1).max(120),
    col: z.int().min(0).max(999),
    row: z.int().min(0).max(999),
  })).max(500),
});
```

A record that fails the schema reads as an empty layout and is replaced by the next write. Duplicate species in `cells` keep the first entry.

### Wallpaper genes

```ts
const WallpaperSchema = z.strictObject({
  kind: z.string(),
  from: z.string(),
  to: z.string(),
  angle: z.number(),
  pattern: z.string(),
});
// VisualGenomeSchema: wallpaper: WallpaperSchema.exactOptional()

const DEFAULT_WALLPAPER = { kind: "none", from: "ground", to: "ground", angle: 180, pattern: "none" };

VISUAL_GENE_BOUNDS.wallpaper = {
  kind: ["none", "gradient", "pattern"],
  pattern: ["none", "dots", "grain", "lines", "topography"],
  angle: { min: 0, max: 360, integer: true },
  colors: "a key of `colors` (12 tokens) or #RRGGBB",
};
```

Example (`genomes/visual/arcilla-viva.json`, added after `motion`):

```json
"wallpaper": { "kind": "gradient", "from": "ground", "to": "accentSoft", "angle": 160, "pattern": "grain" }
```

`kind: "pattern"` with `pattern: "none"` draws plain `from`, which is legal. `from` and `to` are ignored for `kind: "none"`, and `to` is ignored for `"pattern"`.

### Clock props

```ts
LOOK_PROPS.clock = {
  title: Label,
  zones: z.array(z.string().refine(isTimeZoneName, "Not an IANA time zone")).min(1).max(4),
  labels: z.array(z.string().trim().min(1).max(40)).min(1).max(4),
  hour12: z.boolean(),
  showSeconds: z.boolean(),
};
```

Every prop is optional. When both `labels` and `zones` are present, `labels.length` must equal `zones.length`, checked in the same refinement at `props.labels`. A clock block may carry `reads` or `writes` (the schema allows them on every kit block), and the piece ignores them, like the timer does.

Example block:

```json
{ "id": "clock", "type": "clock", "props": { "title": "World clock", "zones": ["America/Montevideo", "America/New_York"], "labels": ["Montevideo", "New York"], "hour12": false, "showSeconds": false } }
```

### Launcher

```ts
type LookIntent = "look" | "app";
type LauncherItem =
  | { kind: "app"; id: string; title: string }
  | { kind: "unborn"; id: string; request: string }
  | { kind: "grow"; text: string; route: "birth" | "look" };
```

The unborn species come from `UNBORN_COLLECTION` records (`request`), read when the Launcher opens.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The requirements name exactly four properties (2.9, 3.9, 5.8, 6.7), and this design has exactly those four. The placement rules of Requirement 2 (2.2, 2.3, 2.5, 2.7) are checked inside Property 1 as postconditions of each step. The minimize, restore and drag-from-maximized rules (3.3, 3.4, 3.7) are checked inside Property 2. Everything else is covered by example tests (see Testing Strategy).

### Property 1: The icon layout gives every app exactly one cell

*For any* set of user-app species, any starting saved Icon_Layout (including cells outside the grid, duplicate cells and unknown species) and any sequence of `add(species)`, `remove(species)`, `drop(species, point)` and `resize(workArea)` steps applied through `iconGrid`, `resolveIcons`, `withNewIcons`, `dropIcon` and `pruneIcons`, after every step the displayed placement gives each listed species exactly one cell, no two species share a cell, and every cell is inside the current Icon_Grid. Every species whose saved cell is inside the grid and not claimed by an earlier species in Dock_Order is displayed at its saved cell. Also, after `add` of a species with no saved cell (appended to the end of the list), it sits in the first cell of `cellOrder` that no other species occupies; after `remove` the species has no cell; after `drop` the dragged species sits at `cellAt(point)` and any species that was there sits at the dragged species' previous cell; and `resize` never changes the saved layout.

**Validates: Requirements 2.9, 2.2, 2.3, 2.5, 2.7**

### Property 2: Window_State keeps z-order, focus and the Restore_Rect

*For any* Work_Area (including widths below `NARROW` and heights below `MIN_HEIGHT`) and any sequence of `open`, `focus`, `close`, `moveTo`, `resizeTo`, `snap`, `sideBySide`, `minimize`, `toggleMaximize`, `restoreUnder` and `viewportResize` actions, after every action the z values are distinct and `focusedId` is `null` or the id of an open window whose state is not `minimized`. Whenever `toggleMaximize` restores a maximized window, its rect equals `clampRect(work, R)`, where R is the rect it had when it was maximized and `work` is the current Work_Area, whatever actions came in between. A focused or opened minimized window comes back at `clampRect(work, M)`, where M is the rect it had when it was minimized, or refit to the whole Work_Area when it was minimized from maximized. After `restoreUnder` the window's size equals the clamped size of R.

**Validates: Requirements 3.9, 3.3, 3.4, 3.5, 3.7, 3.8**

### Property 3: Accepted looks keep ink legible over the wallpaper

*For any* current Visual_Genome and any candidate built from it with random wallpaper genes (kind, palette-token or hex colors, angle, pattern) and random palette changes, if `acceptVisual` accepts the candidate, then `ink` reaches a contrast of at least 4.5:1 against every color of the rendered Wallpaper_Backdrop. The test computes that backdrop independently: 1025 steps along the gradient, 33 steps of pattern opacity up to the stacked maximum, each channel rounded to 8 bits, and each point composited on the plate at `PLATE_ALPHA` when `wallpaperLegibility` says `plate`. A genome with no wallpaper is checked against `ground` alone.

**Validates: Requirements 5.8, 5.4**

### Property 4: The clock shows the zone's real time

*For any* instant between 1970 and 2100 and any zone from `Intl.supportedValuesOf("timeZone")` plus `"UTC"`, `isTimeZoneName` accepts the zone, and `clockFace(instant, zone, options)` returns an `hour` (0 to 23) and `minute` equal to the UTC time of the instant shifted by the zone's offset at that instant. The test reads that offset from `Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })` (for example `GMT+05:30`) and does the shift in its own arithmetic. Its `text` equals `new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit", hour12 })` (plus `second: "2-digit"` when `showSeconds`) for `locale` in `en-GB` and `es-UY`.

**Validates: Requirements 6.7, 6.5**

## Error Handling

| Situation | Behavior |
|---|---|
| The Icon_Layout record is missing or fails `IconLayoutRecordSchema` | Read as an empty layout. Icons are placed in Dock_Order, and the next write replaces the record. |
| An Icon_Layout write fails (quota, a closed database) | The layout stays in memory for the session. The next change writes the whole record again, so nothing is half-written. |
| A saved cell is off the grid or claimed twice | `resolveIcons` draws the icon in the first free cell, and the first species in Dock_Order keeps a contested cell. Nothing is written for a resize (decision 7). |
| More apps than cells fit | The grid adds rows and the icon layer scrolls (decision 8). |
| A drag ends with `pointercancel` or `lostpointercapture` | Icon: back to its cell, nothing saved. Window: stays where the last move put it, with no snap. |
| A window action names an unknown id or holds `NaN` | The reducer returns the state unchanged or clamps the number, as it does today. It never throws. |
| `restoreRect` no longer fits after a resize | Restoring clamps it to the current Work_Area (`clampRect`). |
| Cmd/Ctrl+K while focus is inside a written piece's iframe | The key never reaches the shell (separate document). The Launcher opens from the "+" tile or the Top_Bar. |
| The look request fails (`daily_cap_reached`, `cache_only`, offline, model gone) | The Launcher stays open and shows the same title and sentence as Visual DNA, through `askOutcomeText`. The look does not change. |
| The look comes back but fails the gate (locked gene, contrast, wallpaper) | A rejected outcome with the Rejection_Reason sentence, for example "Ink on wallpaper: 3.1:1". Nothing changes. |
| `detectLookIntent` misses a look request | It goes to birth as today (deliberately narrow). The birth classifier may answer "not yet", and the person can ask Visual DNA directly. |
| A stored or shipped genome has an out-of-bounds wallpaper value | `wallpaperOf` uses the default for that gene, so CSS is always produced. `npm run validate` reports the file, and the Acceptance_Gate rejects such a value in any new look. |
| A browser without `in srgb` gradient syntax | The declaration is dropped and the base color shows (`from`, or `ground`). The base color is part of the backdrop the gate checks. |
| A clock zone valid on the server but unknown to the browser's `Intl` | `parseAppGenome` fails on that device, and the renderer draws the existing "still forming" line. No crash. |
| The Clock's window is minimized or the tab hidden | No timers run. On return it reads `clock.now()` at once and reschedules. |
| The re-run of `npm run simulate-week` changes more than wallpapers | The committed week is restored and the difference reported. The old week is still valid. |

## Testing Strategy

Tests live next to the code: `*.test.ts(x)` for examples and `*.prop.test.ts` for the four properties. Everything runs under `npm test` (`vitest run`), with no network and no key.

### Property-based tests (fast-check, at least 100 runs each)

Each property is one test, tagged with a comment naming the design property, and runs with `{ numRuns: 200 }`.

| File | Property | Tag |
|---|---|---|
| `src/shell/desktop/icon-layout.prop.test.ts` | 1 | `// Feature: clayos-os-layer, Property 1: The icon layout gives every app exactly one cell` |
| `src/shell/desktop/window-state.prop.test.ts` | 2 | `// Feature: clayos-os-layer, Property 2: Window_State keeps z-order, focus and the Restore_Rect` |
| `src/core/visual/wallpaper.prop.test.ts` | 3 | `// Feature: clayos-os-layer, Property 3: Accepted looks keep ink legible over the wallpaper` |
| `src/kit/clock/clock-face.prop.test.ts` | 4 | `// Feature: clayos-os-layer, Property 4: The clock shows the zone's real time` |

Generators:

- **Property 1:** species from a pool of 1 to 40 short names; Work_Areas from 120×120 to 3000×2000, including phone widths; saved layouts with cells from −2 to 40 (off-grid on purpose) and duplicates; drop points anywhere in or past the layer.
- **Property 2:** the existing `arbWorkArea` and window ids from `window-manager.prop.test.ts`, plus the three new actions. `restoreUnder` takes any `px` and `py` and a `ratio` from 0 to 1. The test keeps a small model of each window's Restore_Rect to compare against.
- **Property 3:** the existing visual arbitraries in `src/core/visual/testing/arbitraries.ts`, extended with wallpapers. Colors are biased toward near-threshold pairs (light and dark palettes and wallpapers close to `ink`), so the plate and reject paths both occur.
- **Property 4:** `fc.date` between 1970 and 2100, `fc.constantFrom(...zones)`, both values of `hour12` and `showSeconds`.

The existing properties keep running unchanged: window geometry and z-order, the visual schema round trip, unknown fields, the locked-gene and acceptance properties (which now also see wallpaper genes through `GENE_PATHS`), the genome round trip and block types (which now include `clock`), and the i18n catalogs.

### Example and unit tests

- **Requirement 2:** `icon-layout.test.ts` (grid sizes for 1440×900 and 390×700, `cellAt` edges, `iconInDirection` table); `icon-layout-store.test.ts` (round trip in the memory store, an invalid record reads empty, a failed write is retried); `DesktopIcon.test.tsx` (mouse click selects, double press opens, one touch tap opens, Enter opens, a drag past 6px moves, `pointercancel` reverts, accessible name, featured mark); `DesktopIcons.test.tsx` (Tab and arrow keys, Escape clears); `Desktop.icons.test.tsx` (the demo profile shows one icon per Dock user app and none for the Evolution lab, Fossil record, Visual DNA or Settings; positions survive a remount; a removed app's icon goes away); `snapshot.test.ts` (`desktop-icons` records are in a sync snapshot); `double-press.test.ts`; the appear animation is a fade only under reduced motion (`motion.test.ts`).
- **Requirement 3:** `window-manager.test.ts` (minimize moves focus to the highest visible window; maximize fills the Work_Area; `restoreUnder` puts the TitleBar under the pointer; snap from maximized drops the Restore_Rect; the narrow width stays full width); `TitleBar.test.tsx` (minimize button name and 44px size); `WindowMenu.test.tsx` (Maximize and Restore size, mode items only with a species); `WindowFrame` (hidden and inert while minimized, content still mounted); `Dock.test.tsx` (minimized ring and name); `useWindowManager` (`setPointerCapture` called, a touch pointer drag moves the window, a double press toggles maximize).
- **Requirement 4:** `launcher-model.test.ts` (accents and case, word prefixes, limits, the action is last, chips route to birth); `look-intent.test.ts` (English and Spanish positives, app-cue negatives, every request in `src/demo/requests.json` and every Suggestion_Chip is `app`, the Visual_Demo_Request is `look`); `Launcher.test.tsx` (the three ways to open, focus in the field, Escape and the scrim close and return focus, chips and voice present, a look goes to the Look_Host and not to birth, a failed look keeps the sentence, the sheet layout below `NARROW`); `Desktop.tour.test.tsx` ("Ask for an app" opens the Launcher); the Desktop tests that typed into the Request_Bar now use `openLauncher()`.
- **Requirement 5:** `wallpaper.test.ts` (the three shipped looks are `bare`; the cached library look applied to the default is `bare`; a wallpaper near `ink` gives `plate`; `ink` equal to the wallpaper gives `fail`; CSS has no `url(` or `data:` and passes `cssVariablesToRootRule`; a missing wallpaper gives exactly the `ground` check); `acceptance.test.ts` (the `ink/wallpaper` rejection, a locked `wallpaper` gene rejected); `schema.test.ts`, `gene-bounds.test.ts`, `genes.test.ts`, `gene-changes.test.ts` (wallpaper created from defaults); `theme-applier.test.ts` (wallpaper variables written, no tween under reduced motion); `GenesGrid.test.tsx` and `GeneEditor.test.tsx` (the Wallpaper tile, token select, custom color, lock); `_visual/prompt` test (the five paths and the wallpaper rule are in the Fixed_Prompt, which stays byte-identical across requests); `scripts/validate.test.ts` (an `ink/wallpaper` failure is reported).
- **Requirement 6:** `validate.test.ts` (bad zones: lower case, unknown, empty list, five zones, labels of the wrong length); `time-zones.test.ts`; `Clock.test.tsx` (fake timers: updates on the minute, or on the second with `showSeconds`; no updates while `visible` is false; catches up when shown; labels; `taskStarted` and `taskFinished` once); `GenomeRenderer` renders a clock block; `helpers.test.ts` (both Fixed_Prompts contain the clock line through `KIT_PIECES`); `fallback.test.ts` (the clock template is valid with empty props); the kit gallery test includes `clock` in every state.

The clock emits one finished task per window open. Without it, a clock app would record no tasks and go extinct at the end of its extinction window.

- **Requirements 7 and 8:** `catalogs.prop.test.ts` (same keys and placeholders in both catalogs); `scripts/docs.test.ts` (the README names the desktop icons, the window controls, the Launcher with Cmd+K / Ctrl+K, wallpapers and the clock); `src/pages/_landing/index.test.ts` (the new `landing.moment.birth`); `npm run validate` (no custom cursor, contrast of every look including the wallpaper).

### Manual checks

Pointer capture and the double press on real devices cannot be fully tested in jsdom. Before the final checkpoint, check by hand in Chrome (desktop and Android) and Safari (macOS and iOS): drag a window by its TitleBar with mouse and touch, drag a maximized window out, double-press a TitleBar, drag an icon onto another to swap, and tap an icon on the phone to open it.

### Build order and checkpoints

The tasks follow Requirement 1. After each block, `npm test`, `npm run validate` and `npm run build` must exit 0 before the next block starts:

1. Requirement 2: Desktop_Icons (Property 1).
2. Requirement 3: Window_State, controls and the Work_Area reserve (Property 2).
3. Requirement 4: the Launcher and `detectLookIntent` (the look route is wired to `lookHost.ask` here, and works with today's genes).
4. Requirement 5: the wallpaper genes, the gate, the CSS, Visual DNA, the prompt, the shipped looks and the week re-run (Property 3).
5. Requirement 6: the Clock_Piece (Property 4).

Then come the docs, the Demo_Keeper update and the final checkpoint (Requirement 8.3), with no environment variables set.

# Polish report (task 16.1)

Pages: `/` (landing), `/os` (Desktop), `/os/kit` (gallery). Generations: Arcilla viva (AV), Dusk (D), Library (L).

## How it was checked

- **By code**: every file under `src/pages`, `src/shell`, `src/kit`, `src/styles`, plus the three genomes in `genomes/visual/`. Contrast ratios were computed from the genome hex values.
- **By suite**: `npm test` (221 files, 2510 tests) and `npm run validate` pass after the fixes. `npm run build` succeeds.
- **Not verified in a browser.** No Playwright or Puppeteer is installed, so nothing was measured in a rendered page. Items marked *code-only* rest on code review and computed contrast, not on a rendered measurement (layout shift, scroll width and focus ring paint). They should be confirmed once by eye at 390 and 1440 px.

## Fixes made

| # | File | Change |
|---|------|--------|
| 1 | `src/styles/global.css` | `@theme` maps Tailwind text names to the scale: xs 12, sm 14, base 15, lg 17, xl 20, 2xl 26, 3xl 32, 4xl 46, 5xl 60. Before, `text-base`, `text-2xl`, `text-3xl`, `text-4xl` and `text-5xl` rendered 16, 24, 30, 36 and 48 px (kit gallery title and section titles, Cards title, Timer). |
| 2 | `src/styles/global.css` | Global `:focus-visible` ring: 2 px accent, 2 px offset, for every control on `/os` and `/os/kit`. |
| 3 | `src/shell/request-bar/RequestBar.tsx` | The field had `focus:outline-none` and no replacement. The form now shows the accent ring on `focus-within`. |
| 4 | `src/kit/form/Form.tsx` | Number input had `outline-none`. It now has a `focus-visible` accent ring. |
| 5 | `src/kit/shared/FindField.tsx` | Find input had `outline-none`. Its label shows the accent ring on `focus-within`. |
| 6 | `Dock.tsx`, `AppTile.tsx`, `TitleBar.tsx`, `ResizeHandle.tsx`, `WindowFrame.tsx` | Off-grid spacing moved to the 4 px grid: `gap-0.5` to `gap-1`, `gap-1.5` to `gap-2`, `size-2.5` to `size-3`, `p-1.5` to `p-2`, `py-2.5` to `py-3`. |
| 7 | `SettingsWindow.tsx`, `EarlyResultCard.tsx` | `text-[16px]` and `text-[18px]` changed to `text-[17px]`. |
| 8 | `src/shell/memory/memory-model.ts` | `en` with `hourCycle: "h23"` prints "07:05". A `formatNoLeadingZero` helper now gives "7:05" for the look-signal time and the fact dates. |
| 9 | `src/pages/index.astro` | Footer links are `inline-flex` with `min-height: 44px` (they were text-height). |
| 10 | `src/kit/cards/Cards.tsx` | The card title link is `inline-flex min-h-11 items-center`. |
| 11 | `src/pages/_pwa/FontPreload.astro` (new), `index.astro`, `os/index.astro`, `os/kit.astro` | Preload of Instrument Serif 400 and Geist 400 (woff2), so the `font-display: swap` replacement happens before first paint in the common case. Build output confirmed. |

## Checklist

"All" means `/`, `/os` and `/os/kit` under AV, D and L, unless a page is named. Theme variables come from the genome, so a result that depends only on code holds for every generation.

| Item | `/` | `/os` | `/os/kit` | Generations |
|------|-----|-------|-----------|-------------|
| Colors only from CSS variables | PASS (no hex, `rgb(` or `hsl(` literal in the page, `_landing` or the shell/kit TSX) | PASS | PASS | AV, D, L |
| AA text pairs (4.5:1) | PASS: muted on ground 5.04 / 7.22 / 7.46; ink on surface 16.39 / 11.40 / 11.02; on-accent on accent 5.03 / 6.88 / 7.40 | PASS (same tokens; muted on field 5.77 / 5.53 / 5.80) | PASS | AV / D / L |
| Font sizes on the scale | PASS (13, 14, 15, 17, 20, 46, 60 only) | Fix 1, 7 | Fix 1 | all |
| Spacing in multiples of 4 px | PASS (12, 16, 24, 28, 32, 48, 64; `margin: 0 0 8px`) | Fix 6 | PASS | all |
| Visible focus ring at 3:1 | PASS: explicit accent ring with 2 px offset on `.open`, install button and footer links. Accent vs ground 4.39 / 6.25 / 6.70 | Fix 2, 3 (accent vs surface 4.75 / 5.39 / 5.83; vs field 5.03 / 4.79 / 5.21) | Fix 2, 4, 5 | AV, D, L all >= 3:1 |
| 44 x 44 px targets | Fix 9 (Open 48 px, install button 44 px) | PASS (min-h-11 / h-11 on controls, resize handle 44 px). Not every `/os` window was inspected. | Fix 10 (every kit button has `min-h-11`) | all |
| Opacity-only motion under Reduced_Motion | PASS (no animation) | PASS (`src/shell/motion/motion.ts` routes every tween through `matchMedia`; `Skeleton` pulse is opacity only) | PASS (same) | all |
| No layout shift (first paint, font swap, streaming genome) | PASS (code-only): fixed 160 px QR box, install text rendered on the server, fix 11 for the swap | PASS (code-only): fix 11; genome blocks keep a reserved `min-height` | PASS (code-only): fix 11 | all |
| No horizontal scroll, 390 to 1440 px | PASS (code-only): `.page` max-width 880 with wrapping flex, `overflow-wrap` on h1 and QR URL | PASS (code-only): Desktop layout uses `min(640px, 100vw - 32px)` and wrapping | PASS (code-only): tables scroll inside `overflow-x-auto`; grids collapse to one column | all |
| Inline stroke icons at 1.8 px, no emoji | PASS (all three landing icons `stroke-width="1.8"`) | PASS: no `strokeWidth` other than 1.8. Close glyph is a text "×" (`EarlyResultCard`), kept as a text character, not an emoji. | PASS | all |
| `Intl` dates and 24-hour times, no leading zero | PASS (no dates on the page) | Fix 8 (top bar already used `formatTime`, the slider uses `localTimeLabel`) | PASS (no dates) | all |
| No custom cursor | PASS (`npm run validate` OK) | PASS | PASS | all |

## Open items

None open. The only gap is verification by eye: the *code-only* rows (layout shift, horizontal scroll, the target sizes inside every `/os` window and the rendered focus ring) were not measured in a browser.

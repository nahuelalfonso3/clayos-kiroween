---
inclusion: fileMatch
fileMatchPattern: ["src/shell/**", "src/kit/**", "**/*.css", "**/*.astro", "genomes/visual/**"]
---

# ClayOS — design language: "Arcilla viva" (the default species)

Reference mockups (approved): https://claude.ai/artifact/R1CXXEG9qzyVTB7Be79JJ2
- Desktop in the Morning environment
- Evolution lab (family tree, specimen card, mitosis)
- Visual DNA (generations re-theme the whole OS; locked genes)

## Feeling
Warm, tactile, calm. Clay, paper and ink, with Apple-level polish. The system disappears behind your work. Personality shows in words and small moments, not in decoration.

## Two layers
1. **Daily system** (desktop, apps, request bar): light, warm, quiet. Soft shadows, generous spacing, rounded windows.
2. **Evolution lab**: a natural-history museum. Paper with a faint 32px grid, specimen cards with thin ink borders and square corners, monospace labels in capitals ("SPECIMEN Nº 0042"), Latin-style species names in italic serif, fossils as dashed grey cards, a hand-drawn feel for lineage ("I think", after Darwin's 1837 notebook).

## Tokens (from `genomes/visual/arcilla-viva.json`)
- Ground `#F4EFE6`, Surface `#FBF8F3`, Ink `#1C1A17`, Muted `#6B655C`, Accent (clay) `#A85A33`, Border `#E3DBCD`, Life (sage) `#56624A` on `#E9EDE2`, Fossil `#A39E93`.
- Fonts: Instrument Serif (display, titles, big numbers), Geist (UI), Geist Mono (labels, metadata, numbers in lists). All from Google Fonts (OFL).
- Radius: windows 18px, controls 10–14px, pills 999px, specimen cards 4px.
- Shadows: `0 24px 48px -24px rgba(60,40,20,0.28)` for windows; nothing harsher.

## Components
- **Window**: surface background, 1px border, 18px radius, 48px title bar with three dots in clay/honey/sage (`#D9A48A`, `#E4C99B`, `#AEB99C`), title, and the app's generation on the right ("Gen 4 · evolved 2 days ago"). Footer line explains why this version survived.
- **Request bar**: centered, 64px tall, white field, clay "seed" dot, mic button, suggestion chips below.
- **Dock**: floating, translucent surface, app tiles with two-letter serif monograms, a clay dot under open apps, dashed tile for "new app", ink tile for the Evolution lab.
- **Notifications**: top right, short title + one-sentence reason + Undo / Why this?
- **Environment chip** in the top bar: colored dot + name + since when.

## Motion (GSAP)
- Default 240ms, ease `power2.out`. Windows scale from 0.96 and fade in.
- **Birth**: blocks appear one by one (40ms stagger) as the genome streams in.
- **Mitosis**: the window's outline pinches into two cells, then the candidate slides beside the incumbent.
- **Extinction**: desaturate to fossil grey, then sink into the Fossil record tile in the dock.
- **Re-theme**: CSS variables tween over 400ms; nothing jumps.
- Respect `prefers-reduced-motion`: fades only.

## Every piece, every state
Each kit piece and shell surface has designed states, not defaults:
- **empty** (a short line on what will appear and one action);
- **loading** (skeleton in the piece's shape, never a spinner alone);
- **error** (one sentence in ClayOS's voice and a retry);
- **ended** (the end message, when the app has one).

## Kit gallery
`/os/kit` renders every piece in every state under each visual generation (Arcilla viva, Dusk, Library). It is the polish harness and the source of Devpost gallery images. If something looks wrong there, it looks wrong everywhere.

## Polish checklist (before the freeze)
- Spacing on the 4px grid; type only from the scale (12, 13, 14, 15, 17, 20, 26, 32, 46, 60).
- Every color from a CSS variable; contrast AA in all three generations.
- Motion matches the Motion section; nothing jumps on re-theme.
- No layout shift when a genome streams in.
- Works at phone width (390px) and on a 1440px desktop.

## Hard rules
- **Never a custom cursor.** No `cursor: url(...)`, no hidden cursor with a follower element. Normal `pointer` on buttons is fine.
- Icons: inline stroke SVG, 1.8px stroke. No emoji.
- Touch targets ≥ 44px. Text contrast AA in every visual generation.
- No gradient washes, no glassmorphism overload, no left-border accent cards.
- Every color comes from a CSS variable.

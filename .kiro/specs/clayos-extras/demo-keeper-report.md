# Demo_Keeper report: clayos-extras

## Run 1

Overall: FAIL (check 5, piece cache). Every other check is PASS. No files were changed, `.env` was not read and no cache entry was written by hand.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | `npm run build` and `npm test` | PASS | Build completed and wrote `sw.js` (70 files). Tests: 258 files, 2812 tests passed. |
| 2 | `npm run validate` | PASS | "validate: OK (27 files validated)". |
| 3 | Birth cache (six Demo_Path_Requests) | PASS | Entries found for 7-minute workout, spending, tech news and the three Request_Bar suggestions. Each has `recordedWith` (`claude-sonnet-5-5`) and an ISO UTC `recordedAt`. `daily-water.json` and `water-tracker.json` both answer the water suggestion (duplicate, not a failure). |
| 4 | Mutation cache | PASS | All 9 distinct Genome_Content_Keys present in `src/demo/cache/mutate/`. `src/demo/week/simulated-week.json` exists. Its Week_Incumbents (7-minute-workout-v1, spending-v1) match two of the nine, so no extra entries are needed. |
| 5a | Visual cache | PASS | `src/demo/cache/visual/library-at-night.json` answers "make it feel like a library at night". `acceptVisual` on Arcilla viva returned `accepted` (AA holds, no locked gene touched). |
| 5b | Piece cache | **FAIL** | `src/demo/cache/pieces/` does not exist, so there is no Piece_Cache entry for "A sketch pad I can draw on with my finger". No Not_Yet birth entry for that request exists in `src/demo/cache/birth/`. `PIECE_DEMO_READY` (`src/ai/bundled-cache.ts:76-79`) is false, so the piece chip stays hidden. |
| 6 | Demo path from cache alone | PASS (by tests) | No live browser was available. Evidence: `scripts/pwa-integration.test.ts`, `src/pages/os/_index.build.test.ts`, `GenomeRenderer.test.tsx`, `live-trial.test.tsx`, `TimeSlider.test.tsx`, `TopBar.test.tsx`, plus the environment, Undo and locked-gene tests. Not verified live: judge tour shown once, fact deletion in "What I know about you", the "play music" unborn flow and the extinction in the simulated week. |
| 7 | `/api/health` | PASS (by unit test) | `src/pages/api/_health/handle-health.test.ts` passed. Live endpoint not called. |
| 8 | No custom cursor, third-party logos or keys | PASS | No `cursor: url(` or `cursor: none` in non-test source. `sk-ant-` appears only as a fake key in a test and in spec prose. `.env` is gitignored, `.kiro` is not. |

### FAILs and fix

1. **Piece cache missing (check 5b).** Smallest fix: `npm run record-cache -- --only=pieces`. This needs a real `ANTHROPIC_API_KEY` in the environment. It was not run and the entry was not written by hand.

### Fixes applied in this run

None. The only FAIL needs a recording with a real key, which the user must run.

### Status

The latest run is not PASS for every check. Task 19.1 is blocked on the user running the command above, then running the Demo_Keeper again.

## Run 2

Overall: PASS on every check (6 and 7 by tests only; no live browser or server was available). Run 1's only FAIL, the missing piece cache, is fixed by the user's recording of `src/demo/cache/pieces/sketch-pad.json`. No files were changed, `.env` was not read and no cache entry was written by hand.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | `npm run build` and `npm test` | PASS | Build "Complete!", `sw.js` lists 70 files. Tests: 258 files, 2815 tests passed. |
| 2 | `npm run validate` | PASS | "validate: OK (29 files validated)", includes `src/demo/cache/pieces/sketch-pad.json`. |
| 3 | Birth cache (six Demo_Path_Requests) | PASS | `lookupCache` finds an entry for each of the six. Each has `recordedWith` `claude-sonnet-5-5` and an ISO UTC `recordedAt`. The water suggestion matches two files (duplicate, not a failure). |
| 4 | Mutation cache | PASS | 9 entries for the 9 distinct Genome_Content_Keys. `src/demo/week/simulated-week.json` exists; living Week_Incumbents `7-minute-workout-v1` and `spending-v1` are among the nine. |
| 5a | Visual cache | PASS | `library-at-night.json` answers "make it feel like a library at night". `lookupVisualCache` on Arcilla viva returned `accepted` (AA holds, no locked gene touched). |
| 5b | Piece cache | PASS | `sketch-pad.json` has `requests: ["A sketch pad I can draw on with my finger"]`, passes `PieceCacheEntrySchema`, `recordedWith` `claude-sonnet-5-5`, `recordedAt` 2026-12-03T03:02:28.418Z. `pieceCheck` returned `{"ok":true}`. Not_Yet birth entry `src/demo/cache/birth/sketch-pad.json` exists. `PIECE_DEMO_READY` (`src/ai/bundled-cache.ts:76-79`) evaluates to true. |
| 6 | Demo path from cache alone | PASS (by tests) | Full suite passes, including pwa-integration, os index build, renderer, live trial, time slider, top bar, environment, Undo and locked-gene tests. Simulated week has one extinction (`dev-news-v2`). Not verified live: judge tour once, fact deletion, "play music" unborn flow, slider playback. |
| 7 | `/api/health` | PASS (by unit test) | `src/pages/api/_health` tests pass. Live endpoint not called. |
| 8 | No custom cursor, third-party logos or keys | PASS | No `cursor: url(` or `cursor: none` in non-test source. `sk-ant-` only as a fake key in `src/pages/api/_piece/handle-piece.test.ts:21`. `.env` is gitignored, `.kiro` is not. |

### FAILs and fix
None.

### Fixes applied in this run
None.

### Status
The latest run is PASS for every check. Caveats: walk the built app once with no key and call `GET /api/health` before recording; commit the new cache files.

## Run 3 (task 20.3, after the preview fixes)

Overall: PASS on every check that could be run. Checks 6 and 7 are verified by tests only (no browser or server). No files were changed, `.env` was not read and no cache entry was written.

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | `npm run build` and `npm test` | PASS | Build "Complete!", `sw.js` lists 70 files. Tests: 258 files, 2818 tests passed. Run with no environment variables. |
| 2 | `npm run validate` | PASS | "validate: OK (29 files validated)". |
| 3 | Birth cache (six Demo_Path_Requests) | PASS | All six match by Cache_Key, all `buildable`, each with `recordedWith` `claude-sonnet-5-5` and an ISO UTC `recordedAt`. The two water entries share a key (duplicate, harmless). |
| 4 | Mutation cache | PASS | Every Genome_Content_Key of the nine genomes has an entry. `simulated-week.json` exists; its Week_Incumbents share keys with demo genomes. |
| 5a | Visual cache | PASS | `library-at-night.json` matches; `acceptVisual` returns `accepted`. |
| 5b | Piece cache | PASS | `sketch-pad.json` reads/writes `a-sketch-pad`, `recordedAt` 2026-12-03T19:24:20.831Z, passes `PieceCacheEntrySchema` and validate. Not_Yet birth entry `birth/sketch-pad.json` exists. |
| 6 | Demo path from cache alone | PASS (by tests) | Not verified in a browser: judge tour once, Dev News "You're up to date.", "Early result" label, extinction in the slider, environment Undo, fact deletion. |
| 7 | `/api/health` | PASS (by unit test) | `handle-health.test.ts` passes; live endpoint not called. |
| 8 | No custom cursor, logos or keys | PASS | No `cursor: url(`/`cursor: none`; only a fake `sk-ant-` key in a test; `.env` ignored, `.kiro` not. |

### FAILs and fix
None.

### Fixes applied in this run
None.

### Status
Latest run is PASS. `npm test`, `npm run validate` and `npm run build` exit 0 with no environment variables set. Warning: set `PUBLIC_SITE_URL` to an https URL in Vercel so the landing QR renders.

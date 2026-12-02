# Demo_Keeper report

Checks follow `.kiro/agents/demo-keeper.md`, run by hand (no sub-agent). No `ANTHROPIC_API_KEY` in the shell, `.env` not read, no network AI calls, no cache file written.

## Run 1

| # | Check | Result | Evidence |
|---|-------|--------|----------|
| 1 | `npm run build` and `npm test` | PASS | build "Complete!", service worker written with 68 files. `npm test`: 222 files, 2525 tests passed. |
| 2 | `npm run validate` | PASS | "validate: OK (27 files validated)": 3 visual genomes, 3 demo genomes, 7 birth, 9 mutate and 1 visual cache entries, week file, news snapshot, requests. |
| 3 | Birth cache complete | PASS | All six Demo_Path_Requests match an entry by Cache_Key ("a 7-minute workout", "track what I spend", "tech news without the feed", and the three `request-bar.suggestion-*` texts). Every entry has a non-empty `recordedWith` (`claude-sonnet-5-5`) and an ISO UTC `recordedAt`. |
| 4 | Mutation cache complete | PASS | 11 genomes (3 demo, 6 from birth entries, 2 Week_Incumbents) map to 9 distinct Genome_Content_Keys. Each has an entry with valid `recordedWith` and `recordedAt`. Both Week_Incumbents (`7-minute-workout-v1`, `spending-v1`) share keys with demo genomes. `src/demo/week/simulated-week.json` exists. |
| 5 | Visual cache complete | PASS | `library-at-night.json` matches "make it feel like a library at night". Metadata valid. Gene_Changes on `DEFAULT_VISUAL_GENOME` give `acceptVisual` = `accepted` (AA, no locked gene touched). |
| 6 | Demo path from cache alone | PASS (by tests and HTTP, not a live browser) | Dev server with an empty key: `/`, `/os`, `/os/kit` return 200 and the landing holds "Open ClayOS". The flows (judge tour, three births, Dev News end state, Mutate now with "Early result", not-yet and unborn species, time slider with extinction, visual generations and locked genes, environments with Undo, "What I know about you") are covered by the passing suite, e.g. `JudgeTourCard`, `TimeSlider`, `EnvironmentMenu`, `MemoryWindow` tests. A manual click-through before recording the video is still advised. |
| 7 | `/api/health` | PASS | `{"primary":{"name":"claude-sonnet-5-5"},"fallback":{"name":"claude-haiku-5-5"},"cacheOnlyMode":true,"apiKeyConfigured":false,"aiRequestsToday":0,...}` |
| 8 | No custom cursor, logos or keys | PASS | `cursor: url(` / `cursor: none` appear only in `scripts/validate.test.ts` fixtures; no `sk-ant-` string in tracked sources; `.env` is not tracked (only `.env.example`); `public/` holds only our icons. |

FAILs: none. No fixes were needed, and nothing needs the user's real key.

Note: `astro preview` does not work with the Vercel adapter, so check 7 used `astro dev` with `ANTHROPIC_API_KEY` set empty.

## Latest run: Run 1, every check PASS

# Kiro credits log

Hackathon bonus credits: 4,000, expiring about 33 days after Nov 29, 2026.
These numbers also feed the "How Kiro built ClayOS" section of the write-up.

| Spec | Phase | Model in Kiro | Credits | Running total |
|---|---|---|---:|---:|
| 1 · core-foundation | requirements, design and tasks (two review rounds) | Claude Opus 5.5 | 105 | 105 |
| 1 · core-foundation | 13 tasks, every optional test included: 49 test files, 1,140 tests passing | Claude Sonnet 5.5 | 413 | 518 |
| 2 · desktop-shell | requirements, design and tasks (one review round, plus a design sync) | Claude Opus 5.5 | 159 | 677 |
| 2 · desktop-shell | 18 tasks run in one pass (Run all tasks, 36 min): 78 test files, 1,407 tests passing | Claude Sonnet 5.5 (Medium effort) | 134 | 811 |
| 2 · desktop-shell | three polish fixes found by opening the build in a browser | Claude Sonnet 5.5 (Medium effort) | 2 | 813 |
| 3 · app-birth | requirements, design and tasks (one review round: honest recorded cache, demo daily ceiling) | Claude Opus 5.5 (High effort) | 79 | 892 |
| 3 · app-birth | 18 tasks in one pass (58 min), including recording the real demo cache and a live Hacker News snapshot; then a preview build and a "born just now" label fix: 99 test files, 1,573 tests passing | Claude Sonnet 5.5 (Medium effort) | 136 | 1,028 |
| 4 · evolution-engine | requirements, design and tasks, with a mutation-critic review gate before any engine code | Claude Opus 5.5 (High effort) | 82 | 1,110 |
| 4 · evolution-engine | 17 tasks: three mutation-critic review rounds (one REJECT and seven REVISE items fixed before building), the pure engine, `/api/mutate`, the live trial, the Evolution lab and nine real Mutation_Cache entries: 133 test files, 1,839 tests passing | Claude Sonnet 5.5 (Medium effort) | 263 | 1,373 |
| 4 · evolution-engine | two polish rounds found by running a live trial in a browser: plurals, result card, lab layout, close-result message | Claude Sonnet 5.5 | 7 | 1,380 |
| 5 · visual-dna | requirements, design and tasks (one review round: honest "Example" labels for the shipped looks, a record-only flag so the demo's recordings stay untouched) | Claude Opus 5.5 (High effort) | 126 | 1,506 |
| 5 · visual-dna | 14 tasks in one pass (48 min): one acceptance gate for every look, `/api/visual`, the pure look detector, the Visual DNA window and a real recording of "make it feel like a library at night"; then two wording fixes: 158 test files, 2,067 tests passing | Claude Sonnet 5.5 (Medium effort) | 138 | 1,644 |
| 6 · environments-memory-pilot | requirements, design and tasks (one review round: the calendar keeps only start and end times, looks change only through the visual acceptance gate) | Claude Opus 5.5 (High effort) | 115 | 1,759 |
| 6 · environments-memory-pilot | 16 tasks in one pass (72 min): environments from the clock and an imported calendar, "What I know about you" with delete-cascade, Focused / Free, "Start your own ClayOS", "Share my week", the pilot note and the deploy-by-hand guide: 192 test files, 2,323 tests passing | Claude Sonnet 5.5 (Medium effort) | 203 | 1,962 |
| 6 · environments-memory-pilot | three polish fixes found in a browser: births counted only inside the week, an honest Night reason, a taller Settings window | Claude Sonnet 5.5 (Medium effort) | 9 | 1,971 |
| 7 · demo-and-polish | requirements, design and tasks (honest labels for the simulated week, a QR placeholder until the real address exists) | Claude Opus 5.5 (High effort) | 90 | 2,061 |
| 7 · demo-and-polish | 17 tasks in one pass (2 h 11 min): landing page, judge tour, installable PWA with a service worker, `npm run simulate-week` with the real engine, the "Simulated week" time slider, a polish pass and a demo-keeper run with every check passing: 222 test files, 2,525 tests passing | Claude Sonnet 5.5 (Medium effort) | 212 | 2,273 |
| 8 · extras | requirements, design and tasks (requirements drafted outside Kiro because typed input wasn't available that day, and the file says so; design and tasks by Kiro; one start on Auto cancelled) | Claude Opus 5.5 (High effort) | 64 | 2,337 |
| 8 · extras | tasks 1 to 19 in four runs (Kiro closed once mid-run): hybrids, Español, voice requests, model-written pieces in a sandbox, end-to-end encrypted phone sync, README and a demo-keeper run with every check passing; task 19.0 was added after a real recording hit the 4,096-token output limit: 258 test files, 2,815 tests passing | Claude Sonnet 5.5 (Medium effort) | 109 (runs 2 to 4; run 1 not shown) | 2,446 |
| 8 · extras | task 20: two fixes found by opening the build in a browser (the recorded piece bound to the wrong species, a false environment notice on first open): 2,818 tests passing | Claude Sonnet 5.5 (Medium effort) | 17 | 2,463 |
| 8 · extras | task 21: the three decorative dots removed from every title bar, after a user test found they did nothing | Claude Sonnet 5.5 (Medium effort) | 5 | 2,468 |
| 8 · extras | task 22: born apps compose their own layout from new kit options instead of copying a template, with a variety check over many births | Claude Sonnet 5.5 (Medium effort) | 19 | 2,488 |
| 9 · os-layer | requirements, design and tasks (requirements drafted outside Kiro, after a user test said ClayOS didn't feel like an operating system; design and tasks by Kiro) | Claude Opus 5.5 (High effort) | 88 | 2,575 |
| 9 · os-layer | 20 tasks in one pass (1 h 45 min): desktop icons, minimize and maximize, the Launcher (Cmd+K) in place of the request bar, CSS wallpapers in the visual genome, the clock piece, strings and accessibility, README and a demo-keeper run: 284 test files | Claude Sonnet 5.5 (Medium effort) | 188 | 2,763 |
| 9 · os-layer | task 21: the Launcher redesigned as one Spotlight-style card, after a user test found it ugly: 284 test files, 3,077 tests passing | Claude Sonnet 5.5 (Medium effort) | 9 | 2,773 |
| 9 · os-layer | task 22: one focus indicator in the Launcher field (the global focus ring moved into a cascade layer so the field can drop it): 285 test files, 3,078 tests passing | Claude Sonnet 5.5 (Medium effort) | 4 | 2,777 |

Spec 8's first run (tasks 1 to 12, 1 h 31 min) ended when Kiro closed and showed no credit estimate, so the totals above leave it out.

Remaining: about 1,223, less whatever that first run used.

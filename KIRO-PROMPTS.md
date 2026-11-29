# ClayOS: how to build it with Kiro (hackathon version)

This folder is the start of the repo. It includes:
- **7 steering docs** (`.kiro/steering/`): product, tech, structure, genome format, design language, voice and security.
- **3 hook files** (`.kiro/hooks/`): validate genomes, run tests after every task, block custom cursors.
- **2 custom agents** (`.kiro/agents/`):
  - `mutation-critic` reviews every mutation;
  - `demo-keeper` checks that the judges' demo path works.
- **MCP** (`.kiro/settings/mcp.json`): the `fetch` server, so Kiro can read up-to-date docs.
- **Our own Kiro Power** (`powers/clayos-genome/`): lets anyone write ClayOS genomes, which makes the format an open standard that outlives the hackathon.
- **The demo's visual genomes** and the repo basics: MIT license, `.gitignore`, `.env.example` and README.

**Hackathon rule:** Kiro writes all the code, not Claude Code. Insufficient use of Kiro means disqualification.

## 1. Setup (no credits spent)

1. **Repo:** create a **public** GitHub repo called `clayos` and push this folder as is, `.kiro` included. Check that the MIT license shows in the About section.
2. **Anthropic API key:** create it in the Anthropic Console (console.anthropic.com), where your $100 of API credit is. Before anything else, set a **monthly spend limit** there (for example $30), so the public link can never drain the credit, and check when the credit expires. Put the key in a `.env` copied from `.env.example`. Never commit `.env`.
3. **Design images:** export the three canvas artboards as PNG into `docs/design/`, named:
   - `desktop.png`
   - `evolution-lab.png`
   - `visual-dna.png`
4. **MCP:** install `uv` (`brew install uv`), which provides the `uvx` the `fetch` server uses.
5. **Open the folder in Kiro** and check:
   - Steering: 7 documents. If Kiro offers "Generate Steering Docs", **don't use it**.
   - Hooks: 3 files.
   - Agent selector (below the chat): `mutation-critic` and `demo-keeper`.
   - MCP: `fetch` connected.
6. **Power:** Powers panel → Add Custom Power → Import power from a folder → pick `powers/clayos-genome`.
7. **Kiro CLI:** install it from kiro.dev. You'll use it to run `demo-keeper` from the terminal before submitting.

**To save credits:**
- One spec at a time.
- Fix `requirements.md` and `design.md` by editing them directly before asking for tasks.
- Run tasks in order.
- If a hook fails before `package.json` exists, ignore it.

## 2. Credits, scope and schedule (updated Nov 29: credits arrived, full scope)

The credits arrived on Sunday, November 29, and the decision is to build **ClayOS complete, with no cuts**. The specs are ordered so the core works early and every later spec builds on a working system. Nothing is skipped; if time gets tight, the last extras simply arrive later in the week.

### Credit budget
- Write down the credits used after every spec in `docs/credits.md` (it also feeds the "How Kiro built ClayOS" numbers).
- Rough budget for the 4,000 credits: Specs 1–4 up to 1,800, Specs 5–7 up to 1,400, Spec 8 up to 500, and 300 kept in reserve for fixes.

### Which model to use in Kiro
Credit multipliers (Kiro model list, Nov 2026): Auto 1.0x, Claude Sonnet 5.5 1.3x, Claude Opus 5.5 2.0x, Claude Haiku 5.5 0.06x (up to 100K tokens).
- **Opus 5.5** for what decides the quality of everything else:
  - generating every spec's requirements, design and tasks;
  - executing the hardest parts: Spec 4 (evolution engine) and Spec 8 items 4 and 5 (sandboxed AI-written pieces and encrypted sync);
  - debugging when Sonnet gets stuck twice on the same problem.
- **Sonnet 5.5** for executing the rest of the tasks (UI, kit pieces, endpoints, landing). It's faster and cheaper, and close to Opus on many coding tasks.
- **Haiku 5.5** for tiny jobs: renaming, copy fixes, quick questions about the code.
- Use the **Effort** slider in the model panel: high for Opus on hard work, medium for routine tasks.
- After Spec 1, check `docs/credits.md`. If there's room in the budget, use Opus for more specs; if it's going fast, move more work to Sonnet.

This is only the model that builds ClayOS inside Kiro. The model inside the app stays Claude Sonnet 5.5 through the Anthropic API, because apps must be born in seconds.

### Schedule
- **Sunday 29:** redeem the code, finish the setup (repo, Vercel, Anthropic key with spend limit, PNGs, `uv`, power, Kiro CLI), and run **Spec 1**.
- **Monday 30:** **Specs 2 and 3**. First deploy to Vercel.
- **Tuesday 1 (afternoon and night):** **Specs 4 and 5**.
- **Wednesday 2 (afternoon and night):** **Spec 6**. Pilot version live by Wednesday night.
- **Thursday 3:** **Spec 7**, then **Spec 8** (extras, in order). Pilot from Thursday to Friday noon.
  - **23:00: safety draft.** Submit the complete Devpost form with a rough screen recording as the video (you can keep editing until the deadline).
- **Friday 4:**
  - **until 11:00:** last extras and fixes, then **feature freeze**; after that only fixes and `demo-keeper`;
  - **11:00–14:00:** record and edit the video;
  - **by 16:00:** write-up with the pilot results and final submission (deadline 19:00).

**Safety every day:** push to GitHub at the end of each session. Vercel keeps every deployment, so if a deploy breaks the demo, roll back to the last good one.

### Optional extra: ClayOS booting on Linux (for the video only)
If there's time after the freeze: a full Time Machine backup, Fedora Asahi Remix on a new partition, and a kiosk session (`cage` + Firefox in kiosk mode) that boots straight into the deployed ClayOS. In the video, describe it honestly: "ClayOS's layer booting straight from Linux on a Mac". If anything gets complicated, drop it.

## 3. The specs, in order

For each one: create a new spec (Feature, requirements first) and paste the prompt.

### Spec 1 — `core-foundation`
```
Create the foundation of ClayOS following the steering docs (product, tech, structure, genome-format, security).

Scope:
- Scaffold Astro + React + Tailwind + GSAP + TypeScript with the Vercel adapter, Vitest and fast-check. Scripts: dev, build, preview, test (vitest run), validate.
- src/core/genome: Zod schema for the app genome exactly as in genome-format.md (8 kit types plus `custom`, system sources, end condition, two parents for hybrids), readable validation errors, and one fallback template per kit piece.
- src/core/visual: Zod schema for the visual genome, a WCAG contrast function, the AA check over the text pairs in genome-format.md, and genome → CSS variables. Load genomes/visual/arcilla-viva.json as the default.
- src/core/store: local-first shared data store (IndexedDB) with typed collections, read-only system-source collections, separate profiles (demo profile and "Start your own" profiles), and an in-memory version for tests.
- src/core/time: injectable clock and seeded random generator so the time slider can replay history deterministically.
- src/i18n: en.json as the source of every UI string (es.json comes in Spec 8).
- scripts/validate.ts behind `npm run validate`: validates every JSON in genomes/, src/demo/ and powers/**/references/, checks AA contrast for every visual genome, and fails if src/ contains a custom cursor.

Correctness properties to turn into property-based tests:
1. For any valid app genome, serialize → parse returns an equal genome.
2. For any genome with a block type outside the kit list (and not `custom`), validation fails.
3. For any valid visual genome, the CSS variable output contains every token exactly once.
4. Contrast(a, b) equals Contrast(b, a) and is always between 1 and 21.
5. Writing then reading any record returns the same record; writing to a system-source collection always fails; data in one profile is never visible from another.

No UI beyond a blank page that applies the default visual genome as CSS variables.
```

### Spec 2 — `desktop-shell`
```
Build the ClayOS desktop following design-language.md and the mockup #docs/design/desktop.png.

Scope:
- The OS lives at /os. Window manager: open, focus, move, resize, close, side by side. Windows stay inside the viewport.
- Top bar (wordmark, environment chip, date and time), dock (app tiles with drawn icons, new app, Evolution lab, Fossil record), notifications (title, one-sentence reason, Undo, Why this?).
- Request bar (64px, centered) with suggestion chips for requests that work well. Emits a request event.
- The kit in src/kit: list, cards, table, chart, calendar, timer, form, text. Each piece renders one genome block, has designed empty, loading, error and ended states, and emits taskStarted, step, taskFinished, abandoned, undo and search events. No piece calls the AI or the store directly.
- Kit gallery at /os/kit: every piece, in every state, under each visual genome in genomes/visual/.
- GenomeRenderer: renders any valid genome in a window, binds blocks to store collections, shows the end message, no layout shift while blocks stream in.
- GSAP motion as in design-language.md (window open/close, re-theme), with prefers-reduced-motion support.
- Seed the three demo genomes in src/demo/genomes: 7-minute-workout, spending and dev-news.

Correctness properties:
1. For any valid app genome, GenomeRenderer renders without throwing.
2. After any sequence of open, focus, resize and close, every open window has a unique z-index and at most one window is focused.
3. After any drag or resize, a window's title bar stays inside the viewport.
4. For every kit piece and every state, the kit gallery renders without throwing under every visual genome.
```

### Spec 3 — `app-birth`
```
Make apps be born from requests, following product.md, tech.md, genome-format.md and security.md.

Scope:
- An AiProvider interface in src/pages/api/_ai/ with an Anthropic adapter (@anthropic-ai/sdk, ANTHROPIC_MODEL = claude-sonnet-5-5, structured JSON output from the Zod schema, prompt caching for the fixed part of the prompt). On error, overload or retired model, retry once with ANTHROPIC_FALLBACK_MODEL (claude-haiku-5-5), then use the cache. The birth prompt includes the kit templates and the three demo genomes as examples; the model adapts the closest template instead of inventing a layout.
- POST /api/birth: classify the request as buildable, partly buildable or not yet (product.md, "What ClayOS can't build yet").
  - Buildable: validated genome, one repair attempt, then fallback template.
  - Partly buildable: genome with what fits, plus a sentence on what's missing.
  - Not yet: no genome; a friendly explanation, the closest app it can build, and the request saved as an "unborn species".
- Input validation, size cap, per-IP rate limit that never blocks cached responses. Spend guard from tech.md: the demo profile is cache-first; each "Start your own" profile has a daily cap (10 births, 20 mutations).
- GET /api/news (Hacker News API, 15-minute cache, snapshot fallback) feeding the read-only `news` source. GET /api/health (model, fallback, cache-only mode, AI requests used today).
- Response cache in src/demo/cache: the three demo requests ("a 7-minute workout", "track what I spend", "tech news without the feed") always give birth from cache.
- `npm run birth-check` over src/demo/requests.json, as in tech.md.
- Birth animation: the window opens and blocks appear one by one.
- First deploy to Vercel with the environment variables set.

Correctness properties:
1. For any request and any string returned by the model (including invalid JSON), the pipeline returns either a valid app genome or a well-formed "not yet" answer. Never anything else.
2. No response body or log line ever contains the value of ANTHROPIC_API_KEY.
3. A request over the size cap, or from a profile over its daily cap, never reaches the model.
4. With the provider failing in any way, every demo-path request is still answered from cache.
```

### Spec 4 — `evolution-engine`
```
Build the evolution engine, live mutation and the Evolution lab, following genome-format.md, voice.md and the mockup #docs/design/evolution-lab.png.

Scope:
- Fitness recording from kit events: duration, steps, finished/abandoned, undos, reopen within 2 minutes, searches. Fitness formula with regret penalties; constants in one config file.
- POST /api/mutate: genome + aggregated fitness → exactly one operator, a new genome (gen + 1) and a one-sentence hypothesis. Validated; discarded if invalid or if it touches a locked path. Cached mutations for the demo genomes.
- Trial windows by mode, exactly as in genome-format.md: real use, pilot mode, live mutation and time slider.
- "Mutate now" on every window: mitosis animation, then "Try both", showing both versions' time, steps and regret signals. The result shows the numbers, the survivor's sentence and the label "Early result (3 tasks each)".
- Selection, extinction after inactivity (fossil with cause of death), revive from fossils, lineage graph.
- Evolution lab: family tree, specimen card (Latin-style name, born, parent, habitat, why it survived, genome JSON, Lock a gene, Revert), fossil record and unborn species.
- Time recovered counter in the top bar, computed exactly as in genome-format.md and labeled as an estimate.

Correctness properties:
1. For any valid genome and any operator, the result is a valid genome or the mutation is discarded.
2. No accepted mutation changes a locked path.
3. Selection keeps the genome with the lower fitness score; ties keep the incumbent.
4. A version that is faster but has a higher regret rate can lose.
5. The lineage graph is acyclic and every non-root genome's parents exist.
6. Extinction never deletes: living genomes + fossils stays constant across extinctions and revivals.
7. Time recovered is never negative and never grows without a selection.

Use the mutation-critic agent to review the operators and the fitness formula before implementing them.
```

### Spec 5 — `visual-dna`
```
Build the complete Visual DNA of the system, following genome-format.md, design-language.md and the mockup #docs/design/visual-dna.png.

Scope:
- Visual DNA screen: generations list (Arcilla viva installed, Dusk evolved, Library asked; load genomes/visual/*.json), live preview, genes grid with lock/unlock and editing any gene by hand.
- "Ask for a mutation": POST /api/visual returns a new visual genome + reason, checked for AA contrast and locked genes; a rejected mutation explains why. Cached answer for "make it feel like a library at night".
- Visual evolution on its own: from usage signals (for example, repeated dimming at night, always enlarging text), ClayOS proposes a visual mutation with a notification, a reason and Undo.
- Re-theme by tweening CSS variables (400ms). Components never branch on the theme.

Correctness properties:
1. Every visual genome the system accepts passes AA for all text pairs in genome-format.md.
2. No accepted visual mutation, by hand, by request or on its own, changes a locked gene.
3. Applying a visual genome and then Undo restores the previous CSS variables exactly.
```

### Spec 6 — `environments-memory-pilot`
```
Make ClayOS adapt to the moment and get it ready for real people, following product.md, tech.md, voice.md and security.md.

Scope:
- Environments (morning, study, night) chosen from the clock and the calendar (.ics import, parsed on the device). Switching changes the visible apps and the look, with a notification, a reason and Undo.
- "What I know about you": every learned fact with its source, editable and deletable, including what was learned for environments and visual evolution.
- Focused / Free: a system setting (Focused by default), overridable per app, as in genome-format.md.
- "Start your own ClayOS" (an empty profile with its own apps and data, pilot mode on) and "Share my week" (anonymous aggregate numbers as a short text and JSON: apps created, tasks finished, median minutes per app, selections, unborn species, time recovered).
- A short "How to try ClayOS" note for pilot testers.
- Deploy the pilot version to Vercel and check /api/health on the live URL.

Correctness properties:
1. Every environment switch produces a non-empty explanation and an Undo action.
2. Deleting a learned fact removes it and everything derived from it.
3. A per-app Focused / Free override always wins over the system setting for that app only.
4. "Share my week" output never contains raw events, item titles or free text the user typed.
5. A new "Start your own" profile never contains demo data.

When done, ask the demo-keeper agent to check the pilot path on the deployed URL.
```

### Spec 7 — `demo-and-polish`
```
Finish ClayOS for judges, following product.md (especially "Honesty in the demo" and "Story rules"), design-language.md and voice.md.

Scope:
- Landing page at /: tagline, pitch, "Open ClayOS" (one click, no account), Install, QR code for phones, GitHub link. It is also the project website.
- Judge tour: the first time the OS opens, a dismissible card with "Try these 3 things" (ask for an app, press Mutate now, change the Visual DNA).
- Installable PWA that opens full screen (no browser bar or tabs) on desktop and phone.
- `npm run simulate-week`: runs the real evolution engine on seeded simulated users for the three demo apps and writes the demo week to src/demo (lineages, at least one extinction, fossils, a visual evolution, environment switches).
- Time slider labeled "Simulated week", playing back mutations, selections, extinctions and environment switches with their sentences.
- Polish pass: the polish checklist in design-language.md on /os and /os/kit.

Correctness properties:
1. Running simulate-week twice with the same seed produces the same lineage, fossils and visual generation.
2. The judge tour never shows again once dismissed.

When done, run the demo-keeper agent and fix every FAIL.
```

### Spec 8 — `extras`
```
Add the extras from product.md, in this order, following genome-format.md, tech.md and security.md. Each one must be finished and tested before starting the next.

1. Reproduction: two living apps have a hybrid child (one crossover, two parents in the family tree, a one-sentence reason). Property: every hybrid validates and lists both parents, and the lineage stays acyclic.
2. Bilingual UI: src/i18n/es.json with every string, and a language switch. Property: every key in en.json exists in es.json.
3. Voice requests in the request bar with the Web Speech API, falling back to typing.
4. AI-written pieces: for a "not yet" request, Claude can write a `custom` piece that runs only in a sandboxed iframe (allow-scripts only, no same-origin, CSP with no network), talks through postMessage, and is validated before it's shown. An unborn species can be born this way. Property: a custom piece can never read the store or make a network request.
5. Live phone: pair a phone by QR; data is encrypted on the device and synced through /api/sync, which stores only ciphertext. Property: the server never receives plaintext.
```

## 4. Before submitting (checklist)

- [ ] **Eligibility:** be of legal age where you live. Uruguay is neither listed nor excluded; confirm with the contact in the rules.
- [ ] Public GitHub repo, license visible in About, `.kiro` at the root and not ignored.
- [ ] Safety draft submitted Thursday at 23:00; final version submitted Friday by 16:00.
- [ ] App deployed, no login, free and working until **January 29, 2027**.
- [ ] `/api/health` OK and `demo-keeper` (from Kiro CLI) with no FAILs.
- [ ] Video under 3 minutes, public on YouTube, showing ClayOS on computer and phone. No third-party logos and no copyrighted music: use royalty-free music or none.
- [ ] Real pilot results, presented as a small pilot (no exaggeration), with names only if each person agreed.
- [ ] Devpost write-up in English, with a "The problem" section (with sources) and a "How Kiro built ClayOS" section. It must cover:
  - IDE and CLI;
  - specs with property-based tests;
  - steering, hooks, the 2 custom agents, our own power and MCP;
  - the numbers: specs, tasks, properties and how many times the hooks ran.
- [ ] Category: Frankenstein.
- [ ] Bonus prizes (all on the submission form; deadline December 4, 2:00 pm PT):
  - **Best Demo ($1,000):** nothing to fill in. It goes to the best Presentation score among the top 10% overall.
  - **Best Startup Project ($10,000):** needs an eligible startup profile. You confirm you are the founder and give your LinkedIn and a startup website: use the ClayOS landing page at `/`. Have your LinkedIn up to date, with ClayOS listed. The sponsor decides eligibility.
  - **Best Student Project ($1,500 + 1 year of Kiro Pro Max):** you must currently attend a recognized academic institution (student email, year, degree, school; they may ask for proof of enrollment). Only tick it if that's true today. Ask Devpost this weekend (message below) and follow their answer.
  - **Bonus Blog (2,000 Kiro credits):** a public post about Kiro and ClayOS on any blog platform, saying it was written as part of the Kiroween 2026 hackathon. Paste the URL.
  - **Social Blitz (3 months of Kiro Pro+):** a post that **starts** with `#KiroweenHackathon26`, about your favorite thing in Kiro and how it changed the way you build. They reward original thinking over AI-written text, so write it yourself. Paste the link.

### Message to Devpost about Best Student Project
> Hi! I'm entering Kiroween 2026 as a solo participant from Uruguay. I graduated from a technical high school (UTU) in November 2026 and I'm enrolling at university (Universidad de la República) in 2027. Would I be eligible for the Best Student Project prize? Thanks!

## 5. What to show of Kiro in the video

- A spec: EARS requirements and the correctness properties.
- A hook in action: save an invalid genome and watch `npm run validate` fail.
- `mutation-critic` rejecting a mutation that "is faster but hides information".
- The `clayos-genome` power writing a new app.

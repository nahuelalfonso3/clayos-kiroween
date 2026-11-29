---
inclusion: always
---

# ClayOS — tech stack

Use the latest stable versions. Check current docs (MCP) before using an API you are not sure about.

## Stack
- **Astro** as the app shell and server endpoints, deployed on **Vercel** with the Vercel adapter.
- **React** for the whole desktop, mounted as one island (`client:only="react"`).
- **Tailwind CSS**, reading every color, font, radius, shadow and duration from CSS variables generated from the visual genome. No hard-coded hex values in components.
- **GSAP** for motion: window open/close, mitosis, extinction, re-theme transitions, time slider playback.
- **TypeScript** everywhere, `strict: true`.
- **Zod** for every schema (app genome, visual genome, AI responses, store records). Derive JSON Schema from Zod for the AI's structured output.
- **Vitest + fast-check** for unit and property-based tests.
- **IndexedDB** (via a tiny wrapper such as idb-keyval) for local-first persistence.
- **PWA**: installable, offline shell, cached demo responses. Manifest `display: "fullscreen"` with `display_override: ["fullscreen", "standalone"]`, so once installed it opens with no browser bar or tabs and looks like a desktop, not a web page. Also runs full screen in a Linux kiosk session (see the optional boot demo in `KIRO-PROMPTS.md`).

## AI
- Provider: Anthropic's Claude API through the official `@anthropic-ai/sdk`, called **only from server endpoints** (`src/pages/api/*`), never from the browser.
- Model from env `ANTHROPIC_MODEL` (default `claude-sonnet-5-5`), with `ANTHROPIC_FALLBACK_MODEL` (default `claude-haiku-5-5`) when the main one errors, is overloaded or is retired. The app must keep working until January 29, 2027. Check current Anthropic docs (MCP `fetch`) before using an API detail you're not sure about.
- Keep all model access behind one small `AiProvider` interface in `src/pages/api/_ai/`, so the provider can be swapped without touching callers.
- Get structured JSON from the model with a schema (the SDK's structured output support, or tool use with an input schema derived from Zod), then validate with Zod. Invalid → one repair attempt → fallback template. The UI never shows raw AI output.
- **Quality, not invention:** the birth prompt includes the kit's templates (one per app type) and three complete example genomes from `src/demo/genomes/`. The model picks the closest template and adapts it, instead of inventing a layout from scratch.
- Use prompt caching for the long, unchanging part of the prompts (instructions, templates, examples): it lowers cost and latency.
- Every endpoint has a timeout, returns typed errors, and falls back to `src/demo/cache/*.json` when the spend cap is reached, the model is gone or the network fails. The whole judges' demo path must work from cache alone.
- Send the minimum context: the genome, aggregated fitness numbers, and the request. Never raw personal data.

## Endpoints
- `POST /api/birth` → request text + store schema → new app genome.
- `POST /api/mutate` → genome + fitness summary → one mutation (new genome + hypothesis).
- `POST /api/visual` → visual genome + request or usage summary → new visual genome + reason.
- `GET /api/news` → top programming stories from the Hacker News API (`https://hacker-news.firebaseio.com/v0/`), cached for 15 minutes, with a cached snapshot as fallback.
- `GET /api/health` → model reachable, fallback in use, cache-only mode, and AI requests used today. Used before recording the video, during the pilot and during judging.

## Spend guard (the public link is open until January 29, 2027, and every call costs money)
- The demo profile is **cache-first**: it only calls the model for requests that aren't cached.
- Each "Start your own" profile has a daily cap (10 births, 20 mutations); past it, ClayOS says so kindly and offers cached examples.
- Per-IP rate limit on all AI endpoints, never applied to cached responses.
- A hard monthly spend limit is set in the Anthropic Console. When it's reached, ClayOS falls back to cache and says so kindly.

## Extras
- **Voice requests:** the Web Speech API in the browser where available; typing always works.
- **Calendar:** `.ics` import, parsed on the device; nothing is uploaded.
- **AI-written pieces:** Claude writes a self-contained piece (HTML + JS) for a `custom` block. It runs only in a sandboxed iframe (`sandbox="allow-scripts"`, no same-origin, a strict CSP with no network), talks to the host only through `postMessage`, and is validated before it's shown.
- **Live phone sync:** pair devices with a QR code; data is encrypted on the device (Web Crypto) and synced through `POST/GET /api/sync`, which stores only ciphertext in a small key-value store (for example Upstash Redis from the Vercel Marketplace). The server can never read it.
- **Bilingual UI:** `src/i18n/en.json` and `es.json`; English by default.

## Scripts
- `npm run birth-check` → sends the 30 varied requests in `src/demo/requests.json` to `/api/birth` and reports how many came back buildable, partly buildable or not yet, and whether every genome validated. Needs a key; run it by hand while tuning the birth prompt. Target: at least 90% valid and sensible.
- `npm run simulate-week` → runs the real evolution engine on seeded simulated users and writes the demo week to `src/demo/`. The demo week is never hand-written.

## Commands (keep these names; hooks depend on them)
- `npm run dev`, `npm run build`, `npm run preview`
- `npm test` — all tests, single run, no watch mode (`vitest run`)
- `npm run validate` — validates every file in `genomes/` and `src/demo/` against the schemas, checks contrast of every visual genome, and fails on custom cursors (`cursor: url(` or `cursor: none`) anywhere in `src/`.

## Rules
- No custom cursor, ever. The system cursor stays.
- Prefer platform features and small libraries over big dependencies.
- Deterministic core: inject clock and random seed so evolution can be replayed by the time slider and tested.

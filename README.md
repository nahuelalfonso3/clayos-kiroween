# ClayOS

**An operating system made of clay: it molds itself to you.**

Every operating system gives everyone the same apps. ClayOS grows its own for you, and keeps evolving them, and itself. Apps are born from what you ask for and evolve like living beings: the version that works best for you survives.

Built for Kiroween 2026 (Frankenstein category) with [Kiro](https://kiro.dev): an OS stitched to Darwinian evolution, with an LLM as the mutation operator.

> Work in progress. Live demo, video and full write-up coming before December 4, 2026.

## Run locally
```bash
cp .env.example .env   # add your Anthropic API key
npm install
npm run dev
```

## Deploy to Vercel
1. Import the repository in Vercel.
2. Keep the Astro framework preset and the build command `npm run build`.
3. Leave the Node version to the `engines` field of `package.json` (`>=22.23.4`). After the first build, check the resolved major version in the build log.
4. In Project Settings → Environment Variables, set these four variables:

   | Variable | Value | What it does |
   | --- | --- | --- |
   | `ANTHROPIC_API_KEY` | your key (never commit it) | Lets the server endpoints call Claude. Empty means Cache_Only_Mode: ClayOS answers from the cached demo responses only. |
   | `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | The main model. |
   | `ANTHROPIC_FALLBACK_MODEL` | `claude-haiku-5-5` | Used when the main model errors, is overloaded or is retired. |
   | `CLAYOS_CACHE_ONLY` | `true` | Never call a model; answer only from the cache. Leave empty to allow model calls. |

5. Before sharing the link, set a hard monthly spend limit in the [Anthropic Console](https://console.anthropic.com).
6. Keep the key only in Vercel and in a local `.env`. Never put it in code, tests or commits.
7. Deploy.
8. Open `/api/health` on the deployed site and check the models, `cacheOnly` and the number of AI requests used today.

To check the production build locally, run:
```bash
npm run build
npm run preview
```

## Site URL and QR code
`PUBLIC_SITE_URL` is the one config value for the public address of the site. Set it in Vercel and in a local `.env`. It is read at build time, so rebuild after changing it.

The landing page (`/`) shows a QR code so a phone can open the site. Until `PUBLIC_SITE_URL` is an `https` URL, the landing shows the QR placeholder instead of a code, and the build logs a warning.

## The simulated week
The demo profile opens with a week of history and a time slider in the Evolution lab. That week is always labeled **"Simulated week"**. It is not real use and not a pilot result.

It is produced by the real evolution engines running on simulated use, and is never written by hand:

```bash
npm run simulate-week                      # regenerate the week with the default seed
npm run simulate-week -- --seed=42         # same, with your own seed (a whole number, 0 to 4294967295)
npm run simulate-week -- --record          # by hand, with a key: ask the model once for each incumbent without a cached mutation and store it
```

A normal run never reads `ANTHROPIC_API_KEY` and makes no network call. The same seed gives the same week. `--record` needs a key and writes the answers to the mutation cache so the week replays from cache alone.

### Refreshing the recorded demo
Run these in this order:

```bash
npm run record-cache
npm run simulate-week -- --record
npm run validate
```

## Install ClayOS
ClayOS is an installable PWA. Once installed it opens full screen, with no browser bar or tabs. It is an AI-native OS shell running on the web, not a kernel or a full operating system. The shell and the cached demo responses work offline.

- **Desktop browser (Chrome, Edge):** open `/`, then press the **Install** button on the landing page, or use the browser menu (Install ClayOS / Install app).
- **Android:** open the site in Chrome and accept the install prompt, or choose Install app from the menu.
- **iPhone (Safari):** tap Share, then **Add to Home Screen**.

Pilot testers: see [How to try ClayOS](./docs/PILOT.md).

## How Kiro built it
Specs, steering docs, hooks, custom agents and MCP settings live in [`/.kiro`](./.kiro). The [`clayos-genome`](./powers/clayos-genome) Kiro Power lets anyone write apps for ClayOS.

## License
MIT

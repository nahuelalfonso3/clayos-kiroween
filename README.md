# ClayOS

**An operating system made of clay: it molds itself to you.**

Every operating system gives everyone the same apps. ClayOS grows its own for you, and keeps evolving them, and itself. Apps are born from what you ask for and evolve like living beings: the version that works best for you survives.

Built for Kiroween 2026 (Frankenstein category) with [Kiro](https://kiro.dev): an OS stitched to Darwinian evolution, with an LLM as the mutation operator.

> **Live demo:** [clayos-kiroween.vercel.app](https://clayos-kiroween.vercel.app). Demo video coming before December 4, 2026.

## The desktop

You ask for things through the Launcher, and the desktop stays free for your apps.

### Desktop icons
Every app you own has an icon on the desktop, laid out on a grid. Drag an icon to rearrange it. Double-click it, or tap it on a touch screen, to open the app. With the keyboard, move between icons with the arrow keys and press Enter to open one. System apps such as Settings have no icon.

### Window controls
- **Minimize** sends a window to the Dock. Pick it there to bring it back.
- **Maximize**: double-press the title bar, or use the **…** menu. The same gesture, or **Restore** in the menu, returns the window to its old size.
- **Move**: drag the title bar with a mouse, a finger or a pen. Dragging a maximized window pulls it out of maximized.

### The Launcher
The Launcher is where requests go. Open it with the **+** tile in the Dock, with Cmd+K (Mac) or Ctrl+K (Windows and Linux), or by typing in the search field in the Top Bar. It has a request field, suggestion chips and a microphone where the browser supports one. It also searches your apps. A request about looks (a color, a wallpaper, a mood) goes to Visual DNA instead of creating an app. You can also ask ClayOS a question, and turn any answer into an app with **Make it an app**.

### Wallpapers
The wallpaper is part of Visual DNA, so it is a gene like the rest. Edit it by hand in the Visual DNA tile, or ask for one: "a forest at night wallpaper". Every change comes with a reason and Undo. If a wallpaper would make desktop text hard to read, ClayOS says so and doesn't apply it.

### The clock
The clock is a kit piece. Ask for one in the Launcher, for example "a clock for Montevideo and New York", and it shows the time in each place.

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

## Extras: how to try them in the demo

### Hybrids
Open the Evolution lab, pick an app and press **Cross with…**, then choose a second app. The child inherits from both parents and shows two parents in the family tree, with one sentence of reason. **Undo** removes the hybrid.

### Español
Open Settings and change the **Language** setting: Match my system, English or Español. The whole UI switches without a reload, and your open windows stay as they are. Only ClayOS's own strings are translated. What you or the model wrote stays as written, and the landing page stays in English.

### Voice requests
Open the Launcher (the **+** tile in the Dock, or Cmd+K / Ctrl+K), press the microphone and say what you need. It shows only where the browser supports speech recognition (Chrome and Edge, for example). Typing always works. ClayOS keeps no audio and sends none, but the browser's own speech service may process it.

### Pieces written by the model
When no kit piece fits, the model can write a new one. In the Launcher, pick the chip "A sketch pad I can draw on with my finger". ClayOS says it can't grow that one yet and saves it as an unborn species. Open the Evolution lab and press **Try growing it**. The app is born with a piece the model wrote. **Remove this piece** deletes it in one click, with Undo.

A piece is one HTML document of at most 64 KB. It is checked before it is shown, then runs in an iframe with `sandbox="allow-scripts"` (never `allow-same-origin`) and a Content-Security-Policy with no network. It has no cookies, no page storage and no store access, and it talks to ClayOS only through `postMessage`.

Residual risk: a piece can still use CPU or draw something unwanted inside its own frame, until you remove it.

### Live phone
In Settings, under **Live phone**, press **Pair a phone** and scan the QR code with your phone. The phone then shows the same profile, and an app born on one device appears on the other. The pairing key and room travel only in the QR's URL fragment, which browsers never send to a server. Data is encrypted on the device with AES-GCM, and the relay stores only ciphertext it cannot read.

Without a Blob token, phone sync says it isn't set up on this server and everything else works. To turn it on, by hand:
1. In Vercel, open Storage and create a **private** Blob store, then connect it to the project.
2. Set `BLOB_READ_WRITE_TOKEN` in Project Settings → Environment Variables.
3. Redeploy.

### Recording the piece cache
The sketch pad chip is a cache-only path, so it appears only after both of its entries exist: the recorded answer for the request and the recorded piece. Record them by hand with a real key:

```bash
npm run record-cache -- --only=pieces
```

This calls the real model and writes only those two entries. If the model says the request is buildable, the script reports it and writes nothing. Run `npm run validate` afterwards.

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

# Design Document

## Overview

This spec (Spec 8) adds the five extras of `product.md`, in the order product.md gives them and the requirements keep: **Reproduction** (hybrids), the **Bilingual_UI** (English and Spanish), **Voice_Requests**, **Custom_Pieces** (AI-written pieces in a sandbox) and the **Live_Phone** (end-to-end encrypted sync). Each extra is a vertical slice that ends with a green `npm test`, `npm run validate` and `npm run build`, and none of them leaves a visible control on `/os` before it works (Requirement 1).

Everything stands on Specs 1 to 7 and reuses their code and names:

- **Spec 1 (`clayos-foundation`):** `AppGenomeSchema`/`parseAppGenome`, `BlockSchema` (its `custom` option already requires `piece`), `KIT_TYPES`; `DataStore`, `CollectionSchema`, `StoreRecordSchema`, `createInMemoryStore`, `DEMO_PROFILE_ID`, `isOwnProfileId`; `Clock`, `Random` (`createRandom`); `VALIDATION_REGISTRY`/`routeFile` in `scripts/validation-registry.ts`; the core boundary, determinism and custom-cursor scans in `scripts/scans.ts`.
- **Spec 2 (`clayos-desktop`):** the `Desktop` island, `ProfileDesktop`, `GenomeRenderer` with `resolveBlocks` and `STILL_GROWING_KEY` (`block.custom.growing`), `KitPieceProps`, the `RequestBar` and its Suggestion_Chips, the `NotificationCenter` and `ShellNotification` (title, reason, explanation, undo), `createTranslator` over `src/i18n/en.json` with its `{name}` and `{name:one|other}` Placeholders, `appTitle`, `motion.ts`.
- **Spec 3 (`clayos-birth`):** the `AiProvider` seam and `FakeAiProvider`, `createAnthropicAdapter`, `readServerEnv`, `respond`/`typedError`/`readCapped` in `_ai/http.ts`, `redact`, `logLine`; `checkModelBound`, `checkRateLimit`, `UsageStore`/`InMemoryUsageStore`, `instanceUsage`, `DEMO_DAILY_CEILING`, `isCacheOnly`; `BirthAnswerSchema`, `NotYetAnswerSchema` (with its `needs`, the Needs_Sentence), `CacheEntrySchema`/`lookupCache`/`cacheKey`, `toSpecies`, `stamp`; the Bundled_Cache (`src/ai/bundled-cache.ts`), the Birth_Client, `INTERNAL_COLLECTIONS`, `isBindableGenome`, `APPS_COLLECTION`/`UNBORN_COLLECTION`, `scripts/record-cache.ts` with `parseRecordOnly`/`RECORD_GROUPS`.
- **Spec 4 (`clayos-evolution`):** `Specimen`, `EvolutionState`, the `addNewborn`/`removeNewborn` inputs, `lineageGraph`/`isAcyclic`/`nextVersion`, `valueAt`/`deepEqual`/`lockedOrderChanged`, `Translate`, `latinName`, `buildLabModel`, `FamilyTree`, `SpecimenCard`, `UnbornList`, the Fitness_Recorder and the Mutation_Operators (which already preserve `custom` blocks and never add one).
- **Spec 5 (`clayos-visual-dna`):** `toCssVariables`/`cssVariablesToRootRule` and the theme applier (the Piece_Frame receives the same CSS variables).
- **Spec 6 (`clayos-adapt`):** the `Settings_Window`, the Device_Record (`createDeviceRecordStore`, `DeviceRecordSchema`, `resolveActiveProfile`), the Own_Profile (`startOwnProfile`), `SHELL_COLLECTIONS`/`defineShellCollections`, the Profile remount pattern.
- **Spec 7 (`clayos-judges`):** `qrSvg` in `src/pages/_landing/qr.ts` (pure, over `uqr`), the Simulated_Labels, the demo-keeper agent and the Demo_Keeper_Run.

Six commitments shape the design:

1. **Pure core for every decision.** The Crossover, the Piece format and Piece_Check, the Piece_Messages schema, the Sync_Envelope schema, the Sync_Snapshot merge and the pairing link codec live in `src/core/` with no DOM, `fetch`, clock or global randomness. The existing scans cover them with no change.
2. **The model never writes code that runs in the page.** A Piece runs only inside the one Piece_Frame builder's iframe: `sandbox="allow-scripts"`, an opaque origin, ClayOS's CSP first in the document, data in through `data` messages, five message kinds out, each parsed with Zod.
3. **The server never sees plaintext or keys.** Pairing material travels only in the QR's URL fragment; the server stores Sync_Envelopes it validates by shape and length only, in a private Vercel Blob with a 60-day TTL.
4. **The demo path stays offline-safe.** Hybrids need no model call. The piece demo answers from the Piece_Cache bundled into `/os`, and its Suggestion_Chip appears only when both recorded entries exist. Voice is optional by feature detection. Sync is off without `BLOB_READ_WRITE_TOKEN`.
5. **One translator, swapped live.** A React context holds the translator and the `Intl` locale for the UI_Language, so a language change re-renders the tree without a reload and without touching windows or the store.
6. **Built in order, each extra shippable.** The module map and the tasks follow Reproduction → Bilingual_UI → Voice_Requests → Custom_Pieces → Live_Phone; controls of a later extra are absent until its slice lands.

### Research summary

Checked against the installed packages, the current code and current docs while writing this design (`tech.md`).

- **Vercel Blob for the sync relay.** The SDK's `put(pathname, body, options)` takes `access: 'private'` or `'public'`, refuses to overwrite an existing pathname unless `allowOverwrite: true` is passed, accepts an `ifMatch` ETag for conditional writes (throwing `BlobPreconditionFailedError` on a mismatch), and reads the token from `BLOB_READ_WRITE_TOKEN` unless one is passed. `ttlDays` on a write deletes the blob automatically after that many days. ([Vercel Blob SDK](https://vercel.com/docs/vercel-blob/using-blob-sdk)) Overwritten private blobs can be served from cache for up to 60 seconds; `get(pathname, { access: 'private', useCache: false })` gives a read that reflects the latest write (SDK 2.6.1 or later; 2.9.0 is current on npm). ([Vercel changelog: consistent reads](https://vercel.com/changelog/vercel-blob-now-supports-consistent-reads-on-private-storage)) Content was rephrased for compliance with licensing restrictions.
  - Decision: `@vercel/blob` (latest 2.x) as the only new runtime dependency; one blob per room at `sync/<room>.json`, `access: 'private'`, `ttlDays: 60` on every write (Requirement 15.7), consistent reads, and `ifMatch` with the ETag of the read so the version check and the write are one atomic step.
- **Web Speech API.** `SpeechRecognition` (prefixed `webkitSpeechRecognition` in Chromium and Safari, absent in Firefox by default) takes a `lang`, can deliver interim results, and reports failures through `error` events with codes such as `not-allowed`, `service-not-allowed`, `no-speech`, `audio-capture`, `network`, `language-not-supported` and `aborted`. In most browsers the audio is processed by the browser vendor's speech service. ([MDN: SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition), [MDN: SpeechRecognitionErrorEvent.error](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognitionErrorEvent/error)) Content was rephrased for compliance with licensing restrictions.
- **Sandboxed `srcdoc` frames.** An iframe with `sandbox="allow-scripts"` and no `allow-same-origin` runs in an opaque origin: `event.origin` of its messages is `"null"`, a message to it must use target origin `"*"`, and it cannot reach the embedding page's storage, cookies or DOM. Without `allow-forms`, `allow-popups` and `allow-top-navigation` it cannot submit forms, open windows or navigate the top page. A `srcdoc` document inherits the embedder's CSP, so any policy `/os` gains later only tightens the frame. ([MDN: iframe sandbox](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/iframe#sandbox), [Stack Overflow: postMessage to srcdoc frames](https://stackoverflow.com/questions/58098237/can-i-use-postmessage-on-an-iframe-whos-html-is-passed-via-srcdoc-attribute)) A `<meta http-equiv="Content-Security-Policy">` applies only to content after it, so ClayOS places it first. `script-src 'unsafe-inline'` without `'unsafe-eval'` blocks `eval`, `new Function` and string timers. `default-src 'none'` covers `connect-src`, so `fetch`, XHR, WebSocket, EventSource and `sendBeacon` fail. CSP does not govern a frame navigating itself, so the design adds a check rule and a navigation tripwire for that case (see "Residual risk").
- **Web Crypto.** `crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"])`, `exportKey("raw")`/`importKey("raw")`, and `encrypt`/`decrypt` with a 12-byte `iv` and optional `additionalData` exist in every target browser and in Node 22, so the sync crypto is testable in Vitest with no polyfill. AES-GCM appends a 16-byte tag, which is why the envelope's `ct` is at least 16 bytes (Requirement 15.2). ([MDN: SubtleCrypto.encrypt](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt)) Content was rephrased for compliance with licensing restrictions.
- **Current code facts that shape the design.**
  - `createTranslator` is instantiated at module level in `GenomeRenderer`, `RequestBar`, `NotificationCenter`, `JudgeTourCard`, `TimeSlider`, `slider-model`, `ProfileDesktop` and `kit/gallery.tsx`, and about 50 shell components take `t` as a prop. Locales are hard-coded (`"en"`, `"en-GB"`, `"en-US"`) in `lab-model.ts`, `generation-label.ts`, `time-recovered.ts`, `clock-format.ts` and the `locale="en"` props in `ProfileDesktop`. `local-time.ts` and `look-detector.ts` use `"en-US"` only to compute parts, not to display, and stay as they are.
  - `CacheEntrySchema.answer` is `BornAnswerSchema` only, and both `handleBirth` and the Birth_Client stamp `hit.answer.genome`. The piece demo needs a recorded Not_Yet_Answer (Requirement 12.3), so the entry schema widens to the Birth_Answer union and both readers branch on the classification.
  - `DeviceRecordSchema` is a strict object; new optional keys with `exactOptional()` keep old records parsing.
  - The store has no per-record change time and `defineCollection` throws `collection_conflict` when a schema's fields change. So sync adds a journal in a new Internal_Collection, and hybrid metadata goes into a new `hybrids` Collection instead of new fields on `apps`.
  - Kit end conditions are `timerDone` (reported by `timer`) and `allRead` (reported by `cards`), which gives the Crossover a concrete meaning for "an End_Condition that refers to blocks of the Hybrid".

### Design decisions and deviations for review

These are restated or added where the requirements leave a gap. Items marked **(deviation)** go slightly beyond a criterion's text and should be confirmed or folded back into requirements.md.

- **Hybrid display data lives in a `hybrids` Collection.** The app genome has no title field and is strict. The Hybrid's title and Hybrid_Reason are stored as catalog keys and values in a `hybrids` record keyed by species, so they render in the current UI_Language (Requirement 6.4). The genome's `hypothesis` holds the reason rendered at birth, as model context for later mutations.
- **Block ids must stay unique.** Requirement 2.6 copies each block whole, id included, so a Cut_Pair whose child repeats a block id is rejected rather than renamed. Renaming would break `blocks.<id>` Locked_Paths.
- **Locked runs.** A Locked_Run is a maximal run of consecutive blocks of one parent that are each named by one of its `blocks.<id>…` lock paths. A cut inside a run is rejected. A non-block lock path is kept only when the child holds the same value at that path; otherwise that Cut_Pair is rejected.
- **Notifications keep the language they were posted in.** A language change re-renders every live string. Notifications already on screen hold rendered text (`ShellNotification`) and keep their words until dismissed; every new one follows the new UI_Language. **(deviation from the letter of 6.2.)**
- **Suggestion_Chips show the UI_Language but send the recorded request.** A chip's label comes from the UI_Language catalog. The request it sends is the English catalog string of the same key, so the Response_Cache and the Piece_Cache match in Spanish too and the demo path never depends on the language.
- **The landing page stays English**, but `es.json` still holds every key of `en.json`, landing keys included, because Requirement 5.1 is key-for-key.
- **Spanish locale for `Intl`:** `es-419` (Latin American Spanish). English keeps each formatter's current locale (`en`, `en-GB` for the 24-hour clock, `en-US`). Formatter options such as `hourCycle` stay as they are, so only the words and separators change.
- **Extra Piece_Check rules.** Besides every rule of Requirements 8.3 to 8.5, the check rejects `location`, `history.`, `navigation.`, `document.domain` and computed access on globals (`window[`, `self[`, `globalThis[`, `document[`, `frames[`), with the codes `navigation` and `computed-global`. CSP does not stop a frame from navigating itself, and a navigation can carry data out in its URL. **(deviation: stricter than 8.4; recommend adding these to 8.4.)**
- **Navigation tripwire.** The Piece_Frame host counts the frame's `load` events. A second load means the piece navigated. The host stops sending messages, removes the frame and the Piece, and posts a Notification with an Undo-free explanation.
- **Piece ids and Collections are the server's choice.** The model writes the piece's `name`, `html` and its choice of `reads`/`writes` among the Offered_Collections. The server sets `id` to `<species>-piece` from `toSpecies(request)`. The device adds a numeric suffix on a collision in the Piece_Store.
- **The Piece_Collection.** Growing an Unborn_Species offers the model the Profile's bindable Collections plus one fresh Collection named after the species, with fields `value` and `at`. The device defines it only when the returned Piece binds it.
- **Pieces stay small to fit the function time.** The piece prompt asks for at most 16 KB of HTML, which is well inside the 60 s function limit. The Piece_Check still accepts up to 64 KB. The repair attempt runs only when at least 25 s of the endpoint's 50 s budget remain; otherwise the answer is `piece_rejected`.
- **The joining device learns the Profile id from the first snapshot.** The QR carries only `roomId` and `key` (glossary), so the phone's Pairing holds `profileId: null` until the first Sync_Snapshot decrypts. The phone then adopts that `own-…` id. When the phone already had a different Own_Profile, its id is kept in `replacedOwnProfileId` and restored on Unpair, so nothing is lost.
- **Sync merges reload the shell state.** Host state (evolution, look, environment, settings) lives in memory, loaded from records. A merge that changes an Internal_Collection triggers the Spec 6 Profile remount, and the windows that were open are reopened. A merge that changes only app data Collections refreshes through the store subscriptions, with no remount.
- **The sync rate limit is its own bucket.** Pulls every 30 s exceed the AI limit of 20 per hour, so `/api/sync` uses a separate `InMemoryUsageStore` instance with a limit of 360 requests per IP per hour. AI counts are never touched by sync.
- **The envelope binds room and version.** The AES-GCM `additionalData` is `clayos-sync:1:<room>:<version>`, so an envelope copied to another room or replayed with another version fails to decrypt.

## Architecture

### Build order

```mermaid
flowchart LR
  R["1 Reproduction<br/>Req 2-4"] --> B["2 Bilingual_UI<br/>Req 5-6"] --> V["3 Voice_Requests<br/>Req 7"] --> P["4 Custom_Pieces<br/>Req 8-12"] --> L["5 Live_Phone<br/>Req 13-16"] --> D["Docs + Demo_Keeper_Run<br/>Req 17-18"]
  R -.gate.-> G1{{"npm test · validate · build"}}
  B -.gate.-> G2{{"npm test · validate · build"}}
  V -.gate.-> G3{{"npm test · validate · build"}}
  P -.gate.-> G4{{"npm test · validate · build"}}
  L -.gate.-> G5{{"npm test · validate · build"}}
```

Each extra lands its core module, its shell surface, its catalog keys (English first; from the Bilingual_UI onward, Spanish in the same change) and its tests, then passes the gate. The Bilingual_UI comes second, so the Reproduction keys are translated in that slice, and every later slice adds `en.json` and `es.json` keys together, which the I18n test enforces (Requirement 5.5).

### Module map (structure.md boundaries)

```
src/
  core/                                  pure: no DOM, React, fetch; time and randomness injected
    evolution/
      crossover.ts                       crossover(input): Hybrid_Proposal | No_Hybrid (Req 2, 3)      [1]
      hybrid-text.ts                     hybridSpecies, HYBRID_KEYS, hybridReasonValues (Req 3.2, 3.3) [1]
    pieces/                                                                                         [4]
      schema.ts                          PieceSchema, PieceCacheEntrySchema, PIECE_MAX_BYTES (Req 8.1, 8.7)
      check.ts                           pieceCheck(piece): { ok } | { ok:false, reasons } (Req 8.2-8.6)
      messages.ts                        PieceToHostSchema, HostToPieceSchema (Req 9.5, 9.7)
      records.ts                         recordFitsCollection(record, schema) (Req 9.6)
      piece-genome.ts                    pieceGenome(piece, request, at): AppGenome (Req 11.2)
      piece-cache.ts                     lookupPieceCache(cache, text) (Req 10.3)
    sync/                                                                                           [5]
      envelope.ts                        SyncEnvelopeSchema, base64url helpers, limits (Req 15.2)
      snapshot.ts                        SyncSnapshotSchema, buildSnapshot, mergeSnapshot (Req 14.4, 16.1)
      pair-link.ts                       encodePairFragment / decodePairFragment (Req 13.2, 13.3)
    genome/bindable.ts                   (edited) INTERNAL_COLLECTIONS += hybrids, pieces, sync-journal
  i18n/
    en.json                              (edited) new keys of every extra
    es.json                              the Spanish_Catalog (Req 5)                                   [2]
    index.ts                             CATALOGS, UiLanguage, resolveUiLanguage, localeFor, placeholders [2]
    translate.ts                         unchanged
  ai/
    piece-client.ts                      Piece_Client: Bundled Piece_Cache, then /api/piece (Req 11.2)  [4]
    sync-client.ts                       Sync_Client transport: GET/POST /api/sync (Req 14, 15)         [5]
    bundled-cache.ts                     (edited) + pieces; PIECE_DEMO_READY (Req 12.4)                [4]
  shell/
    i18n/I18nProvider.tsx                I18nContext, useI18n(): { t, lang, locale } (Req 6.2, 6.3)    [2]
    evolution-lab/
      CrossControl.tsx                   the Cross_Control on a living Specimen_Card (Req 4.1-4.3)     [1]
      lab-model.ts                       (edited) foreign parent nodes, hybrid card rows, locale (Req 4.6, 4.7)
      UnbornList.tsx                     (edited) "Try growing it" (Req 11.1)                          [4]
    hybrids/
      hybrid-birth.ts                    bornHybrid / undoHybrid, Hybrid_Write_Log (Req 4.4, 4.5)      [1]
    request-bar/
      VoiceButton.tsx                    the Voice_Button (Req 7)                                      [3]
      voice-session.ts                   voiceReducer + speech adapter seam (Req 7.2-7.5)              [3]
      RequestBar.tsx                     (edited) Voice_Button slot; piece Suggestion_Chip (Req 7.1, 12.4)
    pieces/                                                                                         [4]
      piece-frame.ts                     buildPieceFrame(piece, theme, lang): the only builder (Req 9.1, 9.2)
      piece-bootstrap.ts                 the fixed in-frame bootstrap script (the `clay` API)
      piece-host.ts                      pieceHostStep(state, event): pure host reducer (Req 9.4-9.7)
      PieceBlock.tsx                     renders a custom block in its Piece_Frame (Req 9.3, 9.8)
      grow-piece.ts                      growUnborn / undoGrow (Req 11.2-11.4)
    renderer/
      render-genome.ts                   (edited) custom → piece when the Piece_Store has a passing Piece
      GenomeRenderer.tsx                 (edited) translator from context; PieceBlock for kind "piece-frame"
    sync/                                                                                           [5]
      sync-crypto.ts                     generatePairing, sealSnapshot, openEnvelope (Req 14.1-14.3)
      journaled-store.ts                 createJournaledStore(store, clock): change instants + tombstones
      sync-engine.ts                     createSyncEngine(deps): push/pull/merge/schedule (Req 14.4-14.6, 16)
      pairing-host.ts                    pair, join, unpair over the Device_Record (Req 13)
      PairPanel.tsx                      Pair_QR, confirmation, Unpair, Sync_Status (Req 13, 14.6)
    profile/device-record.ts             (edited) + language, pairing, syncState (Req 6.2, 13.2)
    profile/shell-collections.ts         (edited) + hybrids, pieces, sync-journal
    settings/SettingsWindow.tsx          (edited) Language_Setting (Req 6.1); PairPanel (Req 13.1)
    desktop/ProfileDesktop.tsx           (edited) wiring for every extra
  pages/
    api/
      piece.ts + _piece/                 POST /api/piece (Req 10)                                      [4]
      sync.ts  + _sync/                  GET/POST /api/sync over a RoomStore (Req 15)                  [5]
      _guard/usage-store.ts              (edited) ModelBoundKind += "piece"
      _guard/spend-guard.ts              (edited) PIECE_DAILY_CAP = 5
      _guard/rate-limiter.ts             (edited) optional limit argument
      _birth/response-cache.ts           (edited) CacheEntrySchema answer = Birth_Answer union
    os/index.astro                       (edited) inline pair-fragment stripper first in <head> (Req 13.3)
    os/kit.astro                         (edited) ?lang=es for the gallery (Req 6.3)
  demo/cache/pieces/                     the Piece_Cache, written only by record-cache                [4]
scripts/
  record-cache.ts, record-only.ts        (edited) --only=pieces (Req 12.1-12.3)                       [4]
  validation-registry.ts                 (edited) src/demo/cache/pieces/** → piece-cache-entry (Req 8.7)
.kiro/agents/demo-keeper.md              (edited) piece cache check (Req 12.5)
.env.example                             (edited) BLOB_READ_WRITE_TOKEN= (Req 17.4)
README.md                                (edited) one section per extra (Req 18.1, 18.2)
```

The bracketed numbers give the extra each new module belongs to. Dependency rules: `src/core/evolution/crossover.ts`, `src/core/pieces/**` and `src/core/sync/**` import only `zod` and `src/core/**` (Requirement 2.1). `src/core/sync/` does no cryptography, because Web Crypto is global, random and asynchronous; encryption lives in `src/shell/sync/sync-crypto.ts`. `src/shell/pieces/piece-frame.ts` is the only module that places a Piece's `html` into a document (Requirement 9.2); a scan test greps `src/` for `srcdoc` and fails if it appears elsewhere.

### How a hybrid is born

```mermaid
sequenceDiagram
  participant U as User
  participant Lab as Evolution_Lab (CrossControl)
  participant X as crossover (core)
  participant D as ProfileDesktop / hybrid-birth
  participant E as Evolution loop
  participant S as DataStore
  U->>Lab: "Cross with…" on a living Specimen_Card
  Lab->>Lab: list other living species by title
  U->>Lab: pick Parent_B
  Lab->>X: crossover({ a, b, population, collections, random, t, at })
  X-->>Lab: Hybrid_Proposal (blocks + origin, reason) or No_Hybrid(code)
  alt No_Hybrid
    Lab-->>U: one sentence by code, no birth
  else Hybrid_Proposal
    Lab-->>U: block list with parent of each block + Hybrid_Reason
    U->>Lab: "Let it be born"
    Lab->>D: bornHybrid(proposal)
    D->>S: put apps record + hybrids record
    D->>E: addNewborn(genome)
    D-->>U: Dock tile, window opens, Notification(reason, Undo)
  end
```

The Crossover runs synchronously in the browser on the in-memory `EvolutionState`; no model, no network, so it works offline and in Cache_Only_Mode. The seed for its `Random` is drawn from the shell's edge entropy once per Cross_Control opening and kept while the control is open, so picking the same partner twice shows the same proposal.

### How an unborn species grows a piece

```mermaid
sequenceDiagram
  participant U as User
  participant Lab as UnbornList
  participant G as grow-piece
  participant C as Piece_Client
  participant API as POST /api/piece
  participant S as DataStore
  U->>Lab: "Try growing it"
  Lab->>G: growUnborn(unborn record)
  G->>C: requestPiece({ text, needs, collections })
  C->>C: Bundled Piece_Cache by Cache_Key
  alt cache miss
    C->>API: POST (Zod-checked, capped)
    API->>API: Piece_Cache → guards → AiProvider → Piece schema + Piece_Check → one repair
    API-->>C: { piece, origin } or Typed_Error
  end
  C-->>G: Piece or failure
  G->>G: pieceCheck(piece) on the device
  alt failure
    G-->>U: one line why it couldn't grow yet; Unborn_Species kept
  else ok
    G->>S: define Piece_Collection if bound, put pieces record, put apps record, remove unborn record
    G-->>U: app opens; Notification "Grown with a new piece" + Undo
  end
```

### How a Piece_Frame talks to ClayOS

```mermaid
sequenceDiagram
  participant H as PieceBlock (host)
  participant F as Piece_Frame (opaque origin)
  participant S as DataStore
  H->>F: iframe sandbox="allow-scripts" srcdoc=buildPieceFrame(...)
  F->>H: { type: "ready" }
  H->>S: read(block.reads)
  H->>F: { type: "data", records }   (only block.reads)
  F->>H: { type: "put", record }
  H->>H: source === frame.contentWindow? Zod parse? block.writes? recordFitsCollection?
  H->>S: put(block.writes, record)
  S-->>H: subscription fires on block.reads
  H->>F: { type: "data", records }
  F->>H: { type: "event", name: "taskFinished" }
  H->>H: emit to the Fitness_Recorder sink
  F->>H: { type: "resize", height }
  Note over H,F: second iframe load = navigation → tear down, remove the Piece, notify
```

### How sync moves data

```mermaid
sequenceDiagram
  participant A as Desktop (paired)
  participant R as /api/sync (RoomStore on Vercel Blob)
  participant P as Phone (paired)
  A->>A: local change → journal(changedAt) → debounce 5 s
  A->>A: buildSnapshot → JSON → AES-GCM(key, iv, aad=room+version)
  A->>R: POST envelope (version = known + 1)
  R->>R: strict Zod parse; get current (useCache:false) + ETag
  alt version > stored
    R->>R: put(sync/<room>.json, ifMatch ETag, ttlDays 60)
    R-->>A: 200 { version }
  else not greater, or ETag mismatch
    R-->>A: 409 sync_conflict { storedVersion }
    A->>R: GET ?room → decrypt → merge → push storedVersion + 1
  end
  P->>R: GET ?room (on open, focus, every 30 s visible)
  R-->>P: latest envelope or 204
  P->>P: decrypt → validate → mergeSnapshot (LWW + tombstones) → remount if Internal_Collections changed
```

## Components and Interfaces

### Extra 1: Reproduction

#### Crossover (`core/evolution/crossover.ts`)

```ts
export interface CrossoverInput {
  a: AppGenome;                                    // Parent_A, as the user chose
  b: AppGenome;                                    // Parent_B
  population: readonly Pick<Specimen, "id" | "species" | "status" | "genome">[];
  /** Schemas of the Collections each parent binds, as the Profile's store defines them. */
  collections: { a: readonly CollectionSchema[]; b: readonly CollectionSchema[] };
  random: Random;
  t: Translate;
  /** The birth instant, passed in as a value; the Crossover reads no clock. */
  at: Date;
}
export type CutPair = { i: number; j: number };   // i in 1..|A|, j in 0..|B|-1
export interface HybridProposal {
  hybrid: AppGenome;
  cut: CutPair;
  /** For each child block, the parent it came from, in block order. */
  origins: readonly ("a" | "b")[];
  /** The Collections the Hybrid binds, each with its parent's definition. */
  collections: readonly CollectionSchema[];
  reason: { key: "hybrid.reason"; values: HybridReasonValues };
  title: { key: "hybrid.title"; values: { a: string; b: string } };
}
export type NoHybridCode = "same-species" | "not-alive" | "no-valid-cut";
export type CrossoverResult =
  | { kind: "hybrid"; proposal: HybridProposal }
  | { kind: "none"; code: NoHybridCode };
export function crossover(input: CrossoverInput): CrossoverResult;
export function cutPairs(nA: number, nB: number): CutPair[];          // every pair once
export function childOf(a: AppGenome, b: AppGenome, cut: CutPair): Block[];
export function cutRejection(input: CrossoverInput, cut: CutPair): CutRejection | null;
export type CutRejection =
  | "block-count" | "duplicate-id" | "unbound" | "collection-conflict"
  | "splits-locked-run" | "lock-changed" | "invalid-genome" | "not-bindable";
```

Order of checks (Requirements 2.2 to 2.5):

1. `a.species === b.species` → `none / same-species`.
2. Either parent's id is not a Specimen of `population` with `status === "alive"` → `none / not-alive`.
3. Build `cutPairs(|A|, |B|)` and shuffle it with Fisher–Yates over `random.nextInt`. Test each in that order and return the first whose `cutRejection` is `null`. If none passes → `none / no-valid-cut`.

`childOf` takes `A.blocks[0..i-1]` followed by `B.blocks[j..]`, each block deep-copied with all its keys (`id`, `type`, `props`, `reads`, `writes`, and `piece` for `custom`) (Requirement 2.6). `cutRejection` applies the Requirement 3 rules to one Cut_Pair:

| Rule | Rejection | Requirement |
|---|---|---|
| 1 ≤ block count ≤ 12 | `block-count` | 3.7 |
| block ids unique | `duplicate-id` | 2.6, 3.7 |
| each `reads`/`writes` of a taken block has a schema in its own parent's `collections` | `unbound` | 3.4 |
| a Collection bound by the child is defined by both parents with different `fields` (or `systemSource`) | `collection-conflict` | 3.4 |
| the cut falls inside a Locked_Run of A (`i-1` and `i` in one run) or of B (`j-1` and `j` in one run) | `splits-locked-run` | 3.6 |
| a kept non-block lock path of a parent has a different value in the child (`valueAt` + `deepEqual`) | `lock-changed` | 3.6 |
| `parseAppGenome(hybrid)` fails | `invalid-genome` | 3.7 |
| `isBindableGenome(hybrid, collections, undefined, takenCustomIds)` fails | `not-bindable` | 3.7 |

Building the Hybrid (Requirements 3.1 to 3.5):

- `parents: [a.id, b.id]`; `gen: max(a.gen, b.gen) + 1`.
- `species: hybridSpecies(a.species, b.species, population)`; `id: <species>-v1`.
- `request`: `t("hybrid.request", { a: a.request, b: b.request })`; `purpose`: `a.purpose`; `born`: `at.toISOString()`; `environments`: `["any"]` when either parent has `"any"`, otherwise the union of both lists.
- `locked`: A's lock paths that name a taken A block, then B's that name a taken B block, then kept non-block lock paths, deduplicated. Lock paths naming a dropped block are left with the parent.
- `end`: A's `end` when `endFits(a.end, child)`, otherwise B's when `endFits(b.end, child)`, otherwise absent. `endFits` uses `END_NEEDS = { timerDone: has a "timer" block, allRead: has a "cards" block with reads }`. An unknown `when` never fits.
- `hypothesis`: `t("hybrid.reason", values)`, the Hybrid_Reason rendered at birth.

The Crossover reads no clock, store or network and draws only from `random`, so the same seed, parents and Population give the same result (Requirement 2.7).

#### Hybrid text (`core/evolution/hybrid-text.ts`)

```ts
export function hybridSpecies(a: string, b: string, population: readonly { species: string }[]): string;
export interface HybridReasonValues { a: string; b: string; aTypes: string; bTypes: string }
export function hybridReasonValues(a: AppGenome, b: AppGenome, origins: readonly ("a"|"b")[], blocks: readonly Block[], t: Translate): HybridReasonValues;
export const HYBRID_KEYS = { title: "hybrid.title", reason: "hybrid.reason", request: "hybrid.request" } as const;
```

`hybridSpecies` returns `<a>-<b>`, or `<a>-<b>-2`, `-3`, … until the name is not the species of any Specimen in the Population, Fossils and extinct ones included (Requirement 3.2). `aTypes`/`bTypes` list the taken block types as words from `hybrid.type.<type>`, joined with `hybrid.list-separator`. `a` and `b` are `appTitle(species)` of the parents. Example (English): title "Spending × Dev News", reason "It took the form and the total from Spending, and the cards from Dev News."

#### Cross_Control (`shell/evolution-lab/CrossControl.tsx`)

Rendered on the Specimen_Card of a living Incumbent when the Population holds another living species (Requirement 4.1). It opens a list of the other living species by App_Title. Picking one calls `crossover` and shows either:

- the proposal: each child block as a row with its type word and a mono label "FROM SPENDING" / "FROM DEV NEWS", the Hybrid_Reason, and two buttons, "Let it be born" and "Not now" (Requirement 4.2);
- or one sentence from `lab.cross.none.<code>` and no birth button (Requirement 4.3).

It follows the museum layer of `design-language.md`: square 4 px corners, thin ink borders, mono capitals for labels, 44 px targets, and a visible focus ring.

#### Hybrid birth and Undo (`shell/hybrids/hybrid-birth.ts`)

```ts
export interface HybridBirthDeps {
  store: DataStore; profileId: string; clock: Clock;
  evolve: (input: EvolutionInput) => void;           // the Spec 4 loop input
  addApp: (app: InstalledBirth) => void; removeApp: (id: string) => void;
  openWindow: (id: string) => void; closeWindow: (id: string) => void;
  notify: (n: ShellNotification) => void; t: Translator;
}
export function bornHybrid(proposal: HybridProposal, deps: HybridBirthDeps): Promise<HybridHandle>;
export interface HybridHandle {
  /** A DataStore view for the Hybrid's GenomeRenderer that logs every first write per record. */
  store: DataStore;
  undo(): Promise<void>;
}
```

`bornHybrid` writes the `apps` record a Spec 3 birth writes, then a `hybrids` record `{ id: species, genomeId, parents, parentSpecies, titleValues, reasonValues, cut, bornAt }`. It feeds `addNewborn` with the nickname from `latinName`, adds the Dock tile, opens the window, and posts a Notification whose title is `hybrid.born.title` and whose reason is the Hybrid_Reason, with an Undo (Requirement 4.4).

The Hybrid's window renders through `handle.store`, a thin wrapper around the Profile store. Before the first `put` or `remove` of each `(collection, id)`, it reads and keeps the record as it was, or notes that it was absent: this is the Hybrid_Write_Log. `undo()` sends `removeNewborn`, removes the `apps` and `hybrids` records and the Dock tile, closes the window, and restores every logged record to its earlier value, deleting the ones that were absent. So both parents and their data end exactly as they were (Requirement 4.5). The Undo works while the Hybrid is its species' only Specimen. After its first mutation, the Undo button is withdrawn, and the Hybrid leaves the way any species does, through Selection and extinction (Requirement 4.8).

#### Family_Tree and Specimen_Card edits (`shell/evolution-lab/lab-model.ts`)

`buildLabModel` gains two things:

- `LabNode.foreign?: { species: string; title: string }`. For each parent id of a shown Specimen that belongs to another species, it adds one node in column 0, labeled with its own species and version ("Dev News v1"). The edge to the child stays. Selecting a foreign node calls `onOpenFamily(species)` (Requirement 4.6).
- On a Specimen whose genome has two parents, the card gets a `parents` row ("Spending v2 × Dev News v1") and a `hybridReason` line, rendered from the `hybrids` record in the current UI_Language (Requirement 4.7).

Every `Intl` formatter in the module takes `options.locale` instead of `"en"`.

### Extra 2: Bilingual_UI

#### Catalogs and language (`src/i18n/index.ts`)

```ts
import en from "./en.json"; import es from "./es.json";
export const UI_LANGUAGES = ["en", "es"] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];
export type LanguageSetting = "system" | UiLanguage;
export const CATALOGS: Readonly<Record<UiLanguage, Catalog>> = { en, es };
export function resolveUiLanguage(setting: LanguageSetting, navigatorLanguage: string | undefined): UiLanguage;
export function localeFor(lang: UiLanguage, purpose?: "default" | "clock" | "us"): string; // en|en-GB|en-US ; es-419
export function placeholders(text: string): string[];            // multiset, sorted, same regex as the translator
export function catalogDrift(a: Catalog, b: Catalog): { missing: string[]; extra: string[]; placeholderMismatch: string[] };
```

`resolveUiLanguage("system", nav)` returns `es` when `nav` starts with `es` (case-insensitive) and `en` otherwise (Requirement 6.1 decision). `placeholders` uses the translator's own regex, so `{steps} {steps:step|steps}` gives `["steps", "steps"]` and the plural form counts as a placeholder of the same name (Requirements 5.2, 5.4).

#### Spanish_Catalog (`src/i18n/es.json`)

Every key of `en.json` gets a neutral Latin American Spanish string with `tú` forms in the voice of `voice.md`, using the biology words *nace, mutación, sobrevivió, extinta, fósil, especie, generación* (Requirement 5.3). Plural forms keep the same `{name:one|other}` shape with Spanish words, for example `{steps} {steps:paso|pasos}`. Labels that name a language stay in that language in both catalogs: `settings.language.en` is "English" and `settings.language.es` is "Español" in both (Requirement 6.1). Examples:

| Key | English | Spanish |
|---|---|---|
| `evolution.survived.steps` | This version survived: {a} taps instead of {b}. | Esta versión sobrevivió: {a} toques en vez de {b}. |
| `hybrid.born.title` | A hybrid was born | Nació un híbrido |
| `lab.cross.none.no-valid-cut` | These two can't have a child: no mix of their pieces makes a working app. | Estas dos no pueden tener cría: ninguna mezcla de sus piezas da una app que funcione. |
| `voice.tooltip` | Your browser turns speech into text. ClayOS keeps no audio. | Tu navegador convierte la voz en texto. ClayOS no guarda audio. |

#### I18nProvider (`shell/i18n/I18nProvider.tsx`)

```tsx
export interface I18nValue { lang: UiLanguage; locale: (purpose?: "default"|"clock"|"us") => string; t: Translator; setting: LanguageSetting; setSetting(s: LanguageSetting): Promise<void> }
export function I18nProvider(props: { device: DeviceRecordStore; navigatorLanguage: string | undefined; initial?: LanguageSetting; children: ReactNode }): ReactElement;
export function useI18n(): I18nValue;
```

The `Desktop` island wraps everything in `I18nProvider`. The provider reads the Device_Record's `language` once at boot, holds the translator built with `createTranslator(CATALOGS[lang])` in a `useMemo`, and sets `document.documentElement.lang` and `document.title` on every change (Requirement 6.3). `setSetting` writes the Device_Record and updates the state, so React re-renders every consumer while the window state and the store stay as they are (Requirement 6.2). The module-level translators in `GenomeRenderer`, `RequestBar`, `NotificationCenter`, `JudgeTourCard`, `TimeSlider`, `slider-model`, `ProfileDesktop` and `kit/gallery.tsx` are replaced by `useI18n()`. Components that already take `t`/`locale` props keep them, and `ProfileDesktop` passes the context values down. The hard-coded locales listed in the research summary take `locale(...)`. `/os/kit` reads `?lang=es|en` first, then the Device_Record, so the gallery can show both languages for polish. Model-written and user-written text (genome titles via species, requests, item titles, hypotheses, piece names) passes through untranslated (Requirement 6.5).

#### Language_Setting in the Settings_Window

A radio group labeled `settings.language.label` with the three choices of Requirement 6.1. It is a device preference, shown in every Profile and never synced (Requirement 16.1).

### Extra 3: Voice_Requests

#### Voice session (`shell/request-bar/voice-session.ts`)

```ts
export type VoiceState =
  | { phase: "idle"; error: VoiceError | null }
  | { phase: "listening"; base: string; heard: string };
export type VoiceError = "denied" | "no-speech" | "no-mic" | "network" | "language" | "other";
export type VoiceEvent =
  | { kind: "press"; field: string } | { kind: "result"; transcript: string }
  | { kind: "end" } | { kind: "error"; code: string };
export function voiceReducer(state: VoiceState, event: VoiceEvent): { state: VoiceState; field?: string; command?: "start" | "stop" };
export interface SpeechAdapter { start(lang: string, on: (e: VoiceEvent) => void): void; stop(): void }
export function detectSpeech(g: typeof globalThis): (new () => SpeechRecognitionLike) | null;
export function createSpeechAdapter(ctor: new () => SpeechRecognitionLike): SpeechAdapter;
```

`press` while idle → `listening` with `base` set to the field's current text and the command `start`. `result` → the field becomes `base + (base ? " " : "") + transcript` as interim and final results arrive (Requirement 7.2). `press` while listening → command `stop`, and the text so far is kept (Requirement 7.4). `end` → `idle`, and the field is left as it is for editing. The reducer never emits a submit (Requirement 7.3). `error` maps `not-allowed`/`service-not-allowed` → `denied`, `no-speech`, `audio-capture` → `no-mic`, `network`, `language-not-supported` → `language`, and anything else except `aborted` → `other`. It returns to `idle` with the error and keeps the field (Requirement 7.5). The adapter sets `lang = localeFor(lang, "us")` for English or `es-419`, `interimResults = true`, `continuous = false` and `maxAlternatives = 1`. It records nothing and sends nothing (Requirement 7.6).

#### Voice_Button (`shell/request-bar/VoiceButton.tsx`)

Rendered inside the Request_Bar only when `detectSpeech(globalThis)` finds a constructor (Requirement 7.1). It is a 44 × 44 px `<button>` with an inline 1.8 px stroke mic SVG and `aria-label` `voice.start` or `voice.stop`. It has `aria-pressed` while listening and `title` plus `aria-describedby` for `voice.tooltip`, and it uses the focus ring of the Request_Bar (Requirement 7.7). While listening, a clay ring pulses its opacity; under Reduced_Motion it holds steady. An error shows `voice.error.<code>` as one line under the field, with `role="status"`.

### Extra 4: Custom_Pieces

#### Piece schema (`core/pieces/schema.ts`)

```ts
export const PIECE_MAX_BYTES = 65_536;
export const PieceSchema = z.strictObject({
  format: z.literal(1),
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64),
  name: z.string().min(1).max(60),
  html: z.string().min(1),
  reads: z.string().min(1).exactOptional(),
  writes: z.string().min(1).exactOptional(),
  recordedWith: z.string().min(1).exactOptional(),
  recordedAt: z.iso.datetime().exactOptional(),
});
export const PieceCacheEntrySchema = z.strictObject({
  requests: z.array(z.string().min(1)).min(1),
  piece: PieceSchema.extend({ recordedWith: z.string().min(1), recordedAt: z.iso.datetime() })
    .superRefine((p, ctx) => { /* pieceCheck(p) must be ok; each reason becomes an issue */ }),
});
```

#### Piece_Check (`core/pieces/check.ts`)

```ts
export type PieceRejection =
  | "too-large" | "external-load" | "forbidden-element" | "forbidden-api"
  | "custom-cursor" | "navigation" | "computed-global";
export type PieceCheckResult = { ok: true } | { ok: false; reasons: { code: PieceRejection; detail: string }[] };
export function pieceCheck(piece: Piece): PieceCheckResult;
export function utf8Length(text: string): number;          // pure code-point arithmetic
```

A pure textual scan, the same on the server and the device. It collects every reason and does not stop at the first one (Requirement 8.6). The scan is conservative: a false positive only sends the model to its repair attempt.

| Code | Rule | Requirement |
|---|---|---|
| `too-large` | `utf8Length(html) > 65 536` | 8.2 |
| `external-load` | an attribute `src`, `href`, `xlink:href`, `action`, `formaction`, `srcset`, `poster` or `data` whose value is not `data:…` or `#…`; a CSS `url(` whose argument is not `data:` or `#`; any `@import` | 8.3 |
| `forbidden-element` | `<base`, `<link`, `<iframe`, `<frame`, `<object`, `<embed`, `<meta http-equiv` (case-insensitive) | 8.3 |
| `forbidden-api` | word-bounded `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `importScripts`, `import(`, `Worker`, `SharedWorker`, `indexedDB`, `localStorage`, `sessionStorage`, `document.cookie`, `caches`, `navigator.serviceWorker`, `window.open`, `top.`, `opener`, `parent.` not followed by `postMessage` | 8.4 |
| `custom-cursor` | `cursor\s*:\s*url\(` or `cursor\s*:\s*none` | 8.5 |
| `navigation` | `location`, `history.`, `navigation.`, `document.domain` | design addition |
| `computed-global` | `window[`, `self[`, `globalThis[`, `document[`, `frames[` | design addition |

The scan covers the whole `html`: script bodies, inline event handler attributes and style blocks. A text node that mentions `fetch` is rejected too, which is the conservative side.

#### Piece_Messages (`core/pieces/messages.ts`)

```ts
export const PIECE_EVENT_NAMES = ["taskStarted", "step", "taskFinished", "abandoned", "undo", "search"] as const;
export const PieceToHostSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("ready") }),
  z.strictObject({ type: z.literal("put"), record: StoreRecordSchema }),
  z.strictObject({ type: z.literal("delete"), id: z.string().min(1).max(128) }),
  z.strictObject({ type: z.literal("event"), name: z.enum(PIECE_EVENT_NAMES), payload: z.json().exactOptional() }),
  z.strictObject({ type: z.literal("resize"), height: z.number().int().min(0).max(4000) }),
]);
export const HostToPieceSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("data"), records: z.array(StoreRecordSchema) }),
  z.strictObject({ type: z.literal("theme"), vars: z.record(z.string(), z.string()) }),
]);
export const PIECE_PAYLOAD_MAX_BYTES = 1024;
export const PIECE_RECORD_MAX_BYTES = 16_384;
```

An `event` whose payload serializes to more than 1 KB is dropped. The payload is parsed and then discarded: only the event name reaches the Fitness_Recorder, which keeps aggregates only (`security.md`). `theme` carries the Visual_Genome's CSS variables, which are not store data, so Requirement 9.7 holds.

#### Record fit (`core/pieces/records.ts`)

```ts
export function recordFitsCollection(record: StoreRecord, schema: CollectionSchema): boolean;
```

The check passes when `schema.systemSource` is false, every key of the record other than `id` is one of `schema.fields`, the record passes `StoreRecordSchema`, and its JSON is at most 16 KB (Requirement 9.6).

#### Piece genome (`core/pieces/piece-genome.ts`)

```ts
export function pieceGenome(args: { piece: Piece; request: string; species: string; version: number; at: Date }): AppGenome;
```

It builds `{ format: 1, id: <species>-v<version>, species, gen: 1, parents: [], born, request, purpose: piece.name, environments: ["any"], blocks: [{ id: "piece", type: "custom", piece: piece.id, props: {}, reads?, writes? }], locked: [], hypothesis: null }`, which passes `parseAppGenome` and `isBindableGenome(…, new Set(["piece"]))` (Requirement 11.2).

#### Piece_Frame builder (`shell/pieces/piece-frame.ts`)

```ts
export const PIECE_SANDBOX = "allow-scripts";
export const PIECE_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:";
export interface PieceFrameSpec { sandbox: typeof PIECE_SANDBOX; srcdoc: string; title: string; referrerPolicy: "no-referrer" }
export function buildPieceFrame(piece: Piece, theme: Readonly<Record<string, string>>, lang: UiLanguage): PieceFrameSpec;
```

`srcdoc` is, in order: `<!doctype html><html lang="…"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="PIECE_CSP">`, a `<style>` with the theme as a `:root` rule from `cssVariablesToRootRule`, the fixed `piece-bootstrap.ts` script, `</head><body>`, then the Piece's `html` (Requirement 9.1). The HTML parser folds a stray `<html>`, `<head>` or `<body>` from the piece into the existing elements, and the Piece_Check already rejects `<meta http-equiv>` and `<base>`. The builder throws if `pieceCheck(piece)` is not ok, so a failing Piece can never become a frame. `PieceBlock` is the only caller, and it spreads the spec onto one `<iframe>` with no other attributes (no `allow`, no `src`).

The bootstrap script is ClayOS code and is not checked as a Piece. It defines `window.clay = { onData(cb), put(record), delete(id), event(name, payload?) }` and sends `ready` after `DOMContentLoaded`. It applies `theme` messages to `document.documentElement.style`, reports its height through a `ResizeObserver` as `resize`, and posts with `parent.postMessage(msg, "*")`. The piece prompt documents this API.

#### Piece host (`shell/pieces/piece-host.ts`)

```ts
export interface PieceHostContext { block: Block & { type: "custom" }; writesSchema: CollectionSchema | null }
export type PieceHostEvent =
  | { kind: "message"; fromFrame: boolean; data: unknown }
  | { kind: "readsChanged"; records: readonly StoreRecord[] }
  | { kind: "load" };
export type PieceHostEffect =
  | { kind: "post"; message: HostToPiece }
  | { kind: "put"; collection: string; record: StoreRecord }
  | { kind: "remove"; collection: string; id: string }
  | { kind: "emit"; event: KitEventType }
  | { kind: "resize"; height: number }
  | { kind: "teardown"; reason: "navigated" };
export interface PieceHostState { ready: boolean; loads: number; dead: boolean; lastReads: readonly StoreRecord[] }
export function pieceHostStep(state: PieceHostState, event: PieceHostEvent, ctx: PieceHostContext): { state: PieceHostState; effects: PieceHostEffect[] };
```

The host is a pure reducer, and `PieceBlock` executes its effects. A message counts only when `event.source === iframe.contentWindow`; `PieceBlock` sets `fromFrame` from that test, and the reducer drops anything with `fromFrame: false` or data that fails `PieceToHostSchema` (Requirement 9.4). On `ready` it posts `data` with `lastReads`. It posts `data` again on every `readsChanged` and never sends anything else from the store (Requirement 9.7). On `put` it emits a store put only when `ctx.block.writes` is set, `writesSchema` is not null and `recordFitsCollection` passes; it drops a `put` on a block without `writes`. On `delete` it emits a store remove of that id in `block.writes` only (Requirements 9.5, 9.6). An `event` emits the Kit_Event name, and `resize` emits a height clamped to 4000 px. The second `load` sets `dead`, emits `teardown`, and drops every later event. A dead host never posts.

#### PieceBlock and the renderer (`shell/pieces/PieceBlock.tsx`, `renderer/render-genome.ts`)

`resolveBlocks(input, pieces)` gains a `pieces: ReadonlyMap<string, Piece>` argument, which the `GenomeRenderer` gets from a `usePieceStore(profileId)` subscription. A `custom` block whose `piece` names a Piece that passes `pieceCheck` resolves to `{ kind: "piece-frame", block, piece }`. Every other `custom` block keeps `{ kind: "custom", messageKey: STILL_GROWING_KEY }` (Requirement 9.3). `PieceBlock` renders the block's header with a "Remove this piece" button (`piece.remove`, 44 px). The button removes the Piece record, so the block falls back to "still growing", and posts a Notification with an Undo that puts the record back (Requirement 9.8). The frame's height follows `resize`, with a min-height while it waits for `ready`. Store writes go through the same `store`, `profileId` and Fitness sink as the kit pieces, so a Hybrid's write log or the sync journal see them like any other write.

#### Piece_Endpoint (`pages/api/piece.ts`, `pages/api/_piece/`)

```ts
// _piece/piece-request.ts
export const PIECE_MAX_BODY_BYTES = 16_384;
export const PieceRequestSchema = z.strictObject({
  profileId: z.string().min(1).max(64),
  text: z.string().min(1).max(300),
  needs: z.string().min(1).max(200),
  collections: z.array(CollectionSchemaSchema).max(24),   // the Offered_Collections
});
// _piece/piece-answer.ts
export const PIECE_ERROR_CODES = ["method_not_allowed", "too_large", "invalid_input", "rate_limited", "daily_cap_reached", "cache_only", "piece_rejected", "model_unavailable"] as const;
export const PieceAnswerSchema = z.strictObject({ piece: PieceSchema, origin: z.enum(["model", "fallback-model", "cache"]) });
// _piece/handle-piece.ts
export interface PieceHandlerDeps { env: ServerEnv; clock: Clock; usage: UsageStore; ai: AiProvider; cache: PieceCache; log: LogSink; ip: string; fixedPrompt?: string }
export function handlePiece(request: Request, deps: PieceHandlerDeps): Promise<Response>;
```

The fixed order matches `handleBirth` (Requirements 10.1 to 10.3): method → `readCapped` → strict parse → Piece_Cache by `cacheKey(text)` (a hit answers any Profile, before any guard) → `checkModelBound({ kind: "piece" })`. In Cache_Only_Mode a miss answers `cache_only`. The demo Profile counts against `DEMO_DAILY_CEILING`, an Own_Profile against `PIECE_DAILY_CAP = 5` (in `spend-guard.ts`), and the IP against the Rate_Limiter. Then `usage.recordModelBound(..., "piece")` and the pipeline run:

1. `ai.complete({ fixedPrompt, requestContext, jsonSchema })`. The Fixed_Prompt (cached prefix) holds the piece rules: the Piece_Check list in words, the `clay` API, the 16 KB target, the CSS variable names, the system cursor rule and the four designed states. The Request_Context holds only `text`, `needs` and the Offered_Collections' names and fields, never records (Requirement 10.4). `jsonSchema` is `z.toJSONSchema` of `{ name, html, reads?, writes? }`, with `reads`/`writes` as enums of the offered names.
2. Parse the output, set `id = <toSpecies(text)>-piece` and `format: 1`, check that `reads`/`writes` are among the offered names (and that `writes` is not a system source), then run `PieceSchema` and `pieceCheck`.
3. On failure, and only with at least 25 s left of the 50 s budget, ask once more with the rejection codes in the Request_Context. A second failure → `piece_rejected` (Requirement 10.5).

Auth and spend-limit failures enter Cache_Only_Mode until the end of the UTC day, as birth does. Every response goes through `respond`/`typedError`, so `redact` strips the key, and logs go through `logLine` with no html, no request text and no key (Requirement 10.6). The answer carries no `recordedWith`/`recordedAt`; those are only for cache files.

#### Piece_Client and growing (`ai/piece-client.ts`, `shell/pieces/grow-piece.ts`)

```ts
export interface PieceClient { requestPiece(input: { profileId: string; text: string; needs: string; collections: readonly CollectionSchema[] }): Promise<PieceAnswer | TypedError | FailedCall> }
export function createPieceClient(deps: { fetch: typeof fetch; bundled: PieceCache }): PieceClient;
export function growUnborn(record: StoreRecord, deps: GrowDeps): Promise<{ ok: true; undo: () => Promise<void> } | { ok: false; reasonKey: string }>;
```

The client is cache-first: it answers from the bundled Piece_Cache by Cache_Key, then calls `/api/piece` with a 50 s timeout, and returns a Typed_Error or `failed`. `growUnborn` builds the Offered_Collections (the Profile's bindable Collections plus the Piece_Collection `{ name: <species>, fields: ["value", "at"], systemSource: false }`, unless one of that name already exists). It then calls the client, runs `pieceCheck` on the device, gives the Piece a unique id in the Piece_Store, defines the Piece_Collection if the Piece binds it, puts the `pieces` record, builds `pieceGenome` with `nextVersion`, saves it like a Spec 3 birth (`apps` record, `addNewborn`, Dock, window), removes the `unborn` record, and posts `piece.grown.title`/`piece.grown.reason` with an Undo (Requirements 11.2, 11.3). The Undo reverses each step: it removes the app and the Piece and puts the `unborn` record back. A failure keeps the Unborn_Species and shows `piece.grow.failed.<code>` as one line on its card (Requirement 11.4).

`UnbornList` gets a "Try growing it" button on every record (Requirement 11.1). The `SpecimenCard` of a genome with a `custom` block shows `lab.card.piece-written`, "One of its pieces was written by the model." (Requirement 11.5). The Mutation_Operators stay unchanged; a test confirms that a `custom` block survives every operator and that none adds one (Requirement 11.6).

#### Piece cache recording and the demo chip

- `record-only.ts`: `RECORD_GROUPS` gains `"pieces"` (recorded last). A run without `--only` keeps recording only births, mutations and visual, so an all-groups run never spends on pieces by surprise.
- `record-cache.ts` `recordPieces(ctx)` runs the real birth pipeline on `PIECE_DEMO_REQUEST` (`src/demo/piece-demo.ts`: "A sketch pad I can draw on with my finger"). When the answer is not a Not_Yet_Answer, it prints that and writes nothing (Requirement 12.2). Otherwise it runs the real piece pipeline with that answer's `needs` and the demo Offered_Collections. It writes `src/demo/cache/birth/sketch-pad.json` (a Cache_Entry with the Not_Yet_Answer) and `src/demo/cache/pieces/sketch-pad.json` (a Piece_Cache_Entry whose piece carries `recordedWith` and `recordedAt`), and touches no other file (Requirements 12.1, 12.3). If the piece fails the Piece_Check after the repair, it writes neither file.
- `CacheEntrySchema.answer` becomes `BirthAnswerSchema` with the same model-origin refinement. `handleBirth` and the Birth_Client stamp a genome only for a Born_Answer and return a cached Not_Yet_Answer as it is.
- `bundled-cache.ts` adds `BUNDLED_PIECES` and `PIECE_DEMO_READY`, which is true when `lookupCache(BUNDLED_RESPONSES, PIECE_DEMO_REQUEST)` is a Not_Yet_Answer and `lookupPieceCache(BUNDLED_PIECES, PIECE_DEMO_REQUEST)` is not null. The Request_Bar shows a fourth Suggestion_Chip, `request-bar.suggestion-piece`, only when `PIECE_DEMO_READY` (Requirement 12.4).
- `validation-registry.ts` routes `src/demo/cache/pieces/**` to `piece-cache-entry` with `PieceCacheEntrySchema` (Requirement 8.7).
- `demo-keeper.md` gains a check: the Piece_Cache holds an entry for the Piece_Demo_Request, the piece passes the Piece_Check, and it has `recordedWith`/`recordedAt` (Requirement 12.5).

### Extra 5: Live_Phone

#### Envelope (`core/sync/envelope.ts`)

```ts
export const SYNC_ROOM_CHARS = 22;                    // 16 bytes, base64url, no padding
export const SYNC_CT_MIN_BYTES = 16;
export const SYNC_CT_MAX_BYTES = 524_288;             // 512 KB
export const SYNC_MAX_BODY_BYTES = 720_000;           // base64url of 512 KB + fields
export const Base64Url = z.string().regex(/^[A-Za-z0-9_-]*$/);
export function decodedLength(b64url: string): number | null;   // null when not canonical base64url
export const SyncEnvelopeSchema = z.strictObject({
  v: z.literal(1),
  alg: z.literal("A256GCM"),
  room: Base64Url.length(SYNC_ROOM_CHARS),
  iv: Base64Url.refine((s) => decodedLength(s) === 12),
  ct: Base64Url.refine((s) => { const n = decodedLength(s); return n !== null && n >= SYNC_CT_MIN_BYTES && n <= SYNC_CT_MAX_BYTES; }),
  version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export function syncAad(room: string, version: number): string;   // "clayos-sync:1:<room>:<version>"
```

`decodedLength` rejects non-canonical input: a length of 1 mod 4, or nonzero padding bits in the last character. So each byte string has exactly one accepted encoding (Requirement 15.2).

#### Snapshot and merge (`core/sync/snapshot.ts`)

```ts
export interface JournalEntry { collection: string; recordId: string; changedAt: string; deleted: boolean }
export const SyncSnapshotSchema = z.strictObject({
  format: z.literal(1),
  profileId: z.string().refine(isOwnProfileId),
  collections: z.array(CollectionSchemaSchema),
  entries: z.array(z.strictObject({
    collection: z.string(), id: z.string(), changedAt: z.iso.datetime(),
    record: StoreRecordSchema.nullable(),               // null = tombstone
  })),
});
export const SYNC_EXCLUDED: readonly string[] = ["sync-journal", "demo-week"];
export function buildSnapshot(args: { profileId: string; collections: readonly CollectionSchema[]; records: ReadonlyMap<string, readonly StoreRecord[]>; journal: readonly JournalEntry[] }): SyncSnapshot;
export function mergeSnapshot(local: SyncSnapshot, remote: SyncSnapshot): { merged: SyncSnapshot; changes: MergeChange[]; rejected: string[] };
export type MergeChange = { collection: string; id: string; op: "put" | "delete"; record?: StoreRecord; changedAt: string };
```

`buildSnapshot` includes every non-system Collection of the paired Profile except `SYNC_EXCLUDED`. That covers user data, `apps`, `unborn`, `pieces`, `hybrids`, `specimens`, `tasks`, `selections`, `visuals`, `look-signals`, `environment`, `environment-use`, `study-blocks` and `settings` (Requirement 16.1). Each record carries the `changedAt` from its journal entry, or `1970-01-01T00:00:00.000Z` when it has none. Tombstones come from journal entries with `deleted: true`.

`mergeSnapshot` is a last-writer-wins map per `(collection, id)`. The later `changedAt` wins. On equal instants, a tombstone wins, and between two records the larger canonical JSON wins. This makes the merge commutative, associative and idempotent. A Collection whose schema differs between the two sides is put in `rejected`, its records are skipped, and the Sync_Status reports it. Every merged record must pass `StoreRecordSchema`, and its keys other than `id` must be among its Collection's fields; a failing record is skipped and listed in `rejected` (Requirement 14.4).

#### Pair link (`core/sync/pair-link.ts`)

```ts
export function encodePairFragment(roomId: string, key: string): string;   // "pair=<room>.<key>"
export function decodePairFragment(hash: string): { roomId: string; key: string } | null;  // 22 + 43 base64url chars
```

#### Sync crypto (`shell/sync/sync-crypto.ts`)

```ts
export function generatePairing(profileId: string, now: Date): Promise<Pairing>;  // roomId from getRandomValues(16); key from generateKey + exportKey raw
export function sealSnapshot(snapshot: SyncSnapshot, pairing: Pairing, version: number): Promise<SyncEnvelope>;
export function openEnvelope(envelope: SyncEnvelope, pairing: Pairing): Promise<{ ok: true; snapshot: SyncSnapshot } | { ok: false; reason: "decrypt" | "parse" | "room" }>;
```

`sealSnapshot` serializes the snapshot as JSON, encodes it as UTF-8, draws a new `iv` from `crypto.getRandomValues(new Uint8Array(12))` for each envelope, and encrypts with AES-GCM, the imported raw key and `additionalData = syncAad(room, version)`. It returns an envelope that passes `SyncEnvelopeSchema` (Requirements 14.1, 14.2). `openEnvelope` rejects a room mismatch, a decrypt failure or a parse failure. The caller keeps the local data and shows the reason (Requirement 14.3).

#### Journaled store (`shell/sync/journaled-store.ts`)

```ts
export function createJournaledStore(store: DataStore, clock: Clock, profileId: string): DataStore & { journal(): Promise<JournalEntry[]>; applyRemote(changes: readonly MergeChange[]): Promise<void> };
```

Every Own_Profile's store goes through this wrapper from boot, so a later pairing already has the change history. `put`/`remove` on the Profile also put `sync-journal/<collection>/<id>` with `clock.now()`. `applyRemote` writes merged changes through the raw store and journals them with the remote `changedAt`, so the merge never re-stamps them as new local changes. Writes to `sync-journal` itself are not journaled. The wrapper also tells the sync engine that something changed.

#### Sync engine (`shell/sync/sync-engine.ts`)

```ts
export interface SyncEngineDeps {
  store: ReturnType<typeof createJournaledStore>; pairing: Pairing; state: SyncStateStore;
  transport: SyncTransport; clock: Clock; scheduler: Scheduler; visibility: VisibilitySource;
  onStatus: (s: SyncStatus) => void; onMerged: (changes: readonly MergeChange[]) => void;
}
export type SyncStatus =
  | { kind: "not-set-up" } | { kind: "not-paired" } | { kind: "syncing" }
  | { kind: "synced"; at: Date } | { kind: "failing"; reason: SyncFailure };
export type SyncFailure = "offline" | "decrypt" | "too-large" | "rejected-records" | "server" | "rate-limited";
export function createSyncEngine(deps: SyncEngineDeps): { start(): void; stop(): void; localChanged(): void };
```

- **Push** (Requirement 14.5): `localChanged` arms a trailing timer so at most one push runs every 5 s. A push builds the snapshot, seals it with `version = known + 1` and POSTs it. On `200`, `known = version`. On `sync_conflict`, it pulls, merges, and pushes `storedVersion + 1`, up to 3 rounds per push. A snapshot whose ciphertext would exceed 512 KB is not sent; the status becomes `failing / too-large`.
- **Pull**: on start, on `visibilitychange` to visible, on window `focus`, and every 30 s while visible. A GET with a stored version greater than `known` is opened and merged. When the merge produced changes, it calls `applyRemote` and then `onMerged`. When the local side held something the remote lacked, it schedules a push.
- **Offline** (Requirement 16.4): a network failure sets `failing / offline` and leaves local data and the journal untouched. The next push or pull after `online`, focus or the interval sends everything, because the snapshot is the whole Profile.
- `known` and `lastSyncedAt` live in the Device_Record's `syncState`, so the key material and sync progress stay on the device.

`ProfileDesktop.onMerged` posts `sync.app-arrived` for each `apps` record that is new to this device and adds its Dock tile (Requirement 16.2). When any changed Collection is an Internal_Collection, it then runs the Spec 6 Profile remount and reopens the windows that were open.

#### Pairing host and PairPanel (`shell/sync/pairing-host.ts`, `PairPanel.tsx`)

```ts
export interface PairingHost {
  configured(): Promise<boolean>;                      // GET /api/sync → configured | sync_not_configured
  pair(activeProfileId: string): Promise<{ qrText: string } | { error: "demo-profile" | "not-configured" }>;
  join(fragment: { roomId: string; key: string }): Promise<void>;   // after the user confirms
  unpair(): Promise<void>;
}
```

- The Settings_Window asks `configured()` when it opens. When sync is not configured, it shows `sync.not-configured` and no controls (Requirement 13.1). In the demo Profile it shows `sync.needs-own` with the "Start your own ClayOS" action and no pairing (Requirement 16.3).
- **Pair a phone** (Requirement 13.2): when a Pairing exists, it first asks to replace it (Requirement 13.6). Then `generatePairing`, write it to the Device_Record, and show the Pair_QR: `qrSvg(location.origin + "/os#" + encodePairFragment(...))` drawn with CSS variable colors, with `sync.qr.warning` ("Anyone with this code can read this ClayOS.") below it. The key is never rendered as text, copied, logged or sent (Requirement 13.4). The engine starts and pushes at once, so the room exists before the phone scans.
- **Join** (Requirement 13.3): the first thing in `/os`'s `<head>` is an inline script. When `location.hash` starts with `#pair=`, it moves the value into a non-enumerable `window.__clayPair` and calls `history.replaceState(null, "", location.pathname + location.search)`, before any module or the Service_Worker registration runs. The island reads the value and deletes it, then shows a confirmation dialog (`sync.join.title`/`sync.join.reason`, Pair / Not now). On confirmation it writes `Pairing { roomId, key, profileId: null, pairedAt, replacedOwnProfileId }`, starts the engine with status `syncing`, and on the first opened snapshot adopts `snapshot.profileId`. Adopting means defining the shell Collections, applying the snapshot, setting `activeProfileId` and `ownProfileId` to it, and remounting. "Not now" drops the value.
- **Unpair** (Requirement 13.5): stop the engine and delete `pairing` and `syncState` from the Device_Record. When `replacedOwnProfileId` is set, it becomes the active Own_Profile again. The panel shows `sync.unpair.note` ("Unpair the other device there too."). The synced records stay on this device.
- The Sync_Status line renders `sync.status.<kind>`, with the time formatted by `Intl` in the UI_Language (Requirement 14.6).

#### Sync_Endpoint (`pages/api/sync.ts`, `pages/api/_sync/`)

```ts
// _sync/room-store.ts
export interface StoredRoom { envelope: SyncEnvelope; etag: string }
export interface RoomStore {
  read(room: string): Promise<StoredRoom | null>;
  write(room: string, envelope: SyncEnvelope, cond: { ifMatch: string } | { ifAbsent: true }): Promise<"ok" | "conflict">;
}
export function createBlobRoomStore(token: string): RoomStore;   // @vercel/blob: private, useCache:false, ttlDays 60, ifMatch
export function createMemoryRoomStore(): RoomStore & { snapshot(): ReadonlyMap<string, StoredRoom> };
// _sync/handle-sync.ts
export const SYNC_IP_HOURLY_LIMIT = 360;
export const SYNC_ERROR_CODES = ["method_not_allowed", "sync_not_configured", "too_large", "invalid_input", "rate_limited", "sync_conflict", "sync_unavailable"] as const;
export interface SyncHandlerDeps { token: string; rooms: RoomStore | null; usage: UsageStore; clock: Clock; log: LogSink; ip: string }
export function handleSync(request: Request, deps: SyncHandlerDeps): Promise<Response>;
export function readSyncToken(source?: Record<string, string | undefined>): string;   // BLOB_READ_WRITE_TOKEN, trimmed
```

- An empty token answers every request with `sync_not_configured` (503) (Requirement 15.1). `sync.ts` builds the Blob RoomStore only when the token is set.
- `GET /api/sync` with no query answers `200 { configured: true }`. `GET ?room=` validates the room as 22 base64url characters and answers `200 { envelope }`, or `204` when the room is empty (Requirement 15.4).
- `POST` order: method → Rate_Limiter on the sync bucket → `readCapped(SYNC_MAX_BODY_BYTES)` (`413`) → `TextDecoder` with `fatal` → `JSON.parse` → `SyncEnvelopeSchema.safeParse` (`400 invalid_input` on any failure) → `rooms.read(room)` → when a stored envelope exists and `version ≤ stored.version`, answer `409 sync_conflict { storedVersion }` → `rooms.write` with `ifMatch` of the read ETag (or `ifAbsent`) → `"conflict"` maps to the same `409` after a fresh read → `200 { version }` (Requirements 15.2, 15.3).
- The handler never decrypts, never logs `ct`, and logs only `{ endpoint: "sync", outcome, bytes: decodedLength(ct) }` through `logLine` with the token as the redaction key (Requirements 15.5, 15.6). Blob errors map to `502 sync_unavailable` with a friendly message and no stack. `redact` strips the token from every body.
- Each write passes `ttlDays: 60`, so a room disappears 60 days after its last write (Requirement 15.7).
- The Blob adapter uses `put("sync/<room>.json", JSON.stringify(envelope), { access: "private", allowOverwrite: true, ifMatch, ttlDays: 60, contentType: "application/json", addRandomSuffix: false, token })`. A new room uses `allowOverwrite: false`, so two first writes race safely. It maps `BlobPreconditionFailedError`, and the "already exists" error for a new room, to `"conflict"`. Reads use `get(..., { access: "private", useCache: false, token })` and parse the stored body with `SyncEnvelopeSchema`; an unparseable stored body counts as an empty room.

## Data Models

### New store Collections (in `SHELL_COLLECTIONS` and `INTERNAL_COLLECTIONS`)

| Collection | Fields | Record id | Synced | Extra |
|---|---|---|---|---|
| `hybrids` | `genomeId`, `parents`, `parentSpecies`, `titleValues`, `reasonValues`, `cut`, `bornAt` | Hybrid species | yes | 1 |
| `pieces` | `format`, `name`, `html`, `reads`, `writes`, `recordedWith`, `recordedAt` | Piece id | yes | 4 |
| `sync-journal` | `collection`, `recordId`, `changedAt`, `deleted` | `<collection>/<recordId>` | no (its instants travel inside the snapshot) | 5 |

The three are new names, so `defineShellCollections` never meets a `collection_conflict` on existing devices. They join `INTERNAL_COLLECTIONS`, so they are never bindable and never sent to the model. The Piece_Collection created when a piece grows is an ordinary user data Collection (`value`, `at`).

### Device_Record (edited `shell/profile/device-record.ts`)

```ts
export const PairingSchema = z.strictObject({
  roomId: Base64Url.length(22),
  key: Base64Url.length(43),                  // 32 raw bytes
  profileId: z.string().nullable(),           // null on the joining device until the first snapshot
  pairedAt: z.iso.datetime(),
  replacedOwnProfileId: z.string().nullable().exactOptional(),
});
export const SyncStateSchema = z.strictObject({ knownVersion: z.number().int().min(0), lastSyncedAt: z.iso.datetime().nullable() });
export const DeviceRecordSchema = z.strictObject({
  format: z.literal(1),
  activeProfileId: z.string(),
  ownProfileId: z.string().nullable(),
  language: z.enum(["system", "en", "es"]).exactOptional(),   // absent = "system"
  pairing: PairingSchema.exactOptional(),                      // at most one (Req 13.6)
  syncState: SyncStateSchema.exactOptional(),
});
```

A record written before this spec still parses. The Device_Record lives in its own IndexedDB database and is never part of a Sync_Snapshot (Requirement 16.1).

### Piece and Piece_Cache_Entry

```json
{
  "requests": ["A sketch pad I can draw on with my finger"],
  "piece": {
    "format": 1,
    "id": "sketch-pad-piece",
    "name": "Sketch pad",
    "html": "<style>…</style><canvas id=\"pad\"></canvas><script>…clay.put({ id, value, at })…</script>",
    "writes": "sketch-pad",
    "reads": "sketch-pad",
    "recordedWith": "claude-sonnet-5-5",
    "recordedAt": "2026-12-03T10:00:00.000Z"
  }
}
```

### Piece_Endpoint request and answer

- Request: `{ profileId, text, needs, collections: CollectionSchema[] }`, strict, at most 16 KB.
- `200`: `{ piece: Piece, origin: "model" | "fallback-model" | "cache" }`.
- Error: `{ code: PieceErrorCode, message }` with status 400, 405, 413, 429, 502 (`piece_rejected`, `model_unavailable`) or 503 (`cache_only`).

### Sync_Envelope, Sync_Snapshot and the sync API

- Envelope: `{ v: 1, alg: "A256GCM", room, iv, ct, version }` (see `SyncEnvelopeSchema`).
- Plaintext (encrypted only): `SyncSnapshot { format: 1, profileId, collections, entries[] }`.
- `GET /api/sync` → `200 { configured: true }` or `503 sync_not_configured`. `GET ?room=` → `200 { envelope }` or `204`. `POST` → `200 { version }`, `409 { code: "sync_conflict", message, storedVersion }`, or another Typed_Error.

### Hybrid record example

```json
{ "id": "spending-dev-news", "genomeId": "spending-dev-news-v1",
  "parents": ["spending-v2", "dev-news-v1"], "parentSpecies": ["spending", "dev-news"],
  "titleValues": { "a": "Spending", "b": "Dev News" },
  "reasonValues": { "a": "Spending", "b": "Dev News", "aTypes": ["form", "text"], "bTypes": ["cards"] },
  "cut": { "i": 2, "j": 1 }, "bornAt": "2026-12-03T10:00:00.000Z" }
```

`aTypes` and `bTypes` are stored as raw block types and turned into words with `hybrid.type.<type>` at render time, so the reason follows the UI_Language.

### I18n catalog growth (both `en.json` and `es.json`)

| Prefix | Keys (indicative) | Extra |
|---|---|---|
| `hybrid.*` | `title`, `reason`, `request`, `born.title`, `type.<8 kit types + custom>`, `list-separator`, `from` | 1 |
| `lab.cross.*` | `open`, `pick`, `from-a`, `from-b`, `accept`, `dismiss`, `none.same-species`, `none.not-alive`, `none.no-valid-cut` | 1 |
| `lab.card.*` | `parents`, `hybrid-reason`, `piece-written` | 1, 4 |
| `settings.language.*` | `label`, `system`, `en`, `es` | 2 |
| `voice.*` | `start`, `stop`, `listening`, `tooltip`, `error.denied`, `error.no-speech`, `error.no-mic`, `error.network`, `error.language`, `error.other` | 3 |
| `piece.*` | `remove`, `removed.title`, `removed.reason`, `grown.title`, `grown.reason`, `grow`, `grow.failed.<code>`, `navigated.title`, `navigated.reason`, `loading` | 4 |
| `request-bar.suggestion-piece` | the Piece_Demo_Request | 4 |
| `sync.*` | `title`, `pair`, `qr.warning`, `replace.confirm`, `join.title`, `join.reason`, `join.confirm`, `unpair`, `unpair.note`, `not-configured`, `needs-own`, `app-arrived.title`, `app-arrived.reason`, `status.not-set-up`, `status.not-paired`, `status.syncing`, `status.synced`, `status.failing.<reason>` | 5 |

### `.env.example`

Adds `BLOB_READ_WRITE_TOKEN=` with a comment that it is set by hand in Vercel after creating a private Blob store. No value is committed (Requirement 17.4).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The requirements name exactly four properties, and the prework reflection keeps exactly four. The reflection folded the overlapping criteria into them:

- 3.7 (the Hybrid validates) is the first clause of Property 1.
- 5.1 (no missing key), 5.2 (same Placeholders) and 5.4 (same plural forms) are Property 2. A plural form is a Placeholder of the same name in the translator's syntax, so the multiset covers it. The "no extra key" half of 5.1 is a one-line example next to it.
- 9.1, 9.4, 9.5, 9.6 and 9.7 are the clauses of Property 3.
- 15.2 and the "unchanged unless greater" half of 15.3 are Property 4.

The other testable criteria (merge laws, determinism, End_Condition choice, locked runs, voice reducer, guards) do not vary enough with input to justify more properties. They are example tests (see Testing Strategy).

### Property 1: Every hybrid is a valid app with exactly two parents and an acyclic family

*For any* two valid, living Incumbents of different species, any Population that holds them (with any mix of other living, on-trial, fossil and extinct Specimens), any per-parent Collection schemas that cover their bindings, and any `Random` seed, when `crossover` returns a Hybrid_Proposal, the Hybrid SHALL:

- pass `parseAppGenome`, the Validation_Registry's app-genome schema (`routeFile("genomes/apps/x.json")`) and `isBindableGenome(hybrid, proposal.collections, undefined, takenCustomIds)`;
- have `parents` deep-equal to `[a.id, b.id]`;
- leave `isAcyclic(lineageGraph([...population, hybridSpecimen]))` true.

**Validates: Requirements 3.8, 3.7, 3.1**

### Property 2: The Spanish catalog mirrors the English one, key by key and placeholder by placeholder

*For any* key of `src/i18n/en.json`, `src/i18n/es.json` SHALL hold that key, and the sorted multiset `placeholders(es[key])` SHALL equal `placeholders(en[key])`, plural Placeholders `{name:one|other}` included.

**Validates: Requirements 5.6, 5.1, 5.2, 5.4**

### Property 3: A custom piece is always caged and can only touch its own `writes` Collection

*For any* Piece that passes `pieceCheck`, any theme and UI_Language, any block context (with or without `writes`, with any Collection schema), and any sequence of Piece_Host_Events (arbitrary JSON messages, messages whose `fromFrame` is false, well-formed and malformed `put`/`delete`/`event`/`resize`/`ready` messages, `readsChanged` and `load` events):

- `buildPieceFrame(piece, theme, lang)` SHALL return `sandbox === "allow-scripts"`, a `srcdoc` whose first element in `<head>` after `<meta charset>` is the `<meta http-equiv="Content-Security-Policy">` with exactly `PIECE_CSP`, and no other attributes;
- every `put` effect `pieceHostStep` emits SHALL target `block.writes`, come from a `fromFrame` message that parses as `PieceToHostSchema`, and satisfy `recordFitsCollection`;
- every `remove` effect SHALL target `block.writes` and come from a parsed `delete` message from the frame;
- no `put` or `remove` effect SHALL be emitted for a block without `writes` or after the host is dead;
- every `post` effect SHALL be either `data` carrying exactly the latest `readsChanged` records or `theme`.

**Validates: Requirements 9.9, 9.1, 9.4, 9.5, 9.6, 9.7**

### Property 4: The relay stores nothing but strict AES-GCM envelopes

*For any* request body sent to `POST /api/sync` (valid envelopes, envelopes with one field mutated, extra or missing keys, wrong `v` or `alg`, a room of the wrong length or alphabet, a non-canonical or wrong-length `iv`, a `ct` under 16 bytes or over 512 KB, a non-positive or non-integer `version`, arbitrary JSON, and non-UTF-8 or non-JSON bytes), over any prior room contents:

- `handleSync` SHALL change the RoomStore only when the body parses with `SyncEnvelopeSchema` and its `version` is greater than the stored one, and the stored value SHALL then deep-equal the parsed envelope;
- every other body SHALL get a Typed_Error response (`invalid_input`, `too_large` or `sync_conflict`) with no stack trace or token, and SHALL leave the RoomStore deep-equal to its prior contents.

**Validates: Requirements 15.8, 15.2, 15.3**

## Error Handling

| Where | Failure | What the user sees / what happens | Requirement |
|---|---|---|---|
| Crossover | same species, not alive, no valid cut | `lab.cross.none.<code>`, one sentence; no birth button | 2.2, 2.3, 2.5, 4.3 |
| Hybrid birth | a store write fails | the birth stops; records already written are rolled back; one-line `hybrid.born.failed`; parents unchanged | 4.4 |
| Hybrid Undo | the Hybrid has already mutated | the Undo is withdrawn; the Hybrid lives on as a species | 4.5, 4.8 |
| Language | Device_Record write fails | the language changes for this session; the memory copy keeps it | 6.2 |
| Voice | no Speech_API | no Voice_Button; typing works | 7.1 |
| Voice | `error` event | stops listening; `voice.error.<code>` in one line; field kept | 7.5 |
| Piece_Check (device) | an answer or a stored Piece fails | the block shows "still growing"; growing shows `piece.grow.failed.rejected` | 9.3, 11.4 |
| Piece_Frame | a message from another source or one that fails to parse | dropped silently | 9.4 |
| Piece_Frame | a `put` that doesn't fit, or a store write that rejects | dropped; the piece gets no ack and the store is unchanged | 9.6 |
| Piece_Frame | a second `load` (the frame navigated) | frame torn down, Piece removed, `piece.navigated` Notification | design addition |
| Piece_Endpoint | bad method, size, shape | `method_not_allowed` 405, `too_large` 413, `invalid_input` 400 | 10.1 |
| Piece_Endpoint | guards | `cache_only` 503, `daily_cap_reached` 429, `rate_limited` 429 with `retry-after` | 10.2 |
| Piece_Endpoint | provider failure after the fallback model | `model_unavailable` 502; auth or spend failures enter Cache_Only_Mode | 10.6 |
| Piece_Endpoint | two invalid answers, or no time for a repair | `piece_rejected` 502 | 10.5 |
| Piece_Client | network failure and no bundled entry | `failed` → `piece.grow.failed.offline`; Unborn_Species kept | 11.4 |
| Record_Cache_Script | the demo request is not "not yet", or the piece is rejected | reported; no file written; non-zero exit | 12.2 |
| Pairing | sync not configured / demo Profile | `sync.not-configured` / `sync.needs-own`; no pairing | 13.1, 16.3 |
| Join | bad `#pair=` fragment | fragment removed; nothing stored; no dialog | 13.3 |
| Sync client | decrypt, parse or room mismatch | envelope dropped; local data kept; `failing / decrypt` | 14.3 |
| Sync client | merged record fails validation, or a Collection schema conflicts | record or Collection skipped; `failing / rejected-records` | 14.4 |
| Sync client | snapshot over 512 KB | not sent; `failing / too-large` | 15.2 |
| Sync client | offline / 5xx / 429 | `failing / offline`, `failing / server` or `failing / rate-limited`; retried on the next schedule | 16.4 |
| Sync_Endpoint | no token | `sync_not_configured` 503 for every request | 15.1 |
| Sync_Endpoint | stale version or lost race | `sync_conflict` 409 with `storedVersion` | 15.3 |
| Sync_Endpoint | Blob error | `sync_unavailable` 502, friendly message, token redacted | 15.5 |

Every endpoint response goes through `respond`/`typedError`, so `redact` removes the API key or the Blob token from any body, and no stack trace is serialized (Requirements 10.6, 15.5).

### Residual risk (Custom_Pieces)

The sandbox and CSP block network APIs, storage, cookies, popups, form submission, top navigation and string-to-code. A frame can still navigate itself, and the textual Piece_Check cannot prove that obfuscated script never reaches `location`. The `navigation` and `computed-global` rules make that hard. The tripwire removes a piece on its first navigation, and a piece only ever holds the records of its own `reads` Collection. The README states this limit in one line rather than claiming more.

## Testing Strategy

Vitest + fast-check, tests next to the code (`*.test.ts`, `*.prop.test.ts`). Every test uses fakes: the `FakeAiProvider`, `createInMemoryStore`, `fixedClock`/`scriptedClock`, a seeded `createRandom`, `createMemoryRoomStore`, a fake `SpeechAdapter`, a mocked `@vercel/blob` module for the Blob adapter, and fixture Pieces under `src/core/pieces/testing/`. No test calls the Anthropic API or Vercel Blob, reads `.env`, or reads `src/demo/cache/` (fixture caches are built in `testing/` modules).

### Property-based tests (fast-check, at least 100 runs each, one test per property)

| Property | File | Generators |
|---|---|---|
| 1 | `src/core/evolution/crossover.prop.test.ts` | Spec 1 genome arbitraries constrained to bindable genomes over a generated Collection set; two distinct species; a Population mixing statuses; locks drawn from `lockablePaths`; a seed |
| 2 | `src/i18n/catalogs.prop.test.ts` | `fc.constantFrom(...Object.keys(en))` with `numRuns ≥ max(100, keys)`, plus an exhaustive loop in the same test |
| 3 | `src/shell/pieces/piece-host.prop.test.ts` | Pieces assembled from safe HTML/CSS/JS fragments, filtered by `pieceCheck`; contexts with and without `writes`; sequences of host events from `fc.oneof` over arbitrary JSON, foreign-source flags, valid and invalid records, `load` |
| 4 | `src/pages/api/_sync/handle-sync.prop.test.ts` | valid envelopes (random bytes → base64url), single-field mutations, extra keys, arbitrary JSON and byte arrays; prior RoomStore contents |

Each test carries the tag comment `// Feature: clayos-extras, Property <n>: <property title>`.

### Example and integration tests (a few per surface)

- **Reproduction:** each No_Hybrid code; `cutPairs` completeness; the same seed giving the same result twice (2.7); blocks copied whole, `custom.piece` included (2.6); `gen` and species suffixes (3.1, 3.2); catalog title, request and reason (3.3); a collection conflict rejecting a cut (3.4); the three End_Condition cases (3.5); locked-run and non-block lock cases (3.6); the Cross_Control flow, accept, Undo with the write log restoring an edited parent record (4.1 to 4.5); foreign parent nodes and card rows (4.6, 4.7); a hybrid newborn going through one mutation and an extinction in the engine (4.8).
- **Bilingual_UI:** `catalogDrift` catching a doctored catalog (5.5) and reporting no extra keys (5.1); `resolveUiLanguage` cases; switching the language re-renders a Desktop with an open window, keeps the window and the store, writes the Device_Record, and sets `<html lang>` (6.2, 6.3); `Intl` output in `es-419` for the lab date and the Trial_Meter (6.3); a genome title and a hypothesis staying as written (6.5).
- **Voice:** no button without the API (7.1); press, result, stop, end, error sequences on `voiceReducer`, with no submit ever (7.2 to 7.5); `lang` passed to the adapter in both languages; keyboard activation and `aria-pressed` (7.7).
- **Custom_Pieces:** a fixture per Piece_Check rule and one with several reasons at once (8.2 to 8.6); the validate script on a fixture Piece_Cache directory (8.7); a scan that `srcdoc` appears only in `piece-frame.ts` (9.2); renderer resolution with passing, failing and missing Pieces (9.3); remove and Undo (9.8); `handlePiece` with the FakeAiProvider for cache hit, Cache_Only_Mode, the daily cap of 5, repair success, `piece_rejected`, the key never in a body or log, and a Request_Context with no records (10.1 to 10.6); `growUnborn` success, Undo and failure (11.2 to 11.4); a `custom` block surviving every Mutation_Operator (11.6); `record-cache --only=pieces` with a fake provider for the Not_Yet path, the buildable path writing nothing, and only the two files written (12.1 to 12.3); `PIECE_DEMO_READY` and the chip (12.4); a cached Not_Yet_Answer passing through `handleBirth` and the Birth_Client unstamped.
- **Live_Phone:** `encodePairFragment`/`decodePairFragment` round trip and rejects; the inline stripper removing the fragment before the island boots (13.3); a `fetch` spy proving the key never leaves the device (13.4); pair, replace, unpair and restoring `replacedOwnProfileId` (13.2, 13.5, 13.6); seal and open round trip, distinct `iv`s, a wrong key, a wrong room or a wrong version failing (14.1 to 14.3); merge cases for later-wins, tombstone ties, schema conflict and an invalid record, plus fixed-example checks of commutativity and idempotence (14.4); the engine schedule on a scripted clock: 5 s debounce, 30 s pulls while visible, focus pull, conflict retry (14.5, 16.4); status strings (14.6); `handleSync` for no token, GET configured/empty/latest, the rate limit, a log line without `ct`, and the Blob adapter receiving `access: "private"`, `ttlDays: 60` and `ifMatch` (15.1, 15.4 to 15.7); a snapshot that excludes the Device_Record and other Profiles (16.1); a synced app's Dock tile and Notification (16.2); the demo Profile not being pairable (16.3).
- **Cross-cutting:** the existing custom-cursor scan covers the new files and the Piece_Check covers piece html (17.3); every new key exists in both catalogs (17.1, through Property 2); `.env.example` lists `BLOB_READ_WRITE_TOKEN` with no value (17.4); the `/os` build test still passes with `lang` set at runtime.

### Gates

After each extra: `npm test`, `npm run validate`, `npm run build` (Requirement 1.2). After the last: the Demo_Keeper_Run with the demo-keeper agent, every FAIL fixed, the report saved to `.kiro/specs/clayos-extras/demo-keeper-report.md`, and a final run of the three commands with no environment variables set (Requirements 18.3, 18.4).

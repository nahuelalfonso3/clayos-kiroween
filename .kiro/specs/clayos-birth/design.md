# Design Document

## Overview

This spec (Spec 3) makes apps be born from requests. A request typed in the Spec 2 Request_Bar, or picked from a Suggestion_Chip, reaches the Desktop's Request_Handler, which this spec replaces with a birth handler. The handler calls `POST /api/birth` through the Birth_Client. The server classifies the request as buildable, partly buildable or not yet, asks Claude for a genome that adapts the closest Birth_Template, validates it, repairs or falls back once, and answers. The Birth_Window opens at once in the Forming_State and streams its blocks in through the Spec 2 GenomeRenderer; the newborn joins the Dock and is saved on the device.

Alongside birth, the spec adds `GET /api/news` (Hacker News feeding the read-only `news` source), `GET /api/health`, the response cache recorded from real model output by `npm run record-cache`, the spend guard, and `npm run birth-check`.

Everything stands on Spec 1 (`.kiro/specs/clayos-foundation/`) and Spec 2 (`.kiro/specs/clayos-desktop/`) and reuses their names unchanged: `parseAppGenome`, `AppGenomeSchema`, `KIT_TYPES`, `fallbackTemplate`/`FALLBACK_TEMPLATES`; the app-facing `DataStore` and the privileged `SystemSourceFeed` from `createIndexedDbStore`/`createInMemoryStore`; `NEWS_COLLECTION`, `DEMO_PROFILE_ID`, `createProfile`; `Clock` and `Random`; the Validation_Registry in `scripts/validation-registry.ts`; and from Spec 2 the `Desktop`, its `RequestHandler`/`RequestEvent`, the Window_Manager, the `GenomeRenderer` and its appended-block streaming (Spec 2 Requirement 21), the `NotificationCenter` list helpers, the `Dock`, the `InstalledApp` list, `appTitle`, and `src/i18n/en.json` with `createTranslator`.

Four commitments shape the design:

1. **The AI is reached only from the server, only through one interface.** The browser never calls Anthropic. Every server endpoint reaches a model only through the `AiProvider` interface in `src/pages/api/_ai/`, so the provider can be swapped and every test uses a `FakeAiProvider` (Requirements 1.1, 1.2, 14.2).
2. **The pipeline always answers.** For any request text, any Store_Schema, any model output string (valid JSON or not) and any Provider_Failure, the Birth_Pipeline returns a Born_Answer with a Bindable_Genome or a well-formed Not_Yet_Answer. The ladder is generate → validate → one repair → cache → fallback template, at most two model calls, within 45 seconds (Requirements 9, 12).
3. **Guard before spend.** No request that exceeds the Size_Cap or a cap ever reaches the model; the demo profile is cache-first; and the demo-path requests answer from cache under any failure (Requirements 6, 7, 13). The API key never appears in a response, a log line or the client build (Requirement 14).
4. **The core stays untouched and portable.** All new code lives in `src/pages/api/`, `src/ai/`, `src/shell/`, `src/demo/` and `scripts/`. `src/core/` gains nothing; the Birth_Templates and every schema module import nothing from `src/shell/`, `src/kit/` or `src/ai/`. The Spec 1 boundary and determinism scans keep holding.

### Research summary and version decisions

Checked against the installed packages and current docs while writing this design (`tech.md`: use the latest stable versions; check current docs for an API detail you are unsure of).

- **Anthropic SDK `@anthropic-ai/sdk@^1.14` with structured outputs.** The adapter asks for JSON constrained by a schema through `output_config.format` (`{ type: "json_schema", schema }`) and reads the model's text from the response. The JSON Schema language is a subset: no `minLength`/`maxLength`/`minimum`/`maximum`, no recursive schemas, no `oneOf` (use `anyOf`), `additionalProperties` must be `false`, array `minItems` only 0 or 1; unsupported constraints trigger a 400 unless stripped. The SDK exposes `transformJSONSchema()` (from `@anthropic-ai/sdk/lib/transform-json-schema`) which removes unsupported constraints and moves them into field descriptions, and `jsonSchemaOutputFormat()` (from `@anthropic-ai/sdk/helpers/zod`-adjacent helpers) which transforms a raw schema by default. Because the AiProvider receives a plain JSON Schema (Requirement 1.1) and ClayOS validates every answer with Zod itself, the adapter passes the schema through `transformJSONSchema()` before sending it and relies on its own Zod validation for correctness, not the SDK's. `stop_reason` can be `"refusal"` or `"max_tokens"`; both are treated as a Provider_Failure with no usable text. ([Structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)) Content was rephrased for compliance with licensing restrictions.
- **Prompt caching.** The Fixed_Prompt is sent as a system block carrying `cache_control: { type: "ephemeral" }`, and the Request_Context follows as the user turn, so the long unchanging prefix is cached across births (Requirement 3.6). Note the structured-output grammar also injects its own system prompt and the schema is cached separately for 24 h; changing the schema invalidates the prompt cache, which is why the Model_Output_Schema is a build-time constant. ([Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), structured-outputs caching note.)
- **Typed SDK errors.** The adapter maps the SDK's error classes to Provider_Failure reasons: `AuthenticationError` (401) and the spend classes under `RateLimitError` whose `errorCode` is `enforced_spend_limit_reached`/`contract_spend_limit_reached` (plus a 400 `BadRequestError` naming a spend limit) → `auth_or_spend` (no fallback, enter Cache_Only_Mode); `OverloadedError` (529), `RateLimitError` (429), `NotFoundError` (404, retired/unknown model), `APIConnectionTimeoutError`/`APIConnectionError`, and a 5xx `InternalServerError` → `transient` (try the fallback model). Each SDK `APIError` carries `errorCode`, so the adapter distinguishes a spend-cap 429 from an ordinary rate-limit 429. ([API errors](https://platform.claude.com/docs/en/api/errors))
- **Timeouts.** The SDK accepts a per-call `timeout`; the adapter sets 20 s per model call and also races a `setTimeout` so an abort always produces a typed timeout Provider_Failure (Requirement 1.7). The Birth_Pipeline caps its whole answer at 45 s (Requirement 12.2) and the Birth_Client at 50 s (Requirement 18.4) with `AbortController`.
- **Health reachability with no tokens.** `GET /api/health` checks a model with `client.models.retrieve(modelName)`, a metadata lookup that generates no tokens (Requirement 17.3), cached for 60 s.
- **Zod → JSON Schema.** Zod 4 ships `z.toJSONSchema` (confirmed on the installed `zod@^4.6`), used to derive the Model_Output_Schema's JSON Schema from the Zod schema (Requirement 3.6). The result is passed through the SDK's `transformJSONSchema()` before it reaches the wire.
- **Astro Vercel on-demand routes.** `astro.config.mjs` stays `output: "static"`; each API route opts in with `export const prerender = false`, so the three endpoints become Vercel serverless functions while `/os` and `/os/kit` stay prerendered (Requirement 23). The adapter's `maxDuration` is set to 60 s (Vercel's default ceiling is 300 s on all plans, comfortably above the 45 s pipeline budget). ([Astro Vercel adapter](https://docs.astro.build/en/guides/integrations-guide/vercel), [Vercel function limits](https://vercel.com/docs/functions/limitations)) Content was rephrased for compliance with licensing restrictions.
- **Server env at request time.** API handlers read `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_FALLBACK_MODEL` and `CLAYOS_CACHE_ONLY` from `process.env` when a request is handled (Requirement 1.4). `astro:env/server` is virtual and usable in routes, but `process.env` reads the live Vercel environment and keeps the scripts (`birth-check`, `record-cache`) identical in-process, so the adapter reads `process.env` behind a tiny `readServerEnv()` helper confined to `src/pages/api/`.
- **Hacker News API.** `GET https://hacker-news.firebaseio.com/v0/topstories.json` returns an id array; `GET /v0/item/{id}.json` returns an item with `type`, `title`, `url`, `score`, `descendants`, `dead`, `deleted`. Items without a `url` link to `https://news.ycombinator.com/item?id={id}` (Requirement 15.4). ([HN API](https://github.com/HackerNews/API))

## Architecture

### Module map (structure.md boundaries)

```
src/
  pages/api/                       on-demand endpoints; the only code that reaches Anthropic
    _ai/
      ai-provider.ts               AiProvider interface, ModelAnswer, ProviderFailure (types only)
      anthropic-adapter.ts         Anthropic_Adapter on @anthropic-ai/sdk; error mapping; 20s timeout
      server-env.ts                readServerEnv(): API_Key, Primary_Model, Fallback_Model, CLAYOS_CACHE_ONLY
      redact.ts                    redact(text, key): replaces the key value with a marker
      log.ts                       appendLog(line): the server log sink (safe fields only)
      testing/fake-ai-provider.ts  FakeAiProvider (scripted outputs/failures) — used by every test
    _birth/
      model-output-schema.ts       Model_Output_Schema (Zod) + its JSON Schema via z.toJSONSchema
      birth-answer.ts              BirthAnswerSchema, BornAnswerSchema, NotYetAnswerSchema (Zod)
      birth-templates.ts           one Birth_Template per App_Type (pure data; no shell/kit/ai import)
      prompt.ts                    buildFixedPrompt(), buildRequestContext() (pure)
      bindable.ts                  isBindableGenome(genome, schema, newCollection) (pure)
      stamping.ts                  stamp(genome, { request, clock }) (pure)
      species.ts                   toSpecies(text), closestKitPiece(text) (pure, deterministic)
      cache-key.ts                 cacheKey(text) (pure)
      response-cache.ts            ResponseCache type + lookup(cache, text) (pure over injected entries)
      birth-pipeline.ts            runBirth(request, deps): the generate→repair→cache→fallback ladder
    _guard/
      usage-store.ts               UsageStore interface + InMemoryUsageStore
      rate-limiter.ts              checkRateLimit(ip, clock, usage)
      spend-guard.ts               SpendGuard: caps, Demo_Daily_Ceiling, Cache_Only_Mode
    _news/
      hacker-news.ts               fetchTopStories(fetch, clock): HN fetch + Zod + mapping
      news-cache.ts                in-instance 15-minute store + News_Snapshot fallback
    birth.ts                       POST /api/birth   (prerender = false)
    news.ts                        GET  /api/news    (prerender = false)
    health.ts                      GET  /api/health  (prerender = false)
  ai/                              browser clients: call /api/* only
    birth-client.ts                BirthClient.requestBirth(...) + Bundled_Cache fallback + id dedupe
    news-client.ts                 NewsClient.fetchNews()
    bundled-cache.ts               the Response_Cache + News_Snapshot bundled into the client build
  shell/
    desktop/Desktop.tsx            (edited) wires the birth handler, News_Feeder, apps/unborn collections
    birth/birth-handler.ts         createBirthHandler(deps): RequestHandler driving Birth_Windows
    birth/birth-windows.ts         pure reducer for Birth_Window state (forming/born/not-yet/error)
    news/news-feeder.ts            NewsFeeder: fetch + feed `news` through SystemSourceFeed, every 15 min
  demo/
    cache/birth/*.json             one Cache_Entry per Demo_Path_Request (written by record-cache)
    cache/news-snapshot.json       captured News_Stories, the live-fetch fallback
    requests.json                  30 varied requests with expected Classification
  i18n/en.json                     (edited) birth, not-yet and error strings
scripts/
  validation-registry.ts          (edited) append the three new entries
  birth-check.ts                   npm run birth-check
  record-cache.ts                  npm run record-cache
astro.config.mjs                   (edited) maxDuration: 60
```

Dependency rule (enforced by the Spec 1 scans): only `src/pages/api/` imports `@anthropic-ai/sdk`; `src/ai/` and `src/shell/` import no SDK and call only `/api/*`; `src/core/` imports nothing from these layers; the Birth_Templates and schema modules import nothing from `src/shell/`, `src/kit/` or `src/ai/` (Requirement 4.3). Schema modules (`model-output-schema.ts`, `birth-answer.ts`, `cache-key.ts`) import only `zod` and the Spec 1 `AppGenomeSchema`, so `scripts/validation-registry.ts` can import the Cache_Entry schema without pulling the SDK.

### Request flow: birth

```mermaid
flowchart TD
  U[Request_Bar / Suggestion_Chip] -->|RequestEvent| BH[birth-handler in Desktop]
  BH -->|open Birth_Window, Forming_State| WM[Window_Manager]
  BH -->|requestBirth text, profileId, collections| BC[Birth_Client src/ai]
  BC -->|POST /api/birth| EP[Birth_Endpoint]
  EP --> G1{method / size cap}
  G1 -->|bad| TE[Typed_Error]
  G1 -->|ok| CK{Response_Cache hit on Cache_Key?}
  CK -->|yes| CA[cache answer, Answer_Origin cache]
  CK -->|no| SG{Spend_Guard + Rate_Limiter}
  SG -->|blocked| TE
  SG -->|allowed| BP[Birth_Pipeline]
  BP -->|AiProvider| AP[Anthropic_Adapter or Fake]
  AP -->|primary then fallback model| M[(Claude)]
  BP -->|validate, 1 repair, else cache/template| BA[Birth_Answer]
  BA --> BC
  CA --> BC
  TE --> BC
  BC -->|Born / Not_Yet / error| BH
  BH -->|defineCollection? stream blocks| GR[GenomeRenderer]
  BH -->|save apps/unborn, notify, dock tile| DK[Dock + Notification_Center + Store]
```

The Birth_Endpoint's order is fixed and is the subject of Properties 1 and 3: **(1)** method and 413-before-parse; **(2)** parse + strict Zod + Size_Cap; **(3)** Response_Cache lookup on the Cache_Key (for any profile, before anything that could reach the model — Requirement 7.1, 13.5); **(4)** Spend_Guard (Cache_Only_Mode, demo ceiling, per-profile daily cap) and Rate_Limiter; **(5)** the Birth_Pipeline. A cache hit at step 3 short-circuits steps 4–5 and never touches a counter (Requirements 6.3, 7.11, 13.5).

### The AiProvider seam

```ts
// _ai/ai-provider.ts
export interface ModelAnswer { text: string; model: string }      // the output + which model answered
export type ProviderFailureReason =
  | "timeout" | "overloaded" | "rate_limited" | "model_not_found"
  | "network" | "auth" | "spend_limit" | "empty_output" | "unknown";
export interface ProviderFailure { kind: "failure"; reason: ProviderFailureReason; message: string }
export type ProviderResult = { kind: "answer"; answer: ModelAnswer } | ProviderFailure;

export interface AiProvider {
  /** Fixed_Prompt (cached prefix) + Request_Context, constrained by a JSON Schema. */
  complete(input: {
    fixedPrompt: string;
    requestContext: string;
    jsonSchema: Record<string, unknown>;
  }): Promise<ProviderResult>;
}
```

- `Anthropic_Adapter` builds the SDK client with the API_Key from `readServerEnv()` **when a request is handled** (Requirement 1.4), sends the Fixed_Prompt as a cached system block and the Request_Context as the user turn, passes `output_config.format` built from the transformed JSON Schema, and sets a 20 s per-call timeout (Requirements 1.3–1.7). On a `transient` failure of the Primary_Model it makes one Fallback_Model call with the same prompt and schema; on an `auth`/`spend_limit` failure it returns immediately without the fallback (Requirements 2.1–2.4). It reports which model answered (Requirement 2.2). It never returns raw SDK errors; it maps them to `ProviderFailure` reasons and runs every outgoing message through `redact()`.
- `FakeAiProvider` returns scripted `ProviderResult`s in sequence (one per `complete` call, so a test can script the generation call and the repair call independently) and records every call, so a test can assert the provider was never called (Properties 1, 3) and exercise every branch without the network (Requirement 1.8).

### The Birth_Pipeline ladder

`runBirth(request, deps)` is pure over its injected `deps` (`AiProvider`, `Clock`, `Random`, the Fixture/real `ResponseCache`, and the Fixed_Prompt). It never reads env, the wall clock or global randomness (Requirement 12.4). Its ladder, bounded to at most one generation call and one repair call (Requirement 9.6):

```mermaid
flowchart TD
  S[runBirth] --> GEN[AiProvider.complete generation]
  GEN -->|failure| F1{cache hit?}
  GEN -->|answer| V1{parse JSON, Model_Output_Schema, build+stamp, Bindable?}
  V1 -->|valid not-yet| NY[Not_Yet_Answer]
  V1 -->|valid born| BORN[Born_Answer origin model/fallback-model]
  V1 -->|invalid| REP[AiProvider.complete repair with errors + prev output]
  REP -->|failure| F1
  REP -->|answer| V2{same validation}
  V2 -->|valid| OUT[Born_Answer / Not_Yet_Answer]
  V2 -->|invalid| F1
  F1 -->|yes| CA[cache answer origin cache]
  F1 -->|no| FT[Born_Answer from Fallback_Template, origin fallback-template]
```

- Classification comes from the model's own output (Requirement 8.1). `buildable`/`partly buildable` → Born_Answer; `not yet` → Not_Yet_Answer (Requirements 8.2, 8.3). A `partly buildable` output with no Missing_Sentence, or a `not yet` output missing any of its three sentences, counts as invalid and triggers the one repair (Requirements 10.2, 11.2).
- Stamping sets the fields the model never chooses (`id = <species>-v1`, `gen = 1`, `parents = []`, `born` from the Clock, `request` from the text, `hypothesis = null`, `format = 1`) (Requirement 9.1). A built genome is accepted only when it is a Bindable_Genome against the request's Store_Schema and the proposed New_Collection (Requirement 9.2).
- A `custom` block is never accepted at birth: the Bindable_Genome check requires every block `type` to be one of the eight `KIT_TYPES`, so a `custom` block fails and routes to repair/fallback (Requirements 9.2, and the "closest app" fallback).
- The closest kit piece for a Fallback_Template is a pure function of the request text (`closestKitPiece(text)`), so the same text always yields the same piece (Requirement 9.5). The fallback Born_Answer stamps that template, derives the species from the text, and carries Answer_Origin `fallback-template` (Requirement 9.4).
- **Guarantee (Property 2 / Requirement 12.3):** every path ends in a Born_Answer whose genome is Bindable or a Not_Yet_Answer with no genome. The only ways out are: a valid model Born/Not_Yet, a valid repaired Born/Not_Yet, a cache hit, or a Fallback_Template Born_Answer — and the Fallback_Template is a Spec 1 template that is Bindable by construction (it reads/writes nothing, so it binds against any schema).

### Spend guard and usage

```ts
// _guard/usage-store.ts
export interface UsageStore {
  // rolling-hour per-IP model-bound count (Rate_Limiter)
  countIpInLastHour(ip: string, now: Date): number;
  recordIp(ip: string, now: Date): void;
  // per-UTC-day model-bound counts, keyed by profileId; "demo" is DEMO_PROFILE_ID
  countProfileToday(profileId: string, now: Date): number;
  recordProfile(profileId: string, now: Date): void;
  // AI_Requests_Today across every profile, and Cache_Only_Mode until end of UTC day
  countAiRequestsToday(now: Date): number;
  cacheOnlyUntil(): Date | null;
  enterCacheOnlyUntilEndOfDay(now: Date): void;
}
```

`InMemoryUsageStore` keeps counts per server instance (no shared service, per the settled decision). A single `recordModelBound(profileId, ip, now)` bumps the per-IP, per-profile and AI_Requests_Today counters together, and is called **only** when a request is actually sent to the AiProvider, so cache answers never move a counter (Requirements 6.3, 7.11, 13.5). The Spend_Guard composes the checks in the endpoint order above and returns a decision: `allow`, or a Typed_Error (`rate_limited` 429 + `Retry-After`, `daily_cap_reached` 429, `cache_only` 503). Cache_Only_Mode holds when the API_Key is empty/unset, when `CLAYOS_CACHE_ONLY=true`, or until the end of the UTC day after an `auth`/`spend_limit` failure (Requirements 2.5, 7.5). Reaching the Demo_Daily_Ceiling only changes uncached demo requests; it leaves Cache_Only_Mode and the "Start your own" caps as they were (Requirement 7.10).

### News

`GET /api/news` holds a 15-minute in-instance copy. On a miss it fetches `topstories.json`, then fetches items until it has the first 7 of `type` `story` that have a title and are neither dead nor deleted, validating each with a Zod schema and skipping failures (Requirements 15.2, 15.8). It maps each to a News_Story (`id = hn-<id>`, `title`, `summary = <points> points · <comments> comments`, `source = host of url`, `url`, with the HN discussion URL when the item has none) (Requirement 15.4). The whole fetch is bounded at 8 s; on failure or timeout it serves the last copy, or the News_Snapshot when none is stored (Requirement 15.5). The answer carries the stories, the fetch instant and a source of `live`/`stored`/`snapshot`, with a `Cache-Control: public, max-age=900, s-maxage=900` header (Requirements 15.6, 15.7). The browser `NewsFeeder` fetches `/api/news` on Desktop start and every 15 minutes, validates the answer, and feeds the stories into `news` through the `SystemSourceFeed` the Desktop keeps; if the endpoint can't be reached and `news` is empty, it feeds the News_Snapshot from the Bundled_Cache (Requirement 16). News records carry no `at` field, so Dev News's `{{count news today}}` counts every fed story; the feed holds 7, matching the cards `limit` of 7.

### Health

`GET /api/health` reports the Primary and Fallback model names and reachability (each checked with `models.retrieve`, result reused for 60 s), whether the last model call of the instance used the fallback, whether Cache_Only_Mode holds, whether an API_Key is configured, AI_Requests_Today, the demo profile's model-bound count today with the Demo_Daily_Ceiling of 150, and whether that ceiling is reached (Requirement 17.2). Under Cache_Only_Mode it reports both models as not checked and makes no lookup (Requirement 17.6). It reads counts from the same `UsageStore` the Spend_Guard writes and labels them as this instance's (Requirement 17.7). It returns no key value, IP or profile id (Requirement 17.5).

### Desktop wiring (edits to Spec 2)

The Desktop gains, at its composition edge: the `apps` and `unborn` Internal_Collections defined at startup (Requirement 19.13); the `SystemSourceFeed` kept from the store bootstrap and handed only to the `NewsFeeder` (Requirement 16.1); loading saved `apps` genomes that pass `parseAppGenome` into the Installed_Apps after the Demo_Genomes (Requirement 19.8); and a default `RequestHandler` built by `createBirthHandler`. The handler opens a focused Birth_Window within 100 ms in the Forming_State (Requirement 19.2), calls the Birth_Client, and on each outcome drives the Birth_Window reducer: a Born_Answer defines any New_Collection, streams blocks 120 ms apart via the GenomeRenderer, adds the Dock tile, saves the genome in `apps`, and posts a birth Notification with an Undo; a Not_Yet_Answer shows the explanation and a Closest_Request button, and saves an Unborn_Species with an Undo; a Typed_Error or failed call closes the window and posts a reason from `en.json` (Requirement 19). While a window forms, the Request_Bar stays usable (Requirement 19.14). The idb-keyval store bootstrap now returns both faces to the Desktop, which keeps `feed` private.

## Components and Interfaces

### Model output and birth answer schemas (`_birth/model-output-schema.ts`, `_birth/birth-answer.ts`)

```ts
// What the model returns (constrained output). Pure Zod; strict objects.
export const ModelOutputSchema = z.discriminatedUnion("classification", [
  z.strictObject({
    classification: z.literal("buildable"),
    template: z.enum(APP_TYPES),            // the Birth_Template it adapted (Requirement 3.2)
    species: z.string(),
    purpose: z.string(),
    blocks: z.array(ModelBlock).min(1).max(12),
    end: z.strictObject({ when: z.string(), message: z.string() }).optional(),
    newCollection: ModelCollection.optional(),
  }),
  z.strictObject({
    classification: z.literal("partly buildable"),
    template: z.enum(APP_TYPES),
    species: z.string(), purpose: z.string(),
    blocks: z.array(ModelBlock).min(1).max(12),
    end: z.strictObject({ when: z.string(), message: z.string() }).optional(),
    newCollection: ModelCollection.optional(),
    missing: z.string(),                    // Missing_Sentence (Requirement 10.1)
  }),
  z.strictObject({
    classification: z.literal("not yet"),
    explanation: z.string(),                // Explanation_Sentence
    needs: z.string(),                      // Needs_Sentence
    closest: z.string(),                    // Closest_Request
  }),
]);
// ModelBlock is the genome block without the stamped fields; a custom type is absent
// from the enum, so the model cannot propose one. Sentence length (<=200, no line
// break) and species shape are enforced by Zod refinements on the built Birth_Answer,
// not on the wire schema, because the API drops minLength/maxLength (see research).

export const JSON_SCHEMA = z.toJSONSchema(ModelOutputSchema);  // Requirement 3.6
```

`birth-answer.ts` exports `BornAnswerSchema` (classification, a full `AppGenomeSchema` genome, optional `newCollection`, optional `missing`, `origin`), `NotYetAnswerSchema` (classification `not yet`, `explanation`, `needs`, `closest`, `origin`, and **no genome**), and their union `BirthAnswerSchema`, each refined so every sentence is one line of at most 200 characters and the Closest_Request at most 120 (Requirement 8.5). The Birth_Pipeline validates its output against these before the endpoint returns (Requirement 8.4), and the Birth_Client validates answers against them too (Requirement 18.2).

### Bindable_Genome (`_birth/bindable.ts`)

```ts
export function isBindableGenome(
  genome: AppGenome,
  schema: readonly CollectionSchema[],      // Store_Schema (no Internal_Collections)
  newCollection: CollectionSchema | undefined,
): boolean;
```

Returns true when: `parseAppGenome` accepts it; every block `type` is one of the eight `KIT_TYPES` (no `custom`); every `reads` names a Store_Schema collection or the New_Collection; every `writes` names such a collection that is not a System_Source_Collection; no `reads`/`writes` names an Internal_Collection (`apps`, `unborn`); at most one New_Collection is proposed, `systemSource: false`, with a name absent from the Store_Schema and the Internal_Collections (Requirement: Bindable_Genome definition, 9.2, 9.7). Pure; used by the pipeline and by Property 2.

### Cache key and response cache (`_birth/cache-key.ts`, `_birth/response-cache.ts`)

```ts
export function cacheKey(text: string): string;  // lower-case, trim, collapse whitespace, strip trailing . ! ?
export interface CacheEntry {
  requests: string[];        // the request texts this entry answers
  answer: BornAnswer;        // a Born_Answer recorded from the model
  recordedWith: string;      // the model that answered
  recordedAt: string;        // ISO 8601 UTC
}
export type ResponseCache = readonly CacheEntry[];
export function lookupCache(cache: ResponseCache, text: string): CacheEntry | null; // match by Cache_Key
```

Both the endpoint and the Birth_Pipeline receive the `ResponseCache` as an injected input, so every test runs against Fixture_Cache_Entries and reads no file under `src/demo/cache/birth/` (Requirement 13.9). A cache answer is re-stamped with the Clock and carries Answer_Origin `cache` (Requirement 13.4).

### Birth pipeline, endpoint and guards

```ts
// _birth/birth-pipeline.ts
export interface BirthDeps {
  ai: AiProvider; clock: Clock; random: Random;
  cache: ResponseCache; fixedPrompt: string;
}
export function runBirth(
  input: { text: string; schema: readonly CollectionSchema[] },
  deps: BirthDeps,
): Promise<BirthAnswer>;                    // always resolves (Requirement 12.1, 12.3)

// pages/api/birth.ts
export const prerender = false;             // Requirement 23.1
export const POST: APIRoute = async ({ request, clientAddress }) => { /* endpoint order above */ };
export const ALL: APIRoute = () => methodNotAllowed();   // 405 for non-POST (Requirement 5.1)
```

The endpoint composes `readServerEnv`, the `UsageStore` (one module-level `InMemoryUsageStore` per instance), the `SpendGuard`, the `RateLimiter`, the real `ResponseCache` (loaded from `src/demo/cache/birth/`), the `Anthropic_Adapter` and `systemClock`/seeded `Random`. Tests import `runBirth` and a small `handleBirth(req, deps)` with every dependency injected and a `FakeAiProvider`.

### Browser clients (`src/ai/`)

```ts
// birth-client.ts
export interface BirthClient {
  requestBirth(input: {
    text: string; source: "typed" | "suggestion";
    profileId: string; collections: readonly CollectionSchema[]; installedIds: readonly string[];
  }): Promise<BirthAnswer | TypedError | { kind: "failed" }>;
}
```

The client sends `text`, the Active_Profile id and the Store_Schema from `listCollections` minus Internal_Collections (Requirement 18.1), aborts after 50 s (18.4), and validates the answer against `BirthAnswerSchema` or the Typed_Error schema, treating anything else as a failed call (18.2, 18.3). On a failed/non-200 call whose Cache_Key matches a Demo_Path_Request it answers from the Bundled_Cache, stamping with the Desktop Clock and deduping the genome `id` against `installedIds` by appending the lowest free number to the species (Requirements 13.6, 18.5, 18.6). The `NewsClient` fetches `/api/news` and validates the answer.

### Shell birth handler (`src/shell/birth/`)

`createBirthHandler(deps)` returns a `RequestHandler`. `deps` carry the `BirthClient`, the `DataStore`, the Active_Profile id, the `Clock`, callbacks to open/title/close a Birth_Window and to post notifications, and the Installed_Apps accessors. `birth-windows.ts` is a pure reducer over Birth_Window state (`forming | born | not-yet | error`) so the sequencing (stream blocks 120 ms apart, show the not-yet panel, close on error) is unit-testable without the DOM; the handler owns the timers (via the injected scheduler) and the store writes.

## Data Models

### App_Type and Birth_Template

```ts
export const APP_TYPES = ["tracker", "log", "timer", "checklist", "planner", "digest"] as const;
export type AppType = (typeof APP_TYPES)[number];
export const BIRTH_TEMPLATES: Record<AppType, AppGenome>;  // each parses; only kit pieces (Requirement 4)
```

Each template is a complete, valid `AppGenome` built through `AppGenomeSchema.parse` at module load (like the Spec 1 fallback templates), so an invalid template fails the build, not the user. Representative shapes: `tracker` = form + chart + list over one collection; `log` = form + list; `timer` = a timer block; `checklist` = form + list with a done field; `planner` = form + calendar; `digest` = text + cards over a read collection. They import nothing from `src/shell/`, `src/kit/` or `src/ai/` (Requirement 4.3).

### Birth_Answer, Born_Answer, Not_Yet_Answer

| Field | Born_Answer | Not_Yet_Answer |
|---|---|---|
| `classification` | `buildable` \| `partly buildable` | `not yet` |
| `genome` | Bindable `AppGenome`, stamped | — (absent) |
| `newCollection?` | one `CollectionSchema`, `systemSource: false` | — |
| `missing?` | present when `partly buildable` | — |
| `explanation`/`needs`/`closest` | — | three sentences |
| `origin` | `model` \| `fallback-model` \| `cache` \| `fallback-template` | `model` \| `fallback-model` \| `cache` |

### Cache_Entry, News_Snapshot, Requests_File (validate registry, Requirement 20)

```ts
// embedded in scripts/validation-registry.ts via imports from _birth/_news schema modules
export const CacheEntrySchema = z.strictObject({
  requests: z.array(z.string().min(1)).min(1),
  answer: BornAnswerSchema,                 // embeds AppGenomeSchema
  recordedWith: z.string().min(1),          // Requirement 20.1, 20.6
  recordedAt: z.iso.datetime(),
}).refine((e) => e.answer.origin === "model" || e.answer.origin === "fallback-model");

export const NewsSnapshotSchema = z.strictObject({
  fetchedAt: z.iso.datetime(),
  stories: z.array(NewsStorySchema),
});

export const RequestsFileSchema = z.array(
  z.strictObject({ text: z.string().min(1).max(500), expect: z.enum(CLASSIFICATIONS) }),
).length(30).refine(/* 30 distinct Cache_Keys */);   // Requirement 20.5
```

New registry entries, appended so no existing path changes its schema (Requirement 20.4), by building a new frozen array `[...VALIDATION_REGISTRY, ...]`:

```
{ pattern: "src/demo/cache/birth/**",        schemaName: "cache-entry",   schema: CacheEntrySchema }
{ pattern: "src/demo/cache/news-snapshot.json", schemaName: "news-snapshot", schema: NewsSnapshotSchema }
{ pattern: "src/demo/requests.json",         schemaName: "requests-file", schema: RequestsFileSchema }
```

`src/demo/genomes/**` keeps routing to `app-genome` because it is listed before these and first match wins; the new patterns do not overlap it.

### News_Story

```ts
export const NewsStorySchema = z.strictObject({
  id: z.string(),        // "hn-<id>"
  title: z.string(),
  summary: z.string(),   // "<points> points · <comments> comments"
  source: z.string(),    // host of url
  url: z.string(),
});                       // fields match NEWS_COLLECTION (title, summary, source, url) + id
```

### Typed_Error and the i18n catalog

```ts
export const ERROR_CODES = [
  "method_not_allowed", "too_large", "invalid_input",
  "rate_limited", "daily_cap_reached", "cache_only",
] as const;
export const TypedErrorSchema = z.strictObject({ code: z.enum(ERROR_CODES), message: z.string() });
```

`en.json` gains, in the existing flat dotted convention: a `birth.forming.title` and skeleton line; `birth.not-yet.title` = "I can't grow that one yet" and `birth.unborn-saved` = "I saved your idea as an unborn species."; `birth.undo`, `birth.installed.title`; `genome.still-forming` already exists; and for each Typed_Error `code` a `error.<code>.title` (a few words) and `error.<code>.reason` (one sentence), with `error.daily_cap_reached.reason` and `error.cache_only.reason` noting the Suggestion_Chips still give birth (Requirements 19.12, 24.3, 24.4). Every birth/refusal string the Desktop shows that is not App_Content comes from `en.json`; sentences from the answer are rendered as plain text (Requirements 24.1, 24.2). Spanish stays absent (Spec 8).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

This spec has exactly four property-shaped acceptance criteria; the requirements fix the set at 7.6, 12.3, 13.7 and 14.6. Everything else is a fixed-shape endpoint behavior, a wiring step, an interface-shape rule or a config/schema check, covered by example and integration tests with a `FakeAiProvider` and Fixture_Cache_Entries. After the prework the four are already disjoint — guard-before-spend, pipeline totality, demo-path-from-cache and secret non-leak — so no consolidation is needed.

### Property 1: Over-size and over-cap requests never reach the model

*For any* Birth_Request that exceeds the Size_Cap (oversized body, trimmed `text` outside 1–500, more than 32 collections, or a collection with more than 16 fields or a field name over 40 characters) *and for any* Usage_Store state in which the request's Profile is over its daily cap (a "Start your own" Profile past 10, or the demo profile past the Demo_Daily_Ceiling of 150), handling the request drives the AiProvider zero times and answers with the matching Typed_Error.

**Validates: Requirements 7.6**

### Property 2: The birth pipeline always returns a valid answer

*For any* request text, *any* Store_Schema, *any* sequence of model output strings (including strings that are not valid JSON, schema-violating JSON, or empty) scripted for the generation and repair calls, and *any* Provider_Failures, `runBirth` returns either a Born_Answer whose genome is a Bindable_Genome for that Store_Schema or a Not_Yet_Answer that passes the Not_Yet_Answer schema and holds no genome, using at most two AiProvider calls.

**Validates: Requirements 12.3**

### Property 3: Demo-path requests always answer from the cache

*For any* of the six Demo_Path_Requests, in any letter case, with any surrounding white space and with or without a trailing `.`, `!` or `?`, *for any* Profile, *and under any* Provider_Failure, Usage_Store state or Cache_Only_Mode, the Birth_Endpoint answers with the matching Fixture Cache_Entry's Birth_Answer (Answer_Origin `cache`) without driving the AiProvider and without moving any counter.

**Validates: Requirements 13.7**

### Property 4: The API key never leaks

*For any* API_Key value, *any* endpoint input and *any* Provider_Failure (including failures whose message embeds the key), the response body and every log line written by the Birth_Endpoint, the News_Endpoint and the Health_Endpoint contain neither the API_Key value nor the name `ANTHROPIC_API_KEY`.

**Validates: Requirements 14.6**

## Error Handling

ClayOS treats bad input, failed I/O and model failures as normal, never as a crash, and never shows raw model text or a stack trace.

- **Guard before anything costly.** The endpoint rejects a non-POST with `method_not_allowed` (405), a body over 16 384 bytes with `too_large` (413) before parsing, and a body that fails the strict Zod schema or the Size_Cap with `invalid_input` (400). Each Typed_Error carries a `code` and a friendly `message`, with no stack trace, no env value and no echo of the body (Requirement 5.8).
- **Spend and rate limits.** Over the per-IP hour limit → `rate_limited` (429) with `Retry-After`; a "Start your own" Profile over its daily births with no cache hit → `daily_cap_reached` (429); Cache_Only_Mode or the demo ceiling with no cache hit → `cache_only` (503). All computed before any model call (Property 1).
- **Provider failures.** The adapter maps every SDK error to a `ProviderFailure`; a `transient` one tries the Fallback_Model, an `auth`/`spend_limit` one skips it and puts the instance in Cache_Only_Mode until end of UTC day. When the pipeline sees a failure it answers from the cache if the Cache_Key matches, else from a Fallback_Template Born_Answer (Requirements 2.6, 9.4). A refusal or `max_tokens` stop is treated as `empty_output`.
- **Invalid or non-Bindable model output.** One repair call with the validation errors and the previous output; if that still fails, cache-or-template as above (Requirement 9.3). The genome the UI sees is always Bindable, so the GenomeRenderer never receives a `custom` block or a dangling binding.
- **Desktop birth failures.** A Typed_Error or failed call the Bundled_Cache can't answer closes the Birth_Window and posts a one-sentence reason from `en.json` for that code, noting for `daily_cap_reached`/`cache_only` that the chips still work (Requirements 19.11, 19.12). A `defineCollection` rejection for a New_Collection closes the window, installs nothing, and posts `genome.still-forming` (Requirement 19.5).
- **News failures.** The endpoint serves the last stored copy or the News_Snapshot on fetch failure or 8 s timeout; the feeder feeds the snapshot when the endpoint is unreachable and `news` is empty. Each HN item is Zod-validated and a bad one skipped (Requirements 15.5, 15.8, 16.4, 16.5).
- **Secret safety.** `readServerEnv` is the only reader of `ANTHROPIC_API_KEY`, confined to `src/pages/api/`. Every outgoing message and log line passes through `redact()`, which replaces the key value with a fixed marker (Requirement 14.4). Log lines carry only endpoint, outcome code, Answer_Origin, model name and durations — never request text, IP or profile id (Requirement 14.3). The Validate_Script fails if any file under `src/` outside `src/pages/api/` names `ANTHROPIC_API_KEY` (Requirement 14.5), and `npm run build` with a key set produces a client bundle free of the value and the name (Requirement 14.7, Property 4).

## Testing Strategy

Tests live next to the code as `*.test.ts`/`*.test.tsx` (unit, example, integration) and `*.prop.test.ts` (property), per `structure.md`. No test calls the Anthropic API or reads a file under `src/demo/cache/birth/`: every test uses a `FakeAiProvider` and Fixture_Cache_Entries, and the `birth-check`/`record-cache` scripts are kept out of `npm test` (Requirements 21.6, 22.9).

### Property-based tests (fast-check, ≥ 100 runs each)

The four Correctness Properties, each one fast-check property, tagged `// Feature: clayos-birth, Property {n}: {property text}`.

- **Property 1** — `src/pages/api/_birth/guard.prop.test.ts`. Arbitraries: `arbOverSizeRequest` (bodies and fields that break each Size_Cap bound) and `arbOverCapUsage` (a `UsageStore` seeded past the per-profile cap or the demo ceiling, for a random profile). Drive `handleBirth` with a `FakeAiProvider` whose `complete` throws if called; assert zero calls and the matching Typed_Error code/status.
- **Property 2** — `src/pages/api/_birth/birth-pipeline.prop.test.ts`. Arbitraries: `arbRequestText`, `arbStoreSchema` (Store_Schema collections, system flags), `arbModelScript` (a pair of scripted `ProviderResult`s drawn from valid Born/Not_Yet JSON, malformed JSON, schema-violating JSON, empty text, and each `ProviderFailure`). Run `runBirth` with a `fixedClock`, `createRandom(seed)` and an empty Fixture cache (to force the template branch) plus a variant with a matching entry; assert the result parses as `BornAnswerSchema` with `isBindableGenome(...) === true` against the schema, or `NotYetAnswerSchema` with no genome, and that the provider was called at most twice.
- **Property 3** — `src/pages/api/_birth/demo-path.prop.test.ts`. Arbitraries: a Demo_Path_Request chosen from the six, `arbCosmetic` (case, surrounding whitespace, trailing `.`/`!`/`?`), a random profile, `arbUsageState` (including exhausted caps and Cache_Only_Mode), and a `FakeAiProvider` that always fails. Assert the answer equals the fixture Cache_Entry's answer with `origin: "cache"`, the provider was never called, and no counter moved.
- **Property 4** — `src/pages/api/_ai/secret.prop.test.ts`. Arbitraries: `arbKey` (random non-empty secret), `arbEndpointInput`, and a `FakeAiProvider` failing with a message containing the key. Drive each of the three endpoints with an injected log sink; assert the serialized body and every captured log line contain neither the key nor `ANTHROPIC_API_KEY`.

### Example and integration tests

- **AiProvider / adapter** (mock the SDK client): env read at call time; Fixed_Prompt sent with `cache_control`; 20 s timeout → `timeout` failure; primary `transient` → one fallback call; `auth`/`spend_limit` → no fallback; reports which model answered; refusal/`max_tokens` → `empty_output` (Requirements 1, 2).
- **Birth prompt / templates**: `buildFixedPrompt()` is byte-identical across two calls (Requirement 3.3) and contains the eight pieces, every template and the three Demo_Genomes; Request_Context holds only text + schema (3.4, 3.5); each Birth_Template parses and uses only kit pieces (4.1, 4.2).
- **Endpoint input and caps** (examples/edge cases): 405 non-POST, 413-before-parse, strict Zod rejects unknown fields, `profileId` forms, `text` 1–500, collection bounds (5); per-IP limit with `Retry-After` and cache answers not counted (6); each Spend_Guard branch and the ceiling leaving other state unchanged (7).
- **Classification paths**: scripted Born/partly/not-yet outputs produce the matching answer; a partly-buildable with no `missing` and a not-yet missing a sentence trigger the repair; `custom` block → repair → template (8, 9, 10, 11).
- **Cache**: fixture entries answer the six demo requests with `origin: "cache"`; Bundled_Cache answers a failed client call (13).
- **News**: fixed HN items through a mocked fetch map to News_Stories; 15-minute reuse; snapshot on failure/timeout; `Cache-Control` set; feeder feeds through `SystemSourceFeed` and the snapshot when empty (15, 16).
- **Health**: reachability via `models.retrieve` reused 60 s; cache-only reports not-checked; counts from the shared `UsageStore`; no key/IP/profile (17).
- **Birth client / Desktop** (jsdom + Fake client): client sends the right body, aborts at 50 s, validates answers, dedupes ids (18); Desktop opens the Forming_State window in 100 ms, streams blocks, defines a New_Collection first, saves `apps`/`unborn`, posts notifications with Undo, shows the not-yet panel and Closest_Request, loads saved apps on start, keeps the Request_Bar usable (19).
- **Validate registry / build** (integration/smoke): the three new entries route their files and leave `src/demo/genomes/**` on `app-genome`; a cache file missing `recordedWith`/`recordedAt` or with a bad origin fails the Validate_Script and is named (20); `requests.json` holds 30 distinct Cache_Keys (20.5); `.env.example` lists the four variables with no values (23.4); `npm run build` yields the three server functions with the pages static (23.3). The `birth-check` and `record-cache` scripts are smoke-checked for the empty-key early exit without the key (21.2, 22.2).

### Why only four properties

The pipeline totality, the guard-before-spend invariant, the demo-path-from-cache guarantee and the secret non-leak invariant are the behaviors that vary across a large input space (request texts, schemas, arbitrary model strings, every failure, every usage state), where 100+ generated cases find the broken branch an example misses. Everything else is fixed-shape endpoint logic, wiring, interface shape or configuration, best pinned by a few representative examples with a `FakeAiProvider`; adding properties there would duplicate those examples without probing a larger space, so none are added, as the requirements direct.

# Implementation Plan: ClayOS birth

## Overview

This plan makes apps be born from requests, in the order that keeps the suite green and gets the demo path working early. It starts with the SDK, the environment variables and the pure Zod schemas, with their validate registry entries, so every demo file is checked from the start. Then come the pure birth helpers (templates, prompt, stamping, Bindable_Genome check), the AiProvider seam with the Anthropic_Adapter, and the Birth_Pipeline ladder. The guards and the three endpoints follow, then the browser clients, then the Desktop wiring that opens Birth_Windows and streams newborns into the Dock. The scripts, the build checks and the demo-keeper update close the code work. The last task records the six real Cache_Entries and a real News_Snapshot, once, with the key and the network.

All code is TypeScript with `strict: true`. New code lives in `src/pages/api/`, `src/ai/`, `src/shell/`, `src/demo/`, `src/i18n/` and `scripts/`; `src/core/` gains nothing. The four property tests use fast-check with at least 100 runs each, live in `*.prop.test.ts` files next to the code, and carry the tag `// Feature: clayos-birth, Property {n}: {property text}`. Component tests run in jsdom, opted in per file with `// @vitest-environment jsdom`. Every test uses the `FakeAiProvider` and Fixture_Cache_Entries kept with the tests; no test calls the Anthropic API, reads `.env`, or reads a file under `src/demo/cache/`.

A few small additions to the design's interfaces are made here because the requirements or the existing code need them:

- **Handlers separate from routes.** Each endpoint has a pure-over-deps handler in an `_`-prefixed folder (`handleBirth`, `handleNews`, `handleHealth`) that takes the env, the clock, the Usage_Store, the AiProvider, the caches and a log sink. The route files (`birth.ts`, `news.ts`, `health.ts`) only wire the real dependencies. Property 4 and the scripts drive the handlers directly.
- **Cache files load in one place.** The real Response_Cache and News_Snapshot are loaded with `import.meta.glob` (eager) in `src/pages/api/_birth/cache-files.ts`, `src/pages/api/_news/snapshot-file.ts` and `src/ai/bundled-cache.ts`. Only the route files and the Desktop import them. The glob returns nothing while `src/demo/cache/` is empty, so the build works before the final task records the files, and the `tsx` scripts never import a glob module.
- **Test files under `src/pages/`** live inside `_`-prefixed folders (`_ai/`, `_birth/`, `_guard/`, `_news/`, `_health/`) or carry a `_` prefix, so Astro never routes them.
- **i18n keys** follow `KEY_PATTERN` in `src/i18n/en.test.ts`, which allows no underscore. Error strings use hyphenated keys (`error.daily-cap-reached.title`) while the Typed_Error `code` values keep the design's underscores (`daily_cap_reached`).
- **Window rename.** `src/shell/desktop/window-manager.ts` gains a total `rename` action (`{ type: "rename"; from: string; to: string }`, ignored when `from` is unknown or `to` is taken), so a Birth_Window opened under a `birth-<n>` id becomes the newborn's App_Window under its app id and the Dock can focus it.
- **Demo_Store_Schema in one module.** The `expenses` descriptor moves from `Desktop.tsx` to `src/demo/store-schema.ts`, which exports `DEMO_STORE_SCHEMA` (`NEWS_COLLECTION` plus `expenses`). The Desktop defines from it and `record-cache` births against it.
- **Scripts load `.env` through `tsx`.** `birth-check`, `record-cache` and `capture-news` run as `tsx --env-file-if-exists=.env scripts/<name>.ts`. Each script's `main(env, deps)` takes the environment as a parameter, so tests pass an empty env and never see `.env`.
- **The API key name is scanned.** Requirement 14.5 adds a seventh validate check, `findApiKeyNameOutsideApi`, so test files under `src/` outside `src/pages/api/` must not write the literal variable name either.

## Tasks

- [x] 1. Add the Anthropic SDK, the environment variables and the function duration
  - Add `@anthropic-ai/sdk` (latest stable) to `dependencies`. Check the installed version's structured-output (`output_config.format`), `transformJSONSchema` and error-class exports against the current docs before using them
  - `.env.example`: keep the three existing variables with no secret value and add `CLAYOS_CACHE_ONLY=` with a one-line comment
  - `astro.config.mjs`: keep `output: "static"`, set `vercel({ maxDuration: 60 })`, and update the comment that says API routes arrive later
  - `scripts/scaffold.test.ts`: add one example test that `.env.example` lists `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_FALLBACK_MODEL` and `CLAYOS_CACHE_ONLY`, and that `ANTHROPIC_API_KEY=` has no value
  - _Requirements: 1.3, 23.4_

- [x] 2. Define the schemas and register the new demo files
  - [x] 2.1 Write the pure schema modules
    - `src/pages/api/_birth/cache-key.ts`: `cacheKey(text)` (lower-case, trim, collapse white space runs to one space, strip trailing `.`, `!` and `?`)
    - `src/pages/api/_birth/birth-answer.ts`: `CLASSIFICATIONS`, `ANSWER_ORIGINS`, `ERROR_CODES` (`method_not_allowed`, `too_large`, `invalid_input`, `rate_limited`, `daily_cap_reached`, `cache_only`), `TypedErrorSchema`, and strict `BornAnswerSchema` (embeds `AppGenomeSchema`), `NotYetAnswerSchema` (no genome) and `BirthAnswerSchema`. Refinements: every sentence is one line of at most 200 characters, the Closest_Request at most 120, `missing` present exactly for `partly buildable`, and a Not_Yet_Answer origin is never `fallback-template`
    - `src/pages/api/_birth/birth-request.ts`: strict `BirthRequestSchema` with the Size_Cap (trimmed `text` 1 to 500, at most 32 collections, at most 16 field names of at most 40 characters each, unknown fields rejected at every level) and the `profileId` rule (`DEMO_PROFILE_ID` or the `createProfile` id form); `MAX_BODY_BYTES = 16384`
    - `src/pages/api/_birth/model-output-schema.ts`: `APP_TYPES`, `ModelOutputSchema` as in the design (the block type enum is `KIT_TYPES`, so the model can't propose `custom`), and `MODEL_OUTPUT_JSON_SCHEMA = z.toJSONSchema(ModelOutputSchema)`, a module constant
    - `src/pages/api/_birth/response-cache.ts`: `CacheEntrySchema` (`requests`, a `BornAnswerSchema` answer with origin `model` or `fallback-model`, non-empty `recordedWith`, `recordedAt` as an ISO 8601 UTC instant), the `ResponseCache` type and `lookupCache(cache, text)` by Cache_Key
    - `src/pages/api/_birth/requests-file.ts`: `RequestsFileSchema`, exactly 30 `{ text, expect }` items with distinct Cache_Keys
    - `src/pages/api/_news/news-schema.ts`: `NewsStorySchema` (`id`, `title`, `summary`, `source`, `url`), `NewsSnapshotSchema` (`fetchedAt`, `stories`) and `NewsAnswerSchema` (`stories`, `fetchedAt`, `source` of `live`, `stored` or `snapshot`)
    - These modules import only `zod`, `src/core/genome` and `src/core/store` (for `DEMO_PROFILE_ID` and the id form), so the validate registry and the browser clients can import them without the SDK
    - _Requirements: 5.3, 5.5, 5.6, 5.7, 8.4, 8.5, 13.4, 15.6, 20.1, 20.2, 20.3, 20.5_

  - [x] 2.2 Add the registry entries and the API key name scan
    - `scripts/validation-registry.ts`: append `src/demo/cache/birth/**` → `cache-entry`, `src/demo/cache/news-snapshot.json` → `news-snapshot` and `src/demo/requests.json` → `requests-file` after the existing entries, widening `BuiltInSchemaName`, so `src/demo/genomes/**` keeps routing to `app-genome`. A missing file is not a failure: the schema check only sees files that exist
    - `scripts/scans.ts`: `findApiKeyNameOutsideApi(files)`, pure, in the style of the other scans: it flags each line of a file under `src/` but not under `src/pages/api/` that contains `ANTHROPIC_API_KEY`, with the file, line and a reason
    - `scripts/validate.ts`: add `apiKeyName` to `ValidationReport`, `runValidation`, `ok`, `countProblems` and a `API key name outside src/pages/api` section in `formatReport`; update the doc comment from six checks to seven
    - _Requirements: 14.5, 20.1, 20.2, 20.3, 20.4, 20.6_

  - [x] 2.3 Write example tests for the schemas, the registry entries and the scan
    - `src/pages/api/_birth/schemas.test.ts`: `cacheKey` examples ("  A 7-Minute Workout!! " → "a 7-minute workout"); a Born_Answer, a partly buildable one without `missing`, and a Not_Yet_Answer with a genome or a two-line sentence; a Birth_Request with an unknown nested field, a 501-character text, 33 collections and a 41-character field name; a Requests_File with 29 items and one with a duplicate Cache_Key
    - `scripts/validation-registry.test.ts`: the three new paths route to their schemas and `src/demo/genomes/x.json` still routes to `app-genome`
    - `scripts/validate.test.ts`: add `apiKeyName` to the `CheckName` list. Temp-dir fixtures: a `src/demo/cache/birth/x.json` without `recordedWith`, and one with origin `fallback-template`, each fail schema validation and name the file; a repo with no `src/demo/cache/` passes; a `src/ai/leak.ts` naming the variable fails the new check and a `src/pages/api/_ai/env.ts` naming it passes
    - `scripts/scans.test.ts`: a `describe("findApiKeyNameOutsideApi (Requirement 14.5)")` block with the flagged and allowed paths above. Build the variable name from parts in the test source (for example `["ANTHROPIC", "API", "KEY"].join("_")`) only where a fixture under `src/` needs it; fixtures in `scripts/` may write it directly
    - _Requirements: 5.3, 5.6, 5.7, 8.5, 14.5, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6_

- [x] 3. Implement the pure birth helpers
  - [x] 3.1 Implement the Birth_Templates, species, Stamping and the Bindable_Genome check
    - `src/pages/api/_birth/birth-templates.ts`: `BIRTH_TEMPLATES: Record<AppType, AppGenome>`, one per App_Type, built with `AppGenomeSchema.parse` at module load and using only the eight kit pieces (tracker = form + chart + list; log = form + list; timer = timer; checklist = form + list with a done field; planner = form + calendar; digest = text + cards over `news`). Imports nothing from `src/shell/`, `src/kit/` or `src/ai/`
    - `src/pages/api/_birth/species.ts`: `toSpecies(text)` (lower-case words joined by hyphens, at most 40 characters, never empty) and `closestKitPiece(text)`, a pure keyword table so the same text always gives the same piece
    - `src/pages/api/_birth/stamping.ts`: `stamp(genome, { request, now })` sets `id` `<species>-v1`, `gen` 1, `parents` `[]`, `born`, `request`, `hypothesis` `null` and `format` 1
    - `src/pages/api/_birth/bindable.ts`: `isBindableGenome(genome, schema, newCollection)` exactly as the glossary defines it, with `INTERNAL_COLLECTIONS = ["apps", "unborn"]`
    - _Requirements: 4.1, 4.2, 4.3, 9.1, 9.2, 9.5, 9.7, 9.8_

  - [x] 3.2 Implement the birth prompt
    - `src/pages/api/_birth/prompt.ts`: `buildFixedPrompt()` returns one constant string with the birth instructions, the Classification rules from `product.md`, the eight kit pieces and the props each reads, every Birth_Template, and the three `DEMO_GENOMES` as complete JSON examples, and tells the model to pick the closest template, adapt it and name it in `template`. `FIXED_PROMPT` is computed once at module load
    - `buildRequestContext({ text, schema })` holds only the request text and the Store_Schema with the Internal_Collections removed: no record, no Profile id, no IP address
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

  - [x] 3.3 Write example tests for the templates, the prompt and the helpers
    - `src/pages/api/_birth/helpers.test.ts`: each Birth_Template parses and uses only `KIT_TYPES`; `buildFixedPrompt()` is byte-identical across two calls and contains the eight piece names, every template id and the three demo genome ids; `buildRequestContext` drops `apps` and `unborn` and holds no profile id; `stamp` sets the seven fields; `isBindableGenome` rejects a `custom` block, a `writes` to `news`, a binding to `apps`, an unknown collection, and a New_Collection that already exists; `toSpecies` caps at 40 characters; `closestKitPiece` gives "a 5-minute stretching timer" the timer
    - _Requirements: 3.3, 3.4, 3.5, 4.1, 4.2, 9.1, 9.2, 9.5, 9.8_

- [x] 4. Build the AiProvider seam and the Anthropic adapter
  - [x] 4.1 Implement the interface, the server env, redaction, the log sink and the fake
    - `src/pages/api/_ai/ai-provider.ts`: `AiProvider`, `ModelAnswer`, `ProviderFailureReason`, `ProviderFailure` and `ProviderResult` as typed in the design
    - `src/pages/api/_ai/server-env.ts`: `readServerEnv(source = process.env)` returns the API_Key, the Primary_Model (default `claude-sonnet-5-5`), the Fallback_Model (default `claude-haiku-5-5`) and `cacheOnly` (`CLAYOS_CACHE_ONLY === "true"`). It is the only reader of the key and is called per request
    - `src/pages/api/_ai/redact.ts`: `redact(text, key)` replaces every occurrence of a non-empty key with `[redacted]` and the variable name with `[redacted-name]`
    - `src/pages/api/_ai/log.ts`: `LogSink`, `logLine(sink, fields, key)` that writes only endpoint, outcome code, Answer_Origin, model name and durations, through `redact`; the default sink is `console.info`
    - `src/pages/api/_ai/testing/fake-ai-provider.ts`: `FakeAiProvider` returns scripted `ProviderResult`s in order, records every call, and can be built to throw when called
    - _Requirements: 1.1, 1.4, 1.8, 14.1, 14.3, 14.4_

  - [x] 4.2 Implement `src/pages/api/_ai/anthropic-adapter.ts`
    - `createAnthropicAdapter({ env, client? })` builds the SDK client from the env at call time. It sends the Fixed_Prompt as a system block with `cache_control: { type: "ephemeral" }` and the Request_Context as the user turn, and passes `output_config.format` with the JSON Schema run through `transformJSONSchema()`. A refusal or `max_tokens` stop, or no text, is `empty_output`
    - It sets a 20-second per-call timeout and races a timer, so an abort always yields a `timeout` failure
    - It maps SDK errors to reasons: authentication → `auth`; spend-limit error codes, including a spend-limit 400 → `spend_limit`; overloaded, rate limit, not found, connection, timeout and 5xx errors → transient reasons. On a transient Primary_Model failure it calls the Fallback_Model once with the same prompt and schema and reports which model answered; on `auth` or `spend_limit` it returns at once. Failure messages pass through `redact`
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.7, 2.1, 2.2, 2.3, 2.4, 14.4_

  - [x] 4.3 Write example tests for the adapter
    - `src/pages/api/_ai/anthropic-adapter.test.ts`, with a mocked SDK client and fake timers: env read at call time; the system block carries `cache_control` and the user turn follows it; `output_config.format` carries the transformed schema; a call past 20 seconds gives `timeout`; an overloaded primary leads to one fallback call that reports the Fallback_Model; a failing fallback is reported; `auth` and `spend_limit` skip the fallback; a refusal gives `empty_output`
    - _Requirements: 1.4, 1.5, 1.6, 1.7, 2.1, 2.2, 2.3, 2.4_

- [x] 5. Implement the Birth_Pipeline
  - [x] 5.1 Implement `src/pages/api/_birth/birth-pipeline.ts`
    - `runBirth({ text, schema }, deps)` with `deps` `{ ai, clock, random, cache, fixedPrompt, timeoutMs = 45000 }`: one generation call with `MODEL_OUTPUT_JSON_SCHEMA`; parse JSON, `ModelOutputSchema`, build and stamp, `isBindableGenome`; on any failure one repair call with the validation errors and the previous output; then the Response_Cache by Cache_Key (re-stamped, origin `cache`); then the Fallback_Template of `closestKitPiece(text)`, stamped with `toSpecies(text)` and origin `fallback-template`
    - A `partly buildable` output without `missing`, or a `not yet` output missing one of its three sentences, counts as invalid. Every answer passes `BirthAnswerSchema` before it is returned. At most two AiProvider calls; past `timeoutMs` the pipeline answers from cache or template. Time comes only from `clock`, randomness only from `random`
    - Return the Provider_Failure reasons it saw alongside the answer, so the endpoint can enter Cache_Only_Mode on `auth` or `spend_limit`
    - _Requirements: 2.6, 3.6, 8.1, 8.2, 8.3, 8.4, 8.5, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 10.1, 10.2, 11.1, 11.2, 12.1, 12.2, 12.4_

  - [x] 5.2 Write property test for pipeline totality
    - **Property 2: The birth pipeline always returns a valid answer**
    - `src/pages/api/_birth/birth-pipeline.prop.test.ts`: `arbRequestText`, `arbStoreSchema` and `arbModelScript` (two scripted `ProviderResult`s from valid Born and Not_Yet JSON, malformed JSON, schema-violating JSON, empty text and each `ProviderFailure`), with `fixedClock`, `createRandom(seed)`, an empty fixture cache and a variant with a matching fixture entry. The result passes `BornAnswerSchema` with `isBindableGenome` true for that schema, or `NotYetAnswerSchema` with no genome, and the fake saw at most two calls
    - **Validates: Requirements 12.3**

  - [x] 5.3 Write example tests for the classification paths
    - `src/pages/api/_birth/birth-pipeline.test.ts` with the `FakeAiProvider`: buildable, partly buildable (with `missing`) and not yet outputs give the matching answers with origin `model`, or `fallback-model` when the fake reports that model; a partly buildable without `missing` and a not yet without `closest` trigger one repair; a `custom` block and an invalid repair end in the template with origin `fallback-template`; a failure with a matching fixture entry answers with origin `cache`; a proposed New_Collection is included; a provider that never resolves is cut at 45 seconds with fake timers
    - _Requirements: 2.6, 8.1, 8.2, 8.3, 9.3, 9.4, 9.6, 9.7, 10.1, 10.2, 11.1, 11.2, 12.2_

- [x] 6. Checkpoint - pure birth logic
  - `npm test` and `npm run validate` both exit 0.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Add the guards and the birth endpoint
  - [x] 7.1 Implement the Usage_Store, the Rate_Limiter and the Spend_Guard
    - `src/pages/api/_guard/usage-store.ts`: the `UsageStore` interface from the design plus `recordModelBound(profileId, ip, now)` and `lastAnsweredByFallback`; `InMemoryUsageStore` keyed by UTC day and a rolling hour, with no wall-clock read
    - `src/pages/api/_guard/rate-limiter.ts`: `checkRateLimit(ip, now, usage)` allows 20 Model_Bound_Requests per IP per rolling hour and returns `Retry-After` seconds when blocked
    - `src/pages/api/_guard/spend-guard.ts`: `BIRTH_DAILY_CAP = 10`, `MUTATION_DAILY_CAP = 20`, `DEMO_DAILY_CEILING = 150`; `isCacheOnly(env, usage, now)` (empty key, `CLAYOS_CACHE_ONLY`, or until the end of the UTC day after `auth`/`spend_limit`); `checkBirth(...)` returns `allow` or a Typed_Error decision (`cache_only` 503, `daily_cap_reached` 429, `rate_limited` 429). Reaching the demo ceiling changes nothing else
    - _Requirements: 2.5, 6.1, 6.2, 6.4, 7.2, 7.3, 7.4, 7.5, 7.7, 7.8, 7.9, 7.10_

  - [x] 7.2 Implement `handleBirth` and the `/api/birth` route, updating the build test in the same step
    - `src/pages/api/_birth/handle-birth.ts`: `handleBirth(request, deps)` in the design's fixed order: method (405), body over 16 384 bytes (413, read as bytes before parsing), strict parse (400), Response_Cache lookup for any profile (stamped, origin `cache`, no counter moved), Spend_Guard and Rate_Limiter, then `recordModelBound` and `runBirth`. An `auth`/`spend_limit` failure enters Cache_Only_Mode. Every Typed_Error has a `code` and a friendly `message`, never a stack trace, env value or body echo; bodies and log lines pass through `redact`
    - `src/pages/api/_birth/cache-files.ts`: the real Response_Cache from `import.meta.glob("/src/demo/cache/birth/*.json", { eager: true })`, each parsed with `CacheEntrySchema`
    - `src/pages/api/birth.ts`: `prerender = false`, `POST` wiring `readServerEnv`, the instance `InMemoryUsageStore` exported from `src/pages/api/_guard/instance.ts`, the Anthropic_Adapter, `cache-files.ts`, `systemClock`, a seeded `Random` and `clientAddress`, and `ALL` answering 405
    - `src/pages/os/_index.build.test.ts`: on-demand routes need the adapter, so the child build keeps `vercel()` and reads the pages from where the adapter build writes them; every existing assertion stays. This ships with the route so `npm test` stays green
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 6.2, 6.3, 7.1, 7.4, 7.5, 7.9, 7.11, 13.4, 13.5, 13.8, 13.9, 14.3, 14.4, 23.1_

  - [x] 7.3 Write property test for guard-before-spend
    - **Property 1: Over-size and over-cap requests never reach the model**
    - `src/pages/api/_birth/guard.prop.test.ts`: `arbOverSizeRequest` (each Size_Cap bound broken) and `arbOverCapUsage` (an `InMemoryUsageStore` seeded past a "Start your own" cap or the demo ceiling, for a request with no matching fixture entry). `handleBirth` with a `FakeAiProvider` that throws when called answers with the matching Typed_Error code and status, and the fake saw zero calls
    - **Validates: Requirements 7.6**

  - [x] 7.4 Write property test for the demo path from cache
    - **Property 3: Demo-path requests always answer from the cache**
    - `src/pages/api/_birth/demo-path.prop.test.ts`: six Fixture_Cache_Entries in `src/pages/api/_birth/testing/fixture-cache.ts`, one per Demo_Path_Request, with the three suggestion texts read from `en.json`; `arbCosmetic` (case, surrounding white space, trailing `.`, `!` or `?`), any profile id, `arbUsageState` (exhausted caps, demo ceiling, Cache_Only_Mode) and a fake that always fails. The answer equals the fixture answer with origin `cache`, the fake saw zero calls, and no Usage_Store count moved
    - **Validates: Requirements 13.7**

  - [x] 7.5 Write example tests for the birth endpoint and the guards
    - `src/pages/api/_birth/handle-birth.test.ts` and `src/pages/api/_guard/guards.test.ts`: 405 for GET; 413 before parsing; 400 for an unknown field and a bad `profileId`; the 21st model-bound request from one IP gets 429 with `Retry-After` while a cache hit from that IP still answers; the 11th birth of a "Start your own" profile gets `daily_cap_reached`; Cache_Only_Mode and the 151st demo request get `cache_only` 503, and the ceiling leaves another profile's cap and Cache_Only_Mode unchanged; an `auth` failure enters Cache_Only_Mode until the end of the UTC day; the mutation cap constant is 20
    - _Requirements: 2.5, 5.1, 5.2, 5.4, 5.5, 5.8, 6.1, 6.2, 6.3, 7.2, 7.3, 7.4, 7.5, 7.8, 7.9, 7.10, 7.11_

- [x] 8. Add the news endpoint
  - [x] 8.1 Implement the Hacker News fetch, the store and `/api/news`
    - `src/pages/api/_news/hacker-news.ts`: `fetchTopStories(fetch, signal)` reads `topstories.json`, then items until it has the first 7 that pass a Zod item schema, have `type` `story` and a title, and are neither deleted nor dead; it maps each to a News_Story (`hn-<id>`, title, "<points> points · <comments> comments", the URL's host, the URL or `https://news.ycombinator.com/item?id=<id>`). No `import.meta.glob`, so `capture-news` can reuse it
    - `src/pages/api/_news/news-cache.ts` and `handle-news.ts`: `handleNews(request, deps)` answers a stored copy younger than 15 minutes, else fetches live within 8 seconds, else the stored copy, else the News_Snapshot; the body passes `NewsAnswerSchema`; `Cache-Control: public, max-age=900, s-maxage=900`; non-GET gets 405
    - `src/pages/api/_news/snapshot-file.ts` (glob over `news-snapshot.json`, empty until recorded) and `src/pages/api/news.ts` (`prerender = false`, `GET`, `ALL`)
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 23.1_

  - [x] 8.2 Write example tests for the news endpoint
    - `src/pages/api/_news/handle-news.test.ts` with a mocked `fetch` and fixed items: 405 for POST; the first 7 valid stories skipping a dead, a deleted, a `job` and a malformed item; the mapping, including the discussion URL; reuse within 15 minutes with no fetch; the stored copy and then the fixture snapshot on failure and on an 8-second timeout; the `Cache-Control` header and the `source` field
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8_

- [x] 9. Add the health endpoint and the secret property
  - [x] 9.1 Implement `handleHealth` and `/api/health`
    - `src/pages/api/_health/handle-health.ts`: reports both model names and reachability through an injected `models.retrieve` lookup reused for 60 seconds, the last call's fallback use, Cache_Only_Mode, whether a key is configured, AI_Requests_Today, the demo count with the ceiling of 150 and whether it is reached, both counts labeled as this instance's. Under Cache_Only_Mode both models are `not-checked` and no lookup runs. No key, IP or profile id in the body; non-GET gets 405
    - `src/pages/api/health.ts`: `prerender = false`, wiring the same Usage_Store as `/api/birth`, imported from `src/pages/api/_guard/instance.ts`
    - _Requirements: 1.2, 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 23.1_

  - [x] 9.2 Write example tests for the health endpoint
    - `src/pages/api/_health/handle-health.test.ts`: 405 for POST; every reported field from a seeded Usage_Store; one lookup per model within 60 seconds and a new one after; Cache_Only_Mode reports `not-checked` with zero lookups; an empty key reports not configured
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.6, 17.7_

  - [x] 9.3 Write property test for the API key never leaking
    - **Property 4: The API key never leaks**
    - `src/pages/api/_ai/secret.prop.test.ts`: `arbKey`, `arbEndpointInput` and a `FakeAiProvider` and model lookup failing with messages that embed the key and the variable name. Drive `handleBirth`, `handleNews` and `handleHealth` with an injected env and a capturing log sink; the serialized bodies and every captured line contain neither the key nor `ANTHROPIC_API_KEY`
    - **Validates: Requirements 14.6**

- [x] 10. Checkpoint - endpoints
  - `npm test`, `npm run validate` and `npm run build` all succeed.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Build the browser clients
  - [x] 11.1 Implement the Bundled_Cache and the birth and news clients
    - `src/ai/bundled-cache.ts`: the Response_Cache and the News_Snapshot from `import.meta.glob` (eager), parsed with the 2.1 schemas, empty while the files are absent
    - `src/ai/birth-client.ts`: `createBirthClient({ fetch, clock, bundled })` posts `text`, `profileId` and the Store_Schema minus the Internal_Collections to `/api/birth`, aborts after 50 seconds, and validates the answer with `BirthAnswerSchema` or `TypedErrorSchema`, else `{ kind: "failed" }`. On a failed call or a non-200 status, a request whose Cache_Key matches a Demo_Path_Request answers from the Bundled_Cache, stamped with the Desktop Clock. A genome `id` that equals an Installed_App id gets the lowest free `-2`, `-3`… on the species and `-v1`
    - `src/ai/news-client.ts`: `fetchNews()` calls `/api/news` and validates with `NewsAnswerSchema`
    - `src/ai/` imports the pure schema modules of `src/pages/api/_birth/` and `_news/` and never `_ai/` or the SDK
    - _Requirements: 13.6, 13.9, 14.2, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6_

  - [x] 11.2 Write example tests for the clients
    - `src/ai/birth-client.test.ts` and `src/ai/news-client.test.ts` with a mocked `fetch` and fixture bundled entries: the request body; a 50-second abort with fake timers; an answer that passes neither schema is a failed call; a 503 for "Track what I spend." answers from the bundled entry stamped with the fixed Clock; a non-demo request on a failed call stays failed; `spending-v1` already installed gives `spending-2-v1`, and with `spending-2` installed too gives `spending-3-v1`
    - _Requirements: 13.6, 18.1, 18.2, 18.3, 18.4, 18.5, 18.6_

- [x] 12. Wire birth into the desktop
  - [x] 12.1 Add the birth strings to `src/i18n/en.json`
    - Keys matching `KEY_PATTERN`, in the voice of `.kiro/steering/voice.md`: the Forming_State title and line, `birth.not-yet.title` "I can't grow that one yet", `birth.unborn-saved` "I saved your idea as an unborn species.", the installed Notification title, Undo, and `error.<code>.title` and `error.<code>.reason` for each Typed_Error code and for a failed call, with hyphens for underscores. The `daily-cap-reached` and `cache-only` reasons say the suggestion chips still give birth
    - _Requirements: 11.3, 11.6, 19.2, 19.9, 19.11, 19.12, 24.1, 24.3, 24.4_

  - [x] 12.2 Move the demo store schema and add the window rename
    - `src/demo/store-schema.ts`: `EXPENSES_COLLECTION` (moved from `Desktop.tsx`) and `DEMO_STORE_SCHEMA` (`NEWS_COLLECTION`, `EXPENSES_COLLECTION`); `Desktop.tsx` imports the descriptor instead of declaring it
    - `src/shell/desktop/window-manager.ts`: the total `rename` action from the Overview
    - _Requirements: 19.3, 22.3_

  - [x] 12.3 Implement the Birth_Window reducer and the birth handler
    - `src/shell/birth/birth-windows.ts`: a pure reducer over `forming | born | not-yet | closed`, with the revealed block count for streaming
    - `src/shell/birth/birth-handler.ts`: `createBirthHandler(deps)` returns a `RequestHandler`. It opens a focused `birth-<n>` window in the Forming_State at once, calls the Birth_Client, and keeps the Request_Bar usable. Born: `defineCollection` for a New_Collection before the first block (on rejection close, install nothing, post `genome.still-forming`); rename the window to the app id, title it with `appTitle`, reveal one more block every 120ms through an injected scheduler; add the app to the Installed_Apps, `put` it in `apps`, post the Notification with the `purpose`, the Missing_Sentence or `genome.still-forming`, and an Undo that closes the window, removes the tile and deletes the record. Not yet: show the title, the Explanation_Sentence and a Closest_Request button that sends a `suggestion` Request_Event, `put` the Unborn_Species in `unborn`, and show the saved line with an Undo that removes it. Typed_Error or failed: close the window and post the code's title and reason. Answer sentences render as plain text
    - _Requirements: 10.3, 11.3, 11.4, 11.5, 11.6, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.9, 19.10, 19.11, 19.12, 19.14, 24.2_

  - [x] 12.4 Implement the News_Feeder
    - `src/shell/news/news-feeder.ts`: `startNewsFeeder({ newsClient, feed, store, profileId, bundled, scheduler })` fetches on start and every 15 minutes, feeds the valid stories into `news` through the `SystemSourceFeed`, and feeds the bundled News_Snapshot when the call fails and `news` is empty. It returns a stop function
    - _Requirements: 16.2, 16.3, 16.4, 16.5_

  - [x] 12.5 Wire the birth handler and the feeder into `Desktop.tsx`
    - Keep the `feed` face of the store bootstrap and pass it only to the News_Feeder. On start define `expenses`, `apps` and `unborn`, then load every `apps` genome that passes `parseAppGenome` into the Installed_Apps after the Demo_Genomes, so the Installed_Apps become state
    - The default `onRequest` is `createBirthHandler` over `createBirthClient`, the store, `DEMO_PROFILE_ID`, the Clock and the window, Dock and Notification callbacks; a passed `onRequest` still wins, so the Spec 2 tests keep their handler
    - _Requirements: 16.1, 16.2, 19.1, 19.6, 19.8, 19.13_

  - [x] 12.6 Write example tests for birth on the desktop
    - `src/shell/birth/birth-handler.test.tsx` (jsdom, a fake Birth_Client, `createInMemoryStore`, fake timers): the forming window within 100ms and focused; a born answer streams blocks 120ms apart and keeps earlier blocks mounted; a New_Collection is defined before the first block and a rejected define closes the window with `genome.still-forming`; the tile comes after the existing tiles and the genome is in `apps`; the Notification reason for buildable, partly buildable and `fallback-template`; Undo removes window, tile and record; the not-yet panel, the Closest_Request button sending a `suggestion` event, the `unborn` record and its Undo; `cache_only` closes the window with the chips reason; a second request while one forms
    - `src/shell/news/news-feeder.test.ts`: feed on start, again after 15 minutes, the fixture snapshot when the call fails and `news` is empty, and nothing fed from an invalid answer
    - `src/shell/desktop/window-manager.test.ts`: `rename` moves the window and focus, and is ignored for an unknown or taken id
    - _Requirements: 10.3, 11.3, 11.4, 11.5, 11.6, 16.2, 16.3, 16.4, 16.5, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 19.8, 19.9, 19.10, 19.11, 19.12, 19.14_

- [x] 13. Checkpoint - birth on the desktop
  - `npm test`, `npm run validate` and `npm run build` all succeed; at `/os` a typed request opens a forming window and ends in a newborn, a "not yet" panel or a kind error Notification. The demo path from the real cache is checked after task 18 records it.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 14. Add the scripts and the requests file
  - [x] 14.1 Write `src/demo/requests.json` and the npm scripts
    - 30 varied requests with their expected Classification, mostly buildable (trackers, logs, timers, checklists, planners, digests), some partly buildable and some not yet (messaging, music, video, another service's account), with distinct Cache_Keys; it passes `npm run validate`
    - `package.json`: `birth-check`, `record-cache` and `capture-news`, each `tsx --env-file-if-exists=.env scripts/<name>.ts`
    - _Requirements: 20.3, 20.5, 21.1, 22.1_

  - [x] 14.2 Implement `scripts/birth-check.ts`
    - `main(env, deps)`: with an empty key it prints a message naming `ANTHROPIC_API_KEY`, no value, and exits non-zero before any request. Otherwise it sends each request to `handleBirth` in-process with the Anthropic_Adapter, an empty Response_Cache and guards that always allow, then prints the counts per Classification, the `fallback-template` count, whether every genome passed `parseAppGenome` and the expected-Classification matches, and exits non-zero below 90%
    - _Requirements: 21.2, 21.3, 21.4, 21.5, 21.6_

  - [x] 14.3 Implement `scripts/record-cache.ts`
    - `main(env, deps)` with the same empty-key exit before any request or write. It runs each Demo_Path_Request once through `runBirth` with the Anthropic_Adapter, `DEMO_STORE_SCHEMA` and an empty cache. For an origin of `model` or `fallback-model` it builds the Cache_Entry (the request text, the answer, `recordedWith` the reported model, `recordedAt` the Clock instant in ISO 8601 UTC), checks it with `CacheEntrySchema` and writes `src/demo/cache/birth/<species>.json`. A Not_Yet_Answer or `fallback-template` leaves the existing file untouched and is named. It prints Classification, model and written per request, and exits non-zero when any entry was not written. It never prints the key
    - _Requirements: 13.1, 13.2, 13.3, 13.8, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8, 22.9_

  - [x] 14.4 Implement `scripts/capture-news-snapshot.ts`
    - `main(deps)` reuses `fetchTopStories` against the live Hacker_News_API, builds `{ fetchedAt, stories }`, checks it with `NewsSnapshotSchema`, and writes `src/demo/cache/news-snapshot.json`; on a fetch failure or fewer than 7 stories it leaves the existing file untouched and exits non-zero
    - _Requirements: 15.5, 16.4, 20.2_

  - [x] 14.5 Write example tests for the scripts
    - `scripts/birth-check.test.ts`, `scripts/record-cache.test.ts` and `scripts/capture-news-snapshot.test.ts`, with the `FakeAiProvider`, a fake `fetch` and temp output directories, never `.env`: the empty-key exit of both AI scripts names the variable, prints no value and makes no call; birth-check's report and its non-zero exit below 90%; record-cache writes a schema-valid entry with `recordedWith` and `recordedAt`, leaves an existing file unchanged for a not-yet and a `fallback-template` answer, and exits non-zero; capture writes a schema-valid snapshot from fake items and leaves the file on a failure
    - `scripts/scaffold.test.ts`: the three npm scripts run their files with `tsx`, and `test` stays `vitest run`
    - _Requirements: 21.1, 21.2, 21.4, 21.5, 21.6, 22.1, 22.2, 22.4, 22.5, 22.6, 22.8, 22.9_

- [x] 15. Check the build output
  - [x] 15.1 Extend the build test for the routes and the key
    - `src/pages/os/_index.build.test.ts`: run the child build with `ANTHROPIC_API_KEY` set to a random test value generated in the test (never the `.env` key). Assert the three endpoints are Vercel server functions, `/os` and `/os/kit` are static files, and no client file contains the test value or the variable name (build it from parts, as in 2.3)
    - _Requirements: 14.7, 23.2, 23.3_

- [x] 16. Update the demo-keeper agent
  - `.kiro/agents/demo-keeper.md`: add a check before the demo-path step: `src/demo/cache/birth/` holds one Cache_Entry for each of the six Demo_Path_Requests (the three demo requests and the three Request_Bar suggestion texts in `src/i18n/en.json`), matched by Cache_Key against each entry's `requests`; each passes `npm run validate` and carries a non-empty `recordedWith` and an ISO 8601 UTC `recordedAt`; report FAIL naming each missing request, with `npm run record-cache` as the fix. Note that `npm run validate` checks only files that exist, so a missing entry is caught here, before the video is recorded
  - _Requirements: 13.1, 13.3_

- [x] 17. Final checkpoint - code complete
  - `npm test`, `npm run validate` and `npm run build` all succeed; the four property tests run at least 100 cases each; `src/core/` has no changes.
  - Ensure all tests pass, ask the user if questions arise.

- [x] 18. Record the real cache and the news snapshot
  - Needs the network and the key in `.env`; run once at the end. Never print, echo or log the key value, and never read `.env` into the conversation
  - Run `npm run record-cache` (it loads `.env` through `tsx --env-file-if-exists`) and confirm it wrote the six Cache_Entries in `src/demo/cache/birth/`. If a request ends without an entry, report it; do not hand-write or edit an entry
  - Run `npm run capture-news` and confirm `src/demo/cache/news-snapshot.json` holds real stories from the Hacker_News_API
  - Run `npm run validate` and confirm it passes with the seven new files listed as validated, then `npm test`
  - _Requirements: 13.1, 13.2, 13.3, 13.8, 15.5, 20.1, 20.2, 22.3, 22.4_

## Notes

- Every task is required, tests included, as the user asked: no task carries the optional `*` marker.
- Testing budget: exactly the four design properties (tasks 5.2, 7.3, 7.4, 9.3), a few example tests per endpoint, client and desktop surface, the schema and registry examples (2.3), the script tests (14.5), the scaffold checks (1, 14.5) and the build check (15.1). No other property tests.
- Tests use the `FakeAiProvider` and Fixture_Cache_Entries in `src/pages/api/_birth/testing/` and never the Anthropic API, `.env` or the files in `src/demo/cache/`. The `birth-check`, `record-cache` and `capture-news` scripts stay out of `npm test`; only their `main` functions are tested, with an empty env and fakes.
- Hooks: `tests-after-task` runs `npm test` after every task, which is why the build test update ships with the first on-demand route (7.2). `validate-genomes` runs `npm run validate` on saves under `src/demo/`, so `requests.json` and the recorded files are checked as they are written. `no-custom-cursor` checks saved `src/` files.
- Only `src/pages/api/` imports `@anthropic-ai/sdk` or reads the key. `src/ai/` and `src/shell/` call only `/api/*`. Test files under `src/` outside `src/pages/api/` must not write the key's variable name literally (validate check from 2.2).
- No deployment, no Vercel project and no Vercel environment variables: those are done by hand later.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2", "3.1", "4.1"] },
    { "id": 3, "tasks": ["2.3", "3.2", "4.2"] },
    { "id": 4, "tasks": ["3.3", "4.3", "5.1"] },
    { "id": 5, "tasks": ["5.2", "5.3"] },
    { "id": 6, "tasks": ["6"] },
    { "id": 7, "tasks": ["7.1"] },
    { "id": 8, "tasks": ["7.2"] },
    { "id": 9, "tasks": ["7.3", "7.4", "7.5", "8.1"] },
    { "id": 10, "tasks": ["8.2", "9.1"] },
    { "id": 11, "tasks": ["9.2", "9.3"] },
    { "id": 12, "tasks": ["10"] },
    { "id": 13, "tasks": ["11.1", "12.1", "12.2"] },
    { "id": 14, "tasks": ["11.2", "12.3", "12.4"] },
    { "id": 15, "tasks": ["12.5"] },
    { "id": 16, "tasks": ["12.6"] },
    { "id": 17, "tasks": ["13"] },
    { "id": 18, "tasks": ["14.1"] },
    { "id": 19, "tasks": ["14.2", "14.3", "14.4"] },
    { "id": 20, "tasks": ["14.5", "15.1", "16"] },
    { "id": 21, "tasks": ["17"] },
    { "id": 22, "tasks": ["18"] }
  ]
}
```

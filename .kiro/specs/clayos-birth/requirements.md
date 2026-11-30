# Requirements Document

## Introduction

This feature (Spec 3) makes apps be born from requests. A request typed in the Request_Bar, or picked from a Suggestion_Chip, goes to `POST /api/birth`. The server classifies it as buildable, partly buildable or not yet, asks Claude for a genome that adapts the closest Birth_Template, validates the result, and answers. The new app's window opens at once, its blocks appear one by one through the Spec 2 GenomeRenderer, and the app joins the Dock. The spec also adds `GET /api/news` (Hacker News feeding the read-only `news` source), `GET /api/health`, the response cache in `src/demo/cache/` recorded from real model output by `npm run record-cache`, the spend guard, and `npm run birth-check`.

It builds on Spec 1 (`.kiro/specs/clayos-foundation/`) and Spec 2 (`.kiro/specs/clayos-desktop/`) and reuses their names instead of redefining them: `parseAppGenome`, `AppGenomeSchema`, `KIT_TYPES`, `fallbackTemplate` and `FALLBACK_TEMPLATES`; the app-facing `DataStore` (`listCollections`, `defineCollection`, `read`, `put`, `remove`, `subscribe`) and the privileged `SystemSourceFeed` returned by `createIndexedDbStore` and `createInMemoryStore`; `NEWS_COLLECTION`, `DEMO_PROFILE_ID` and `createProfile`; `Clock` and `Random`; the Validation_Registry in `scripts/validation-registry.ts`; and from Spec 2 the Desktop, its Request_Handler and Request_Event, the Window_Manager, the GenomeRenderer and its streaming of appended blocks (Spec 2 Requirement 21), the Notification_Center, the Dock, the Installed_Apps, App_Title, and `src/i18n/en.json` with `createTranslator`.

Scope boundaries:

- In scope: the AiProvider interface and the Anthropic adapter; the birth prompt with the Birth_Templates and the three Demo_Genomes as examples; `POST /api/birth` with classification, validation, one repair attempt and the fallback template; input validation, size cap, per-IP rate limit and spend guard, including the demo profile's daily ceiling; the response cache for the six Demo_Path_Requests and `npm run record-cache`, which records it; `GET /api/news` and its feed into `news`; `GET /api/health`; the browser-side birth and news clients in `src/ai/`; wiring the Desktop's Request_Handler to birth; saving born apps and unborn species on the device; the validate registry entries; `npm run birth-check` and `src/demo/requests.json`; on-demand rendering of the API routes.
- Out of scope (later specs): `/api/mutate` and the evolution engine (this spec only holds the mutation cap of 20 in the Spend_Guard, for Spec 4); `/api/visual`; the Evolution lab view of unborn species; AI-written `custom` pieces (extra 19); voice requests; the "Start your own" and "Share my week" screens; `es.json`; offline PWA caching; deploying to Vercel, creating Vercel projects, and setting environment variables in Vercel, which are done by hand later.

Correctness properties: this spec has exactly four, at Requirements 7.6, 12.3, 13.7 and 14.6. Every other acceptance criterion is checked by a few example tests per endpoint and per client surface, or by review. Every test uses a Fake_AiProvider and Fixture_Cache_Entries: no test calls the Anthropic API or reads the recorded files in `src/demo/cache/birth/`.

Decided on review:

- Usage counters (rate limit, daily caps, the Demo_Daily_Ceiling, AI requests used today) live in the Usage_Store, which has one in-memory implementation in this spec, so they count per server instance. No shared counter service is added. The hard monthly spend limit in the Anthropic Console is the real stop.
- The demo profile has a global ceiling of 150 Model_Bound_Requests per UTC day, shared by every visitor and counted in the Usage_Store. Past it, an uncached demo request gets the `cache_only` answer, which points to the Suggestion_Chips. Answers from the Response_Cache are never blocked.
- Every cached birth is real model output, never hand-written. `npm run record-cache` runs each Demo_Path_Request once through the real Birth_Pipeline in-process and writes the Cache_Entry with `recordedWith` (the model that answered) and `recordedAt` (when). Like `npm run birth-check`, it needs the API_Key, is run by hand, and skips the Response_Cache, the rate limit and the caps.

Decisions taken where the inputs leave a gap (open to change on review):

- Born apps are saved in an `apps` Collection and unborn species in an `unborn` Collection of the Active_Profile. Both are Internal_Collections: never sent to the model and never bindable by a genome.
- A born app never replaces an installed app. When the newborn's `id` equals an Installed_App's `id`, the Birth_Client appends the lowest free number to the species (`7-minute-workout-2`), so a judge who asks for "a 7-minute workout" sees a new app born next to the demo one.
- The day for daily caps, for the Demo_Daily_Ceiling and for "AI requests used today" is the UTC calendar day of the server Clock.
- A daily cap and the Demo_Daily_Ceiling count births that reached the model, whatever their outcome. Answers from the Response_Cache never count.
- The rate limit is 20 Model_Bound_Requests per IP address per rolling hour.
- The demo profile is cache-first (`tech.md`). A "Start your own" profile asks the model first and uses the Response_Cache when the model fails, when the daily cap is reached, or in Cache_Only_Mode.
- A spend-limit or authentication error from Anthropic skips the fallback model (the same account would fail again) and puts the server in Cache_Only_Mode.
- Born genomes use only the eight kit pieces. A `custom` block is rejected at birth until AI-written pieces arrive (extra 19).
- The "closest app" of a Not_Yet_Answer is a request text the user can grow with one press.
- News records carry no `at` field, so the Dev News template `{{count news today}}` counts every fed story. The feed holds the top 7 stories, matching the Dev News `limit` of 7.
- `npm run birth-check` runs the `/api/birth` route handler in-process with the real Anthropic adapter and skips the Response_Cache, the rate limit, the daily cap and the Demo_Daily_Ceiling, so all 30 requests reach the model without a running server.
- `npm run record-cache` writes a Cache_Entry only for a Born_Answer that came from a model (Answer_Origin `model` or `fallback-model`). A Not_Yet_Answer or a `fallback-template` answer leaves the existing file untouched and makes the script fail, so a fallback never becomes the cached demo.
- `npm run record-cache` births with the Demo_Store_Schema (`news` plus the Collections the Desktop defines at startup), so every recorded genome binds on a fresh Desktop.

## Glossary

- **AiProvider**: the one small interface in `src/pages/api/_ai/` through which every server endpoint reaches a model. Callers depend only on this interface.
- **Anthropic_Adapter**: the AiProvider implementation built on the official `@anthropic-ai/sdk`.
- **Fake_AiProvider**: an AiProvider used by tests that returns scripted strings or scripted failures and never calls the network.
- **Primary_Model**: the model named by the environment variable `ANTHROPIC_MODEL`, `claude-sonnet-5-5` when the variable is unset.
- **Fallback_Model**: the model named by the environment variable `ANTHROPIC_FALLBACK_MODEL`, `claude-haiku-5-5` when the variable is unset.
- **API_Key**: the value of the environment variable `ANTHROPIC_API_KEY`.
- **Provider_Failure**: any way a model call can fail: a thrown error, a network error, a timeout, an overloaded response, a rate-limited response, a retired or unknown model, an authentication error, a spend-limit error, or a response with no usable text.
- **Model_Output_Schema**: the Zod schema of what the model returns for a birth (classification, chosen Birth_Template, species, purpose, blocks, optional end, optional New_Collection, and the sentences for partly buildable and not yet answers). Its JSON Schema, derived with `z.toJSONSchema`, constrains the model's structured output.
- **Birth_Prompt**: the prompt the Birth_Pipeline sends to the AiProvider, made of the Fixed_Prompt followed by the Request_Context.
- **Fixed_Prompt**: the part of the Birth_Prompt that is the same for every birth: the instructions, the classification rules, the kit piece list with their props, the Birth_Templates and the three Demo_Genomes.
- **Request_Context**: the part of the Birth_Prompt that changes per birth: the request text and the Store_Schema.
- **App_Type**: one of the six kinds of app the kit builds well, from `product.md`: `tracker`, `log`, `timer`, `checklist`, `planner` and `digest`.
- **Birth_Template**: one valid App_Genome per App_Type that the model adapts instead of inventing a layout.
- **Demo_Genomes**: the three app genomes in `src/demo/genomes/` from Spec 2: 7-Minute Workout, Spending and Dev News.
- **Store_Schema**: the Collection descriptors (`name`, `fields`, `systemSource`) that `listCollections` returns for the Active_Profile, minus the Internal_Collections. It holds no record.
- **Internal_Collections**: the Collections `apps` and `unborn`, which the shell uses for its own bookkeeping.
- **New_Collection**: one Collection that a born genome proposes to create, given as a `CollectionSchema` with `systemSource` false.
- **Bindable_Genome**: an App_Genome that passes `parseAppGenome` and in which every block's `type` is one of the eight kit pieces in `KIT_TYPES`, every `reads` names a Collection of the Store_Schema or the New_Collection, every `writes` names a Collection of the Store_Schema or the New_Collection that is not a System_Source_Collection, no `reads` or `writes` names an Internal_Collection, and at most one New_Collection is proposed, whose name is absent from the Store_Schema and from the Internal_Collections.
- **System_Source_Collection**: as defined in Spec 1; for this spec, `news`.
- **Classification**: one of `buildable`, `partly buildable` and `not yet`, as defined in `product.md` under "What ClayOS can't build yet".
- **Birth_Answer**: the body `POST /api/birth` returns for a request it answers: either a Born_Answer or a Not_Yet_Answer.
- **Born_Answer**: a Birth_Answer with a Classification of `buildable` or `partly buildable`, a Bindable_Genome, an optional New_Collection, a Missing_Sentence when the Classification is `partly buildable`, and an Answer_Origin.
- **Not_Yet_Answer**: a Birth_Answer with the Classification `not yet`, no genome, an Explanation_Sentence, a Needs_Sentence, a Closest_Request and an Answer_Origin.
- **Missing_Sentence**: one sentence, at most 200 characters, saying what a partly buildable app leaves out.
- **Explanation_Sentence**: one sentence, at most 200 characters, saying why ClayOS can't grow the request yet.
- **Needs_Sentence**: one sentence, at most 200 characters, naming the piece ClayOS would need.
- **Closest_Request**: a request text, at most 120 characters, for the closest app ClayOS can build now.
- **Answer_Origin**: where a Birth_Answer came from: `model` (the Primary_Model), `fallback-model` (the Fallback_Model), `cache` (the Response_Cache) or `fallback-template` (a Fallback_Template adopted by the Birth_Pipeline).
- **Fallback_Template**: as defined in Spec 1: one minimal valid App_Genome per kit piece, from `fallbackTemplate`.
- **Stamping**: setting the fields of a born genome that the model never chooses: `id` to `<species>-v1`, `gen` to 1, `parents` to an empty list, `born` to the Clock's current instant, `request` to the request text, `hypothesis` to `null`, and `format` to 1.
- **Birth_Pipeline**: the server module that turns a validated birth request into a Birth_Answer: it builds the Birth_Prompt, calls the AiProvider, validates, repairs, stamps, and falls back.
- **Birth_Endpoint**: the route `POST /api/birth` in `src/pages/api/birth.ts`.
- **Birth_Request**: the JSON body of a call to the Birth_Endpoint: `text` (the request text), `profileId` and `collections` (the Store_Schema).
- **Size_Cap**: the limits on a Birth_Request: a body of at most 16 384 bytes, a `text` of 1 to 500 characters after trimming, at most 32 Collections, and at most 16 fields of at most 40 characters per Collection.
- **Typed_Error**: an error body with a `code` from a fixed list and a friendly `message`, with no stack trace and no secret.
- **Model_Bound_Request**: a Birth_Request that the Birth_Endpoint would send to the AiProvider, because no Response_Cache entry answers it first.
- **Rate_Limiter**: the server module that counts Model_Bound_Requests per IP address.
- **Spend_Guard**: the server module that holds the daily caps of each "Start your own" Profile (10 births and 20 mutations per day), the demo profile's cache-first rule, the Demo_Daily_Ceiling, and Cache_Only_Mode.
- **Demo_Daily_Ceiling**: at most 150 Model_Bound_Requests per UTC day for `DEMO_PROFILE_ID`, shared by every visitor of the demo profile and counted in the Usage_Store. Reaching it affects only uncached demo requests: it leaves Cache_Only_Mode and the "Start your own" Profiles as they are.
- **Usage_Store**: the interface behind which the Rate_Limiter and the Spend_Guard keep their counters, the demo profile's count toward the Demo_Daily_Ceiling, and AI_Requests_Today. This spec has one in-memory implementation, so every count belongs to one server instance.
- **AI_Requests_Today**: the count of Model_Bound_Requests, from every Profile, that reached the AiProvider in the current UTC day, as kept by the Usage_Store of the server instance. Health_Endpoint model lookups are not counted.
- **Cache_Only_Mode**: the server state in which no endpoint calls the AiProvider. It holds when the API_Key is empty or unset, when the environment variable `CLAYOS_CACHE_ONLY` is `true`, or, until the end of the UTC day, after a spend-limit or authentication error.
- **Response_Cache**: the cached Birth_Answers in `src/demo/cache/birth/`, one JSON file per Cache_Entry, all written by the Record_Cache_Script.
- **Cache_Entry**: one Response_Cache file: the request texts it answers, the Birth_Answer to serve for them (a Born_Answer recorded with the Answer_Origin `model` or `fallback-model`), `recordedWith` (the name of the model that answered, as the AiProvider reported it) and `recordedAt` (the instant of recording, in ISO 8601 UTC).
- **Record_Cache_Script**: `scripts/record-cache.ts`, run by hand with `npm run record-cache`. The Record_Cache_Script is the only writer of the Response_Cache.
- **Fixture_Cache_Entry**: a Cache_Entry written for tests, kept with the tests, and used in place of the Response_Cache by every test.
- **Cache_Key**: a request text lower-cased, trimmed, with runs of white space collapsed to one space, and with trailing `.`, `!` and `?` removed.
- **Demo_Path_Requests**: the six requests that always give birth from the Response_Cache: "a 7-minute workout", "track what I spend", "tech news without the feed", and the three Suggestion_Chip texts of the I18n_Catalog keys `request-bar.suggestion-1`, `request-bar.suggestion-2` and `request-bar.suggestion-3`.
- **Unborn_Species**: a request ClayOS can't grow yet, saved as a record in the `unborn` Collection with the request text, the Needs_Sentence, the Closest_Request and the instant it was saved.
- **News_Endpoint**: the route `GET /api/news` in `src/pages/api/news.ts`.
- **Hacker_News_API**: the public API at `https://hacker-news.firebaseio.com/v0/`.
- **News_Story**: a story record for the `news` Collection, with the fields of `NEWS_COLLECTION`: `id`, `title`, `summary`, `source` and `url`.
- **News_Snapshot**: `src/demo/cache/news-snapshot.json`, a list of News_Stories captured from the Hacker_News_API, served when the live fetch fails.
- **News_Feeder**: the shell module that fetches the News_Endpoint and fills `news` in the Active_Profile through the `SystemSourceFeed`.
- **Health_Endpoint**: the route `GET /api/health` in `src/pages/api/health.ts`.
- **Birth_Client**: the browser module in `src/ai/` that calls the Birth_Endpoint and is the only browser code that does.
- **Bundled_Cache**: the Response_Cache and the News_Snapshot as bundled into the client build, used when the network fails.
- **Demo_Store_Schema**: the Store_Schema made of `news` plus the Collections the Desktop defines at startup, minus the Internal_Collections.
- **Birth_Window**: the App_Window the Desktop opens as soon as a Request_Event arrives, which becomes the newborn's App_Window.
- **Forming_State**: what a Birth_Window shows before its Birth_Answer arrives: a line from the I18n_Catalog and a skeleton.
- **Birth_Check_Script**: `scripts/birth-check.ts`, run by `npm run birth-check`.
- **Requests_File**: `src/demo/requests.json`, the 30 varied requests the Birth_Check_Script sends, each with the Classification it expects.
- **Active_Profile**, **App_Content**, **App_Title**, **App_Tile**, **App_Window**, **Desktop**, **Dock**, **GenomeRenderer**, **I18n_Catalog**, **Installed_Apps**, **Notification**, **Notification_Center**, **Request_Bar**, **Request_Event**, **Request_Handler**, **Suggestion_Chip**, **Window_Manager**: as defined in Spec 2.
- **App_Genome**, **Build_Scaffold**, **Collection**, **Profile**, **Validation_Registry**, **Validate_Script**: as defined in Spec 1.

## Requirements

### Requirement 1: AiProvider interface and Anthropic adapter

**User Story:** As a ClayOS developer, I want every model call behind one small interface, so that the provider can be swapped and tests never touch the real API.

#### Acceptance Criteria

1. THE AiProvider SHALL be defined in `src/pages/api/_ai/` as an interface that takes a Fixed_Prompt, a Request_Context and a JSON Schema, and returns either the model's output text with the name of the model that answered, or a Provider_Failure with a typed reason.
2. THE Birth_Pipeline, the Health_Endpoint and every later AI endpoint SHALL reach a model only through the AiProvider.
3. THE Anthropic_Adapter SHALL implement the AiProvider with the official `@anthropic-ai/sdk`.
4. THE Anthropic_Adapter SHALL read the API_Key, the Primary_Model and the Fallback_Model only from the server environment, when a request is handled.
5. THE Anthropic_Adapter SHALL request structured JSON output constrained by the JSON Schema it is given.
6. THE Anthropic_Adapter SHALL mark the Fixed_Prompt for prompt caching and place the Request_Context after the Fixed_Prompt.
7. THE Anthropic_Adapter SHALL stop each model call that runs longer than 20 seconds and report a timeout Provider_Failure.
8. THE Fake_AiProvider SHALL implement the AiProvider with scripted output strings and scripted Provider_Failures, so tests exercise every endpoint without network access.

### Requirement 2: Fallback model and failure handling

**User Story:** As a judge, I want ClayOS to keep answering when a model is overloaded or retired, so that the public link keeps working until January 29, 2027.

#### Acceptance Criteria

1. WHEN a call to the Primary_Model ends in a Provider_Failure other than an authentication or spend-limit error, THE Anthropic_Adapter SHALL make one call to the Fallback_Model with the same prompt and schema.
2. WHEN the Fallback_Model answers, THE Anthropic_Adapter SHALL report the Fallback_Model as the model that answered.
3. IF the call to the Fallback_Model also ends in a Provider_Failure, THEN THE Anthropic_Adapter SHALL report that Provider_Failure to its caller.
4. IF a model call ends in an authentication or spend-limit error, THEN THE Anthropic_Adapter SHALL report the error without calling the Fallback_Model.
5. WHEN the AiProvider reports an authentication or spend-limit error, THE Spend_Guard SHALL enter Cache_Only_Mode until the end of the current UTC day.
6. WHEN the AiProvider reports a Provider_Failure for a birth, THE Birth_Pipeline SHALL answer from the Response_Cache if a Cache_Entry matches the request's Cache_Key, and otherwise with a Born_Answer built from a Fallback_Template.

### Requirement 3: Birth prompt

**User Story:** As a user, I want the model to adapt a proven template, so that what is born is a sensible app instead of an invented layout.

#### Acceptance Criteria

1. THE Fixed_Prompt SHALL contain the birth instructions, the Classification rules from `product.md`, the eight kit pieces with the props each piece reads, every Birth_Template, and the three Demo_Genomes as complete examples.
2. THE Fixed_Prompt SHALL instruct the model to pick the Birth_Template closest to the request and adapt it, and to name the chosen Birth_Template in its output.
3. THE Fixed_Prompt SHALL be byte-identical for every birth served by the same build.
4. THE Request_Context SHALL contain only the request text and the Store_Schema.
5. THE Birth_Pipeline SHALL send the model no record, no Profile id, no IP address, and no Internal_Collection.
6. THE Birth_Pipeline SHALL pass the AiProvider the JSON Schema derived from the Model_Output_Schema with `z.toJSONSchema`.

### Requirement 4: Birth templates

**User Story:** As a ClayOS developer, I want one template per kind of app the kit builds well, so that the model always has a close, valid starting point.

#### Acceptance Criteria

1. THE Birth_Pipeline SHALL provide one Birth_Template for each App_Type: `tracker`, `log`, `timer`, `checklist`, `planner` and `digest`.
2. THE Birth_Pipeline SHALL hold each Birth_Template as an App_Genome that `parseAppGenome` accepts and that uses only the eight kit pieces.
3. THE Birth_Pipeline SHALL hold the Birth_Templates as data in a module that imports nothing from `src/shell/`, `src/kit/` or `src/ai/`.

### Requirement 5: Birth endpoint input validation and size cap

**User Story:** As the person paying for the API, I want every birth request checked before anything else happens, so that malformed or oversized input never costs money.

#### Acceptance Criteria

1. THE Birth_Endpoint SHALL accept only the `POST` method and answer any other method with the Typed_Error `method_not_allowed` and the status 405.
2. IF a Birth_Request body is larger than 16 384 bytes, THEN THE Birth_Endpoint SHALL answer with the Typed_Error `too_large` and the status 413 without parsing the body.
3. THE Birth_Endpoint SHALL validate the Birth_Request with a strict Zod schema that rejects unknown fields at every level.
4. IF a Birth_Request fails validation, THEN THE Birth_Endpoint SHALL answer with the Typed_Error `invalid_input` and the status 400.
5. THE Birth_Endpoint SHALL accept a `profileId` only when the value equals `DEMO_PROFILE_ID` or has the form of an id returned by `createProfile`.
6. THE Birth_Endpoint SHALL accept a `text` only when the trimmed value holds 1 to 500 characters.
7. THE Birth_Endpoint SHALL accept a `collections` list only when the list holds at most 32 Collection descriptors, each with at most 16 field names of at most 40 characters.
8. THE Birth_Endpoint SHALL answer every Typed_Error with a `code` and a friendly `message`, and with no stack trace, no environment value and no echo of the request body.

### Requirement 6: Per-IP rate limit

**User Story:** As the person paying for the API, I want a per-IP limit on model calls, so that one visitor can't drain the credit, while the cached demo path stays open to everyone.

#### Acceptance Criteria

1. THE Rate_Limiter SHALL allow at most 20 Model_Bound_Requests per IP address per rolling hour.
2. IF a Model_Bound_Request arrives from an IP address that has used its 20 Model_Bound_Requests in the past hour, THEN THE Birth_Endpoint SHALL answer with the Typed_Error `rate_limited`, the status 429 and a `Retry-After` header in seconds.
3. WHEN a Birth_Request is answered from the Response_Cache, THE Birth_Endpoint SHALL answer without consulting the Rate_Limiter and without counting the request.
4. THE Rate_Limiter SHALL keep its counts in the Usage_Store.

### Requirement 7: Spend guard

**User Story:** As the person paying for the API, I want daily caps and a cache-first demo, so that the public link can stay open until January 29, 2027 without surprise bills.

#### Acceptance Criteria

1. WHILE the `profileId` of a Birth_Request equals `DEMO_PROFILE_ID`, THE Birth_Endpoint SHALL look up the Response_Cache before any other step that could reach the AiProvider.
2. WHILE the `profileId` of a Birth_Request is a "Start your own" Profile id, THE Spend_Guard SHALL allow at most 10 Model_Bound_Requests per UTC day for that Profile.
3. THE Spend_Guard SHALL hold a daily cap of 20 mutations per "Start your own" Profile per UTC day, for the mutation endpoint of a later spec.
4. IF a "Start your own" Profile has used its 10 births for the UTC day and no Cache_Entry matches the request's Cache_Key, THEN THE Birth_Endpoint SHALL answer with the Typed_Error `daily_cap_reached` and the status 429.
5. WHILE Cache_Only_Mode holds and no Cache_Entry matches the request's Cache_Key, THE Birth_Endpoint SHALL answer with the Typed_Error `cache_only` and the status 503.
6. FOR ALL Birth_Requests that exceed the Size_Cap or that come from a Profile over its daily cap, including the demo profile once the Demo_Daily_Ceiling is used for the UTC day, THE Birth_Endpoint SHALL answer without calling the AiProvider (property).
7. THE Spend_Guard SHALL keep its counts, the demo profile's count toward the Demo_Daily_Ceiling, and AI_Requests_Today in the Usage_Store.
8. WHILE the `profileId` of a Birth_Request equals `DEMO_PROFILE_ID`, THE Spend_Guard SHALL allow at most 150 Model_Bound_Requests per UTC day for the demo profile, counted across every visitor.
9. IF the demo profile has used the Demo_Daily_Ceiling for the UTC day and no Cache_Entry matches the request's Cache_Key, THEN THE Birth_Endpoint SHALL answer with the Typed_Error `cache_only` and the status 503.
10. WHEN the demo profile reaches the Demo_Daily_Ceiling, THE Spend_Guard SHALL keep Cache_Only_Mode and the daily caps of the "Start your own" Profiles as they were before the ceiling was reached.
11. WHEN a Birth_Request is answered from the Response_Cache, THE Spend_Guard SHALL leave the demo profile's count toward the Demo_Daily_Ceiling and AI_Requests_Today unchanged.

### Requirement 8: Classification

**User Story:** As a user, I want ClayOS to be honest about what it can build, so that it never fakes an app it can't grow.

#### Acceptance Criteria

1. WHEN the Birth_Pipeline receives a valid model output, THE Birth_Pipeline SHALL answer with the Classification the model gave: `buildable`, `partly buildable` or `not yet`.
2. THE Birth_Pipeline SHALL answer a `buildable` or `partly buildable` request with a Born_Answer.
3. THE Birth_Pipeline SHALL answer a `not yet` request with a Not_Yet_Answer.
4. THE Birth_Pipeline SHALL validate every Birth_Answer with a strict Zod schema before the Birth_Endpoint returns the Birth_Answer.
5. THE Birth_Pipeline SHALL hold every sentence of a Birth_Answer to one sentence of at most 200 characters with no line break.

### Requirement 9: Buildable path

**User Story:** As a user, I want every app that is born to work, so that a broken genome never reaches my screen.

#### Acceptance Criteria

1. WHEN the model output passes the Model_Output_Schema, THE Birth_Pipeline SHALL build an App_Genome from the output and apply Stamping.
2. THE Birth_Pipeline SHALL accept a built App_Genome only when the App_Genome is a Bindable_Genome.
3. IF the model output fails the Model_Output_Schema, is not valid JSON, or yields an App_Genome that is not a Bindable_Genome, THEN THE Birth_Pipeline SHALL make one repair call to the AiProvider with the validation errors and the previous output.
4. IF the repair call ends in a Provider_Failure or yields no Bindable_Genome, THEN THE Birth_Pipeline SHALL answer from the Response_Cache if a Cache_Entry matches the request's Cache_Key, and otherwise with a Born_Answer whose genome is the Fallback_Template of the closest kit piece, with Stamping applied, the species derived from the request text, and the Answer_Origin `fallback-template`.
5. THE Birth_Pipeline SHALL choose the closest kit piece for a Fallback_Template from the request text alone, so the same request text always yields the same kit piece.
6. THE Birth_Pipeline SHALL make at most two AiProvider calls per birth: one generation call and at most one repair call.
7. WHEN a born genome proposes a New_Collection, THE Born_Answer SHALL include that New_Collection.
8. THE Birth_Pipeline SHALL form the species as lower-case words joined by hyphens, at most 40 characters long.

### Requirement 10: Partly buildable path

**User Story:** As a user, I want an app built from what fits, with a note about what's missing, so that I get something useful today and know what isn't there.

#### Acceptance Criteria

1. WHEN the model classifies a request as `partly buildable`, THE Birth_Pipeline SHALL answer with a Born_Answer holding the Bindable_Genome built from the parts that fit and a Missing_Sentence.
2. IF a `partly buildable` model output has no Missing_Sentence, THEN THE Birth_Pipeline SHALL treat the output as invalid and apply the repair of Requirement 9.3.
3. WHEN the Desktop shows a partly buildable newborn, THE Desktop SHALL show the Missing_Sentence in the birth Notification.

### Requirement 11: Not yet and unborn species

**User Story:** As a user who asks for something the kit can't build, I want ClayOS to say so kindly, offer the closest app and keep my idea, so that "not yet" feels like a seed, not an error.

#### Acceptance Criteria

1. WHEN the model classifies a request as `not yet`, THE Birth_Pipeline SHALL answer with a Not_Yet_Answer holding an Explanation_Sentence, a Needs_Sentence and a Closest_Request.
2. IF a `not yet` model output lacks the Explanation_Sentence, the Needs_Sentence or the Closest_Request, THEN THE Birth_Pipeline SHALL treat the output as invalid and apply the repair of Requirement 9.3.
3. WHEN the Birth_Client receives a Not_Yet_Answer, THE Desktop SHALL show in the Birth_Window a title from the I18n_Catalog, the Explanation_Sentence, and a button labeled with the Closest_Request.
4. WHEN the user presses the Closest_Request button, THE Desktop SHALL deliver a Request_Event with the Closest_Request text and the source `suggestion` to the Request_Handler.
5. WHEN the Birth_Client receives a Not_Yet_Answer, THE Desktop SHALL save an Unborn_Species record in the `unborn` Collection of the Active_Profile.
6. WHEN the Desktop saves an Unborn_Species, THE Desktop SHALL say in the Birth_Window, with a line from the I18n_Catalog, that the idea was saved as an unborn species, and offer an Undo that removes the record.

### Requirement 12: The birth pipeline always answers

**User Story:** As a judge, I want every request to end in a working app or an honest "not yet", so that ClayOS never shows an error page or raw model text.

#### Acceptance Criteria

1. THE Birth_Pipeline SHALL answer every request it receives with a Born_Answer or a Not_Yet_Answer.
2. THE Birth_Pipeline SHALL answer within 45 seconds of receiving a request, using the Response_Cache or a Fallback_Template when the AiProvider has not answered by then.
3. FOR ALL request texts, Store_Schemas, model output strings (including strings that are not valid JSON) and Provider_Failures, THE Birth_Pipeline SHALL return either a Born_Answer whose genome is a Bindable_Genome or a Not_Yet_Answer that passes the Not_Yet_Answer schema and holds no genome (property).
4. THE Birth_Pipeline SHALL take time only from an injected Clock and randomness only from an injected Random.

### Requirement 13: Response cache and the demo path

**User Story:** As a judge, I want the demo requests and the suggestion chips to give birth every time, so that the path I try never depends on the network or the API credit.

#### Acceptance Criteria

1. THE Response_Cache SHALL hold one Cache_Entry for each of the six Demo_Path_Requests.
2. THE Response_Cache SHALL hold, for each Demo_Path_Request, a Born_Answer whose genome is a Bindable_Genome for the Demo_Store_Schema.
3. THE Response_Cache SHALL hold only Cache_Entries written by the Record_Cache_Script from the Birth_Pipeline's model output, each with its `recordedWith` and `recordedAt` fields (Requirement 22).
4. WHEN a Birth_Request's Cache_Key equals a Cache_Key of a Cache_Entry, THE Birth_Endpoint SHALL answer with that Cache_Entry's Birth_Answer, with Stamping applied and the Answer_Origin `cache`.
5. WHEN the Birth_Endpoint answers from the Response_Cache, THE Birth_Endpoint SHALL answer without calling the AiProvider, without consulting the Rate_Limiter, and without counting toward a daily cap.
6. WHEN a Request_Event's text has the Cache_Key of a Demo_Path_Request and the Birth_Endpoint can't be reached or answers with a status other than 200, THE Birth_Client SHALL answer from the Bundled_Cache.
7. FOR ALL Demo_Path_Requests, with any letter case, surrounding white space or trailing `.`, `!` or `?`, in any Profile and under any Provider_Failure, Usage_Store state or Cache_Only_Mode, THE Birth_Endpoint SHALL answer with the matching Cache_Entry's Birth_Answer (property).
8. THE Response_Cache SHALL keep each Cache_Entry as a JSON file in `src/demo/cache/birth/`.
9. THE Birth_Endpoint and the Birth_Client SHALL receive the Response_Cache and the Bundled_Cache as injected inputs, so every test runs against Fixture_Cache_Entries and reads no file in `src/demo/cache/birth/`.

### Requirement 14: Secret handling

**User Story:** As the owner of the API key, I want the key to stay on the server, so that no visitor, log or bundle can ever leak it.

#### Acceptance Criteria

1. THE Anthropic_Adapter SHALL read the API_Key only inside `src/pages/api/`, from the server environment.
2. THE Birth_Client, the News_Feeder and every other browser module SHALL call only the routes under `/api/` and never the Anthropic API.
3. THE server endpoints SHALL write log lines that hold only the endpoint, the outcome code, the Answer_Origin, the model name and durations, and never the request text, an IP address or a Profile id.
4. THE server endpoints SHALL replace every occurrence of the API_Key value in a log line or a response body with a fixed redaction marker before writing it.
5. IF a file under `src/` outside `src/pages/api/` names `ANTHROPIC_API_KEY`, THEN THE Validate_Script SHALL report a failure and name the file.
6. FOR ALL API_Key values, endpoint inputs and Provider_Failures, THE Birth_Endpoint, the News_Endpoint and the Health_Endpoint SHALL return response bodies and write log lines that never contain the API_Key value (property).
7. WHEN `npm run build` runs with an API_Key set, THE Build_Scaffold SHALL produce a client build whose files contain neither the API_Key value nor the name `ANTHROPIC_API_KEY`.

### Requirement 15: News endpoint

**User Story:** As a developer using Dev News, I want today's top Hacker News stories as a short digest, so that I'm informed without a feed.

#### Acceptance Criteria

1. THE News_Endpoint SHALL accept only the `GET` method and answer any other method with the Typed_Error `method_not_allowed` and the status 405.
2. WHEN the News_Endpoint has no stored copy younger than 15 minutes, THE News_Endpoint SHALL fetch the top stories from the Hacker_News_API and answer with the first 7 items of type `story` that have a title and are neither deleted nor dead.
3. WHILE the News_Endpoint holds a stored copy younger than 15 minutes, THE News_Endpoint SHALL answer with that copy without calling the Hacker_News_API.
4. THE News_Endpoint SHALL map each Hacker News item to a News_Story: `id` as `hn-` followed by the item id, the item's title as `title`, the points and comment count as `summary`, the host name of the item's URL as `source`, and the item's URL as `url`, using the Hacker News discussion page when the item has no URL.
5. IF the Hacker_News_API fails or does not answer within 8 seconds, THEN THE News_Endpoint SHALL answer with the last stored copy, or with the News_Snapshot when no copy is stored.
6. THE News_Endpoint SHALL answer with the News_Stories, the instant they were fetched, and a source of `live`, `stored` or `snapshot`.
7. THE News_Endpoint SHALL set a `Cache-Control` header that lets a shared cache keep the answer for 15 minutes.
8. THE News_Endpoint SHALL validate every Hacker News item with a Zod schema and skip an item that fails.

### Requirement 16: Feeding the news source

**User Story:** As a user, I want Dev News to fill itself, so that the digest is there when I open it, even offline.

#### Acceptance Criteria

1. THE Desktop SHALL keep the `SystemSourceFeed` returned by the store bootstrap and give it only to the News_Feeder.
2. WHEN the Desktop starts, THE News_Feeder SHALL fetch the News_Endpoint and feed the News_Stories into `news` in the Active_Profile through the `SystemSourceFeed`.
3. WHILE the Desktop is open, THE News_Feeder SHALL fetch the News_Endpoint and feed `news` again every 15 minutes.
4. IF the News_Endpoint can't be reached or answers with a status other than 200, and `news` in the Active_Profile is empty, THEN THE News_Feeder SHALL feed the News_Snapshot from the Bundled_Cache.
5. THE News_Feeder SHALL validate the News_Endpoint answer with a Zod schema and feed only the News_Stories that pass.

### Requirement 17: Health endpoint

**User Story:** As the person recording the video and running the pilot, I want one place that says whether the AI is reachable and what it costs today, so that I know before judges do.

#### Acceptance Criteria

1. THE Health_Endpoint SHALL accept only the `GET` method and answer any other method with the Typed_Error `method_not_allowed` and the status 405.
2. THE Health_Endpoint SHALL answer with the Primary_Model name and whether the Primary_Model is reachable, the Fallback_Model name and whether the Fallback_Model is reachable, whether the last model call of the server instance was answered by the Fallback_Model, whether Cache_Only_Mode holds, whether an API_Key is configured, AI_Requests_Today, the demo profile's count of Model_Bound_Requests in the current UTC day with the Demo_Daily_Ceiling of 150, and whether the Demo_Daily_Ceiling is reached.
3. THE Health_Endpoint SHALL check that a model is reachable with a model lookup that generates no tokens.
4. THE Health_Endpoint SHALL reuse its last reachability result for 60 seconds.
5. THE Health_Endpoint SHALL answer with no API_Key value, no IP address and no Profile id.
6. WHILE Cache_Only_Mode holds, THE Health_Endpoint SHALL report both models as not checked and make no model lookup.
7. THE Health_Endpoint SHALL read AI_Requests_Today and the demo profile's count from the same Usage_Store the Spend_Guard writes, and label both counts as counts of the server instance that answered.

### Requirement 18: Birth client

**User Story:** As a ClayOS developer, I want one browser module that asks for births, so that the shell never talks to the network directly.

#### Acceptance Criteria

1. THE Birth_Client SHALL send a Birth_Request with the request text, the Active_Profile id, and the Store_Schema read with `listCollections` for the Active_Profile.
2. THE Birth_Client SHALL validate every Birth_Endpoint answer with the Birth_Answer schema or the Typed_Error schema.
3. IF a Birth_Endpoint answer passes neither schema, THEN THE Birth_Client SHALL treat the answer as a failed call.
4. THE Birth_Client SHALL stop a call to the Birth_Endpoint that runs longer than 50 seconds and treat the call as failed.
5. WHEN a Born_Answer arrives from the Bundled_Cache, THE Birth_Client SHALL apply Stamping with the Desktop's Clock.
6. WHEN a Born_Answer's genome `id` equals the `id` of an Installed_App, THE Birth_Client SHALL append a hyphen and the lowest number from 2 upward that gives a free `id` to the species, and set the `id` to the new species followed by `-v1`.

### Requirement 19: Birth on the desktop

**User Story:** As a judge, I want to ask for an app and watch it be born in a window, so that the first wow moment happens in seconds.

#### Acceptance Criteria

1. THE Desktop SHALL use the birth handler of this spec as its default Request_Handler.
2. WHEN a Request_Event arrives, THE Desktop SHALL open a Birth_Window within 100 ms, focused, in the Forming_State, titled with a line from the I18n_Catalog.
3. WHEN a Born_Answer arrives for a Birth_Window, THE Desktop SHALL title the Birth_Window with the App_Title of the genome's species and give the genome to the GenomeRenderer one block at a time, adding one more block every 120 ms, so the blocks appear one by one through the streaming of Spec 2 Requirement 21.
4. WHEN a Born_Answer includes a New_Collection, THE Desktop SHALL call `defineCollection` for the New_Collection in the Active_Profile before the first block is rendered.
5. IF `defineCollection` rejects for a New_Collection, THEN THE Desktop SHALL close the Birth_Window, install no app, and post a Notification with the sentence of the I18n_Catalog key `genome.still-forming`.
6. WHEN a Born_Answer's genome is rendered, THE Dock SHALL show an App_Tile for the newborn after the existing App_Tiles.
7. WHEN a newborn is installed, THE Desktop SHALL save the genome in the `apps` Collection of the Active_Profile.
8. WHEN the Desktop starts, THE Desktop SHALL add every genome of the `apps` Collection that passes `parseAppGenome` to the Installed_Apps, after the Demo_Genomes.
9. WHEN a newborn is installed, THE Desktop SHALL post a Notification titled with the App_Title and a line from the I18n_Catalog, with the genome's `purpose` as the reason, or the Missing_Sentence for a partly buildable newborn, or the sentence of `genome.still-forming` for the Answer_Origin `fallback-template`, and with an Undo.
10. WHEN the user presses the Undo of a birth Notification, THE Desktop SHALL close the newborn's window, remove the newborn's App_Tile and delete the genome from the `apps` Collection.
11. IF the Birth_Client receives a Typed_Error or a failed call that the Bundled_Cache can't answer, THEN THE Desktop SHALL close the Birth_Window and post a Notification with a title and a one-sentence reason from the I18n_Catalog for that `code`.
12. WHEN the Typed_Error is `daily_cap_reached` or `cache_only`, THE Desktop SHALL say in the Notification reason that the Suggestion_Chips still give birth.
13. WHEN the Desktop starts, THE Desktop SHALL define the `apps` Collection and the `unborn` Collection in the Active_Profile.
14. WHILE a Birth_Window is in the Forming_State, THE Desktop SHALL keep the Request_Bar usable, so the user can ask for another app.

### Requirement 20: Validate registry

**User Story:** As a ClayOS developer, I want the new demo files validated like the genomes, so that a broken cache or request list is caught before it ships.

#### Acceptance Criteria

1. THE Validation_Registry SHALL map `src/demo/cache/birth/**` to the Cache_Entry schema, whose Born_Answers embed `AppGenomeSchema` and which requires a non-empty `recordedWith`, a `recordedAt` instant in ISO 8601 UTC, and an Answer_Origin of `model` or `fallback-model`.
2. THE Validation_Registry SHALL map `src/demo/cache/news-snapshot.json` to the News_Snapshot schema.
3. THE Validation_Registry SHALL map `src/demo/requests.json` to the Requests_File schema.
4. THE Validation_Registry SHALL place the new entries so that no existing path changes its assigned schema.
5. THE Requests_File schema SHALL accept exactly 30 requests with distinct Cache_Keys, each with a text of 1 to 500 characters and an expected Classification.
6. IF a file in `src/demo/cache/birth/` lacks `recordedWith` or `recordedAt`, or holds an Answer_Origin other than `model` or `fallback-model`, THEN THE Validate_Script SHALL report a failure and name the file.

### Requirement 21: Birth check script

**User Story:** As the person tuning the birth prompt, I want one command that sends 30 varied requests and scores the answers, so that I know whether births are good enough before the demo.

#### Acceptance Criteria

1. THE Build_Scaffold SHALL define the npm script `birth-check` that runs the Birth_Check_Script with `tsx`.
2. IF the API_Key is empty or unset, THEN THE Birth_Check_Script SHALL print a message naming `ANTHROPIC_API_KEY` without printing any value, and exit with a non-zero status before sending any request.
3. WHEN the Birth_Check_Script runs, THE Birth_Check_Script SHALL send each request of the Requests_File to the Birth_Endpoint handler in-process with the Anthropic_Adapter, skipping the Response_Cache, the Rate_Limiter and the daily caps.
4. WHEN every request is answered, THE Birth_Check_Script SHALL print how many answers were buildable, partly buildable and not yet, how many used the Answer_Origin `fallback-template`, whether every Born_Answer's genome passed `parseAppGenome`, and how many answers matched the expected Classification.
5. IF fewer than 90% of the answers both validated and matched the expected Classification, THEN THE Birth_Check_Script SHALL exit with a non-zero status after printing the report.
6. THE Build_Scaffold SHALL keep the Birth_Check_Script out of `npm test`, so tests never need the API_Key.

### Requirement 22: Record cache script

**User Story:** As the person preparing the demo, I want the cached births recorded from the real model, so that the demo path shows what ClayOS actually grows and never a hand-written answer.

#### Acceptance Criteria

1. THE Build_Scaffold SHALL define the npm script `record-cache` that runs the Record_Cache_Script with `tsx`.
2. IF the API_Key is empty or unset, THEN THE Record_Cache_Script SHALL print a message naming `ANTHROPIC_API_KEY` without printing any value, and exit with a non-zero status before sending any request or writing any file.
3. WHEN the Record_Cache_Script runs, THE Record_Cache_Script SHALL send each Demo_Path_Request once to the Birth_Pipeline in-process with the Anthropic_Adapter and the Demo_Store_Schema, skipping the Response_Cache, the Rate_Limiter, the daily caps and the Demo_Daily_Ceiling.
4. WHEN the Birth_Pipeline answers a Demo_Path_Request with a Born_Answer whose Answer_Origin is `model` or `fallback-model`, THE Record_Cache_Script SHALL write the Cache_Entry for that request to `src/demo/cache/birth/` with the request text, the Born_Answer, `recordedWith` set to the name of the model the AiProvider reported, and `recordedAt` set to the Clock's current instant in ISO 8601 UTC.
5. THE Record_Cache_Script SHALL write a Cache_Entry only after the Cache_Entry passes the Cache_Entry schema of Requirement 20.1.
6. IF the Birth_Pipeline answers a Demo_Path_Request with a Not_Yet_Answer or with the Answer_Origin `fallback-template`, THEN THE Record_Cache_Script SHALL leave that request's existing Cache_Entry file unchanged and name the request in the report.
7. WHEN every Demo_Path_Request is answered, THE Record_Cache_Script SHALL print, for each request, the Classification, the model that answered, and whether the Cache_Entry was written.
8. IF any Demo_Path_Request ended without a written Cache_Entry, THEN THE Record_Cache_Script SHALL exit with a non-zero status after printing the report.
9. THE Build_Scaffold SHALL keep the Record_Cache_Script out of `npm test`, so tests never need the API_Key.

### Requirement 23: Rendering mode and build

**User Story:** As the person deploying by hand later, I want the API routes to run on demand while the OS pages stay static, so that the site is cheap to host and the endpoints work on Vercel.

#### Acceptance Criteria

1. THE Birth_Endpoint, the News_Endpoint and the Health_Endpoint SHALL each set `prerender` to `false`, so they run on demand through the Vercel adapter.
2. THE `/os` and `/os/kit` pages SHALL stay prerendered at build time.
3. WHEN `npm run build` runs, THE Build_Scaffold SHALL produce the Vercel output with the three endpoints as server functions and the `/os` and `/os/kit` pages as static files.
4. THE Build_Scaffold SHALL list `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_FALLBACK_MODEL` and `CLAYOS_CACHE_ONLY` in `.env.example` with no secret values.

### Requirement 24: Strings and voice

**User Story:** As a user, I want births and refusals to sound like ClayOS, so that the system stays calm and honest whatever happens.

#### Acceptance Criteria

1. THE Desktop SHALL take every user-facing string of this spec that is not App_Content from the I18n_Catalog.
2. THE Desktop SHALL show Missing_Sentences, Explanation_Sentences, Needs_Sentences and Closest_Requests as plain text, never as markup.
3. THE I18n_Catalog SHALL hold, for each Typed_Error `code` the Desktop can receive, a title of a few words and a reason of one sentence in the voice of `.kiro/steering/voice.md`.
4. THE I18n_Catalog SHALL hold the not-yet title "I can't grow that one yet" and the unborn-species line "I saved your idea as an unborn species.".

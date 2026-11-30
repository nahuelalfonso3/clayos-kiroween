# Requirements Document

## Introduction

This feature (Spec 4) makes ClayOS apps evolve. Every Kit_Event is turned into Tasks stored per genome; each genome gets a Fitness_Score computed with the formula of `.kiro/steering/genome-format.md`; `POST /api/mutate` asks Claude for exactly one Mutation_Operator on a genome; the candidate competes with the incumbent in a Trial; the fitter survives and the other becomes a Fossil with its reason; apps with no use go extinct and any Fossil can be revived. A "Mutate now" control on every App_Window runs a Live_Trial a judge can finish in under a minute. The Evolution_Lab replaces the Spec 2 placeholder window with the family tree, the Specimen_Card, the Fossil_Record and the unborn species, following `.kiro/steering/design-language.md` and the approved mockup `docs/design/evolution-lab.png`. The top bar gains the Time_Recovered_Counter.

It builds on Spec 1 (`.kiro/specs/clayos-foundation/`), Spec 2 (`.kiro/specs/clayos-desktop/`) and Spec 3 (`.kiro/specs/clayos-birth/`) and reuses their names instead of redefining them: `parseAppGenome`, `AppGenomeSchema`, `KIT_TYPES`, the `DataStore` and its Collections and Profiles, `DEMO_PROFILE_ID`, `Clock` and `Random`, the Validation_Registry and the Validate_Script from Spec 1; the Desktop, Kit_Event, Kit_Event_Sink, GenomeRenderer, Window_Manager, Focused_Window, App_Window, Placeholder_Window, Title_Bar, Generation_Label, Survival_Reason, Dock, App_Tile, Evolution_Lab_Tile, Fossil_Record_Tile, Installed_Apps, App_Title, Notification, Notification_Center, Top_Bar, Theme_Applier, Reduced_Motion, App_Content and the I18n_Catalog from Spec 2; and the AiProvider, Anthropic_Adapter, Fake_AiProvider, Provider_Failure, Primary_Model, Fallback_Model, Answer_Origin, Typed_Error, Size_Cap rules, Rate_Limiter, Spend_Guard, Usage_Store, Cache_Only_Mode, Demo_Daily_Ceiling, Model_Bound_Request, Response_Cache, Record_Cache_Script, Bindable_Genome, Store_Schema, Internal_Collections, Unborn_Species and the `apps` and `unborn` Collections from Spec 3.

Scope boundaries:

- In scope: the Fitness_Recorder that replaces the no-op Kit_Event_Sink; the Fitness_Formula and its Fitness_Config; the seven Mutation_Operators applied by the pure Evolution_Engine in `src/core/evolution/`; `POST /api/mutate` with the same guards as `/api/birth`; the Mutation_Cache for the nine Demo_Path_Genomes (the three Demo_Genomes and the six genomes of the birth Response_Cache), recorded from the real model by extending `npm run record-cache`; the four Trial_Modes (real use, pilot, live and compressed); "Mutate now", Mitosis and the Live_Trial with the Early_Result_Card; Selection with its Survival_Sentence; Extinction, Fossils, Revival and Revert; the Lineage_Graph with support for two parents; the Evolution_Lab (family tree, Specimen_Card with Lock a gene and Revert, Dividing_Panel, Fossil_Record, Unborn_Species_List); the Time_Recovered_Counter; the Validation_Registry entry for the Mutation_Cache; the review by the mutation-critic agent before the Mutation_Operators and the Fitness_Formula are implemented.
- Out of scope (later specs): creating hybrids (extra 16; the Lineage_Graph and the Specimen_Card only need to accept two parents); the time slider UI (Spec 6; this spec only provides the Compressed_Mode the engine needs); `npm run simulate-week` and the Simulated_Week (Spec 7; this spec only keeps the engine runnable headless); the user-facing Focused / Free setting (Spec 6; this spec only plumbs a `mode` parameter, default `focused`, through the Fitness_Score and the Selection decision, with Free ignoring duration); environments and Visual DNA (the Specimen_Card shows the genome's `environments` as its habitat); the Start your own screen and its pilot toggle (this spec stores the Pilot_Mode setting and reads it); AI-written `custom` pieces; `es.json`.

Correctness properties: this spec has exactly seven, at Requirements 6.9 (every mutation result is valid or discarded), 6.10 (no accepted mutation touches a locked path), 11.5 (the lower score survives, ties keep the incumbent), 11.6 (a faster version with more regret can lose), 15.6 (the lineage is acyclic and every parent exists), 14.7 (extinction never deletes) and 18.5 (time recovered is never negative and never grows without a selection). Every other acceptance criterion is checked by a few example tests per surface or by review. Every test uses the Fake_AiProvider and fixture Mutation_Cache_Entries: no test calls the Anthropic API or reads the recorded files in `src/demo/cache/mutate/`.

Decisions taken where the inputs leave a gap (open to change on review):

- The model never edits a genome directly. It returns a Mutation_Proposal (one operator and its arguments), and the Evolution_Engine applies the operator to the Incumbent. This is what makes "exactly one operator" checkable and Properties 1 and 2 well defined.
- A genome `id` is `<species>-v<Version_Number>` (confirmed on review; `genome-format.md` and `structure.md` now say so), where the Version_Number counts every specimen of the species in the Profile, while `gen` is the parent's `gen` plus 1. The mockup shows this: "v4 · Weekly glance" is "Gen 3". The two numbers differ once a revert or a lost trial has happened; using `gen` in the id would give two specimens the same id.
- A Nickname ("Quick log") and a Latin_Name ("Pecunia celeris") live in the Specimen record, not in the genome, because the genome format rejects unknown fields. The model writes the Nickname with each mutation; the Latin_Name comes from a deterministic function, so it never depends on the network.
- Undo rate, reopen rate and search rate are each the share of Tasks with at least one undo, reopen or search, and the abandon rate is the share of abandoned Tasks, so every rate lies between 0 and 1. Durations enter the formula in seconds.
- Real use proposes a mutation after 20 Tasks with the Incumbent since it became the Incumbent; pilot mode after 5 (from `genome-format.md`). The Extinction_Window is 14 days in real use, 3 days in pilot mode and 2 simulated days in Compressed_Mode. Compressed_Mode uses the pilot task counts with a trial limit of 1 simulated day, so a Simulated_Week can hold several generations and one extinction. All of these live in the Fitness_Config.
- When a Trial_Window ends and either version has no Task, the Incumbent survives, as with a tie, and the reason is `untested` even when a real-use day limit also left fewer than 5 Tasks (`untested` wins over `too-few`). In `real-use`, a Trial that ends by the 7-day limit needs at least 5 Tasks for each version to be decided; otherwise the Incumbent stays too.
- Fitness takes a mode, `focused` (default) or `free`. Free ignores duration and measures steps, abandons and regret. This spec only plumbs the parameter through the Fitness_Score and the Selection decision; the user-facing Focused / Free setting arrives in Spec 6.
- Time recovered counts only Selections the Candidate wins, with the Fossil being the replaced Incumbent, because only then did evolution save the user time (the critic's review of the first design rejected counting the others). Each survivor Task counts once: a survivor's credit interval ends only at the next Selection of the species whose survivor differs, or when the survivor is reverted or goes extinct. A Selection that keeps the same survivor (an Incumbent win, a `too-few` result or a free-mode Selection) does not cut it. Tasks inside Trial windows (before the Selection) are deliberately not counted, so the estimate is conservative.
- The UI says "steps", not "taps", because a step also counts keystroke bursts and scrolls (`genome-format.md`); the voice examples already say "2 steps instead of 5".
- "Let it compete" keeps a running Trial and folds the Dividing_Panel to one line; "Stop the mutation" ends the Trial with the Candidate as a Fossil. A background Trial starts on its own and posts a Notification whose Undo stops it.
- A background mutation that fails is dropped silently, as `genome-format.md` says. A "Mutate now" that yields no mutation posts a Notification, because the user pressed a button and deserves an answer.
- The Mutation_Cache is keyed by the Incumbent's content (blocks and end), not its id, and holds the Mutation_Proposal rather than a finished genome. A cached proposal is served only when the Evolution_Engine accepts it on the actual Incumbent, so a gene the judge locked is still respected.
- The Mutation_Cache covers every app a judge can have on the demo path without the network: the three Demo_Genomes and the six genomes born from the Response_Cache (the three demo requests and the three Suggestion_Chips of Spec 3). Because the Genome_Content_Key ignores ids, dates and requests, a cached birth still matches its entry after Stamping and after the Birth_Client renames a colliding species (`7-minute-workout-2`). Two of the nine genomes with the same Genome_Content_Key share one entry. The cache answers the first "Mutate now" on each of these apps; once a Candidate survives, the new Incumbent has different content and its next mutation needs the model.
- Mutations share the per-IP Rate_Limiter and, in the demo profile, the Demo_Daily_Ceiling with births. A "Start your own" Profile counts births and mutations against separate daily caps (10 and 20).

## Glossary

- **Evolution_Engine**: the pure TypeScript modules under `src/core/evolution/` that record Tasks, compute fitness, apply Mutation_Proposals, run Trials and Selections, decide Extinctions, revive Fossils, keep the Lineage_Graph and compute Time_Recovered. It imports no React, no DOM, no `fetch`, nothing from `src/shell/`, `src/kit/`, `src/ai/` or `src/pages/`, and reads time and randomness only from an injected Clock and Random.
- **Evolution_State**: the data the Evolution_Engine works on for one Profile: the Population, the Task_Records, the Selections, the running Trials and the Pilot_Mode setting.
- **Fitness_Recorder**: the shell module that replaces the Spec 2 no-op Kit_Event_Sink. It passes each Kit_Event and each App_Window_Event to the Evolution_Engine and saves the resulting Task_Records.
- **App_Window_Event**: an event the Desktop sends to the Fitness_Recorder when an App_Window opens or closes, carrying the genome `id`, the species and the Clock instant.
- **Task**: one use of one genome, from its start to its end, as defined in `genome-format.md`: it starts with a `taskStarted` Kit_Event and ends with `taskFinished` or `abandoned`.
- **Task_Record**: what is stored for one ended Task: the genome `id`, the species, the start instant, the duration in milliseconds, the number of steps, whether the Task was finished or abandoned, the number of undos, whether it was Reopened, whether it held a search, and the Trial it belonged to, if any.
- **Task_Idle_Limit**: 10 minutes. A Task with no Kit_Event for that long ends as abandoned at the instant of its last Kit_Event.
- **Reopen**: an App_Window of a species opening within 2 minutes after an App_Window of the same species closed, which marks the last ended Task of the closed genome as Reopened.
- **Regret_Signal**: an undo, a Reopen or a search, the three signals `genome-format.md` counts as penalties.
- **Fitness_Summary**: the aggregated numbers of a set of Task_Records: the Task count, the median duration in seconds, the median steps, the abandon rate, the undo rate, the reopen rate and the search rate. It holds no event, no record and no text.
- **Fitness_Formula**: `median(duration) + stepWeight × median(steps) + abandonPenalty × abandonRate + regretPenalty × (undoRate + reopenRate + searchRate)`, exactly as in `genome-format.md`, with duration in seconds and each rate between 0 and 1. This is the `focused` Fitness_Mode. In the `free` Fitness_Mode the `median(duration)` term is left out.
- **Fitness_Score**: the value of the Fitness_Formula for a Fitness_Summary with at least one Task. Lower is better.
- **Fitness_Config**: the one file `src/core/evolution/fitness-config.ts` that holds `stepWeight`, `abandonPenalty`, `regretPenalty`, the Trial_Window of each Trial_Mode, the mutation thresholds, the Extinction_Windows, the Task_Idle_Limit and the Reopen interval.
- **Mutation_Operator**: one of the seven operators of `genome-format.md`: `addBlock`, `removeBlock`, `moveBlock`, `changeProp`, `swapType`, `mergeBlocks` and `splitBlock`.
- **Mutation_Proposal**: one Mutation_Operator with its arguments, a Hypothesis and a Nickname, as the model returns it.
- **Hypothesis**: one sentence of at most 200 characters with no line break, saying what the mutation should improve for the user.
- **Nickname**: a short name for a version, at most 24 characters, such as "Quick log". The first version of a species has the Nickname from the I18n_Catalog key `evolution.first-nickname` ("First draft").
- **Incumbent**: the living genome of a species that the Dock opens. Each living species has exactly one.
- **Candidate**: the genome produced by an accepted Mutation_Proposal, competing with the Incumbent in a Trial.
- **Locked_Path**: an entry of a genome's `locked` list, a dot path into the genome in which a block is named by its `id` (`blocks.log.props.fields`).
- **Touches**: a Candidate Touches a Locked_Path of the Incumbent when the value at that path, or at any path under it, differs between the Incumbent and the Candidate, or exists in only one of them. A Candidate also Touches the locks when the relative order of the blocks named by the Locked_Paths differs between the Incumbent and the Candidate, so a lock pins content and order. Moving unlocked blocks around the locked ones is not a Touch.
- **Viable_Candidate**: a genome that passes `parseAppGenome`, is a Bindable_Genome for the given Store_Schema with no New_Collection, has pairwise distinct block ids, Touches no Locked_Path of the Incumbent, keeps every `reads` and `writes` binding of the Incumbent (reported as `lost-binding`, before `touches-lock` when both apply; so a merged block carries the union of the pair's bindings and no mutation drops the only writer of a collection), adds no new `custom` block while preserving the `custom` blocks the Incumbent already has, keeps the Incumbent's `locked` list, `species`, `purpose`, `request`, `environments` and `end`, and differs from the Incumbent only in the way the Mutation_Proposal's one Mutation_Operator describes.
- **Mutation_Application**: the Evolution_Engine function that applies a Mutation_Proposal to an Incumbent and returns either a Viable_Candidate with Mutation_Stamping applied, or `discarded` with the reason.
- **Mutation_Stamping**: setting the fields of a Candidate that the model never chooses: `format` to 1, `id` to `<species>-v<Version_Number>`, `gen` to the Incumbent's `gen` plus 1, `parents` to the Incumbent's `id` alone, `born` to the Clock's current instant, `hypothesis` to the proposal's Hypothesis, and every other top-level field copied from the Incumbent.
- **Version_Number**: one more than the highest version number among the specimens of the species in the Profile, 1 for the first.
- **Mutation_Endpoint**: the route `POST /api/mutate` in `src/pages/api/mutate.ts`.
- **Mutation_Request**: the JSON body of a call to the Mutation_Endpoint: `profileId`, `genome` (the Incumbent), `fitness` (the Incumbent's Fitness_Summary), `collections` (the Store_Schema) and `nextVersion` (the Version_Number the Candidate will take).
- **Mutation_Pipeline**: the server module that turns a validated Mutation_Request into a Mutation_Answer: it builds the Mutation_Prompt, calls the AiProvider, validates through Mutation_Application, repairs once, and falls back to the Mutation_Cache.
- **Mutation_Prompt**: the prompt the Mutation_Pipeline sends: a Fixed_Prompt (the instructions, the seven Mutation_Operators with their arguments, the kit pieces with their props, and the Fitness_Formula explained in words) followed by a Request_Context holding only the Incumbent, its Fitness_Summary and the Store_Schema.
- **Mutation_Answer**: the body the Mutation_Endpoint returns for a request it answers: either a Mutated_Answer or a No_Mutation_Answer.
- **Mutated_Answer**: a Mutation_Answer with the Mutation_Operator, the Candidate, the Hypothesis, the Nickname and an Answer_Origin of `model`, `fallback-model` or `cache`.
- **No_Mutation_Answer**: a Mutation_Answer with no Candidate, meaning no Viable_Candidate was found.
- **Mutation_Client**: the browser module in `src/ai/` that calls the Mutation_Endpoint and is the only browser code that does.
- **Genome_Content_Key**: a key computed from a genome's `blocks` and `end` only, so two genomes with the same content and different ids, dates or requests share it.
- **Mutation_Cache**: the cached Mutation_Proposals in `src/demo/cache/mutate/`, one JSON file per Mutation_Cache_Entry and one Mutation_Cache_Entry per distinct Genome_Content_Key of the Demo_Path_Genomes, all written by the Record_Cache_Script.
- **Mutation_Cache_Entry**: one Mutation_Cache file: the Genome_Content_Key it answers, the genome `id` it was recorded for, the Mutation_Proposal, `recordedWith` (the model that answered) and `recordedAt` (the instant of recording, ISO 8601 UTC).
- **Demo_Path_Genomes**: the nine genomes a judge can have on the demo path without the network: the three Demo_Genomes, and the genome of the Cache_Entry of each of the six Demo_Path_Requests ("a 7-minute workout", "track what I spend", "tech news without the feed" and the three Suggestion_Chip texts), with Stamping applied. Demo_Path_Genomes that share a Genome_Content_Key count as one.
- **Recording_Store_Schema**: the Store_Schema the Record_Cache_Script mutates a Demo_Path_Genome with: the Demo_Store_Schema, plus the New_Collection of the genome's Cache_Entry when the Born_Answer holds one.
- **Mutation_Source**: the interface through which the Evolution_Engine's callers obtain Mutation_Proposals. The Desktop's implementation uses the Mutation_Client; tests and the later simulate-week script inject their own.
- **Trial**: the competition between an Incumbent and one Candidate of the same species, from the Candidate's acceptance until Selection or a stop.
- **Trial_Mode**: how a Trial is judged: `real-use`, `pilot`, `live` or `compressed`.
- **Trial_Window**: when a Trial ends: in `real-use`, when both versions have 20 Tasks, or 7 days have passed since the Trial started (then the Selection needs at least 5 Tasks for each version, otherwise the Incumbent stays); in `pilot`, when both versions have 5 Tasks; in `live`, when both versions have 3 Tasks; in `compressed`, when both versions have 5 Tasks or 1 day of the injected Clock has passed.
- **Pilot_Mode**: a per-Profile setting, off by default, under which background Trials use the `pilot` Trial_Mode instead of `real-use`.
- **Compressed_Mode**: the `compressed` Trial_Mode, used when the Evolution_Engine runs headless on a scripted Clock to replay simulated use.
- **Turn**: the version a Trial gives the next Task to: the one with fewer Tasks in the Trial, and the Candidate when both have the same number.
- **Live_Trial**: a Trial in the `live` Trial_Mode, started by "Mutate now", in which both versions are shown side by side and used in alternating Turns.
- **Mitosis**: the animation in which an App_Window's outline pinches into two cells and the Candidate's window slides beside the Incumbent's.
- **Selection**: the decision at the end of a Trial: the version with the lower Fitness_Score survives as the Incumbent and the other becomes a Fossil; ties keep the Incumbent. A Selection record holds both genome ids, both Fitness_Summaries, the Trial_Mode, the Fitness_Mode, the instant and the Survival_Sentence.
- **Survival_Sentence**: the one human sentence a Selection produces, built from the two Fitness_Summaries with words from the I18n_Catalog ("This version survived: 2 steps instead of 5.").
- **Early_Result_Card**: the card a Live_Trial ends with: both versions' median time, median steps and Regret_Signal counts, the Survival_Sentence and the label "Early result (3 tasks each)".
- **Population**: every Specimen of a Profile.
- **Specimen**: one genome version in the Population with its Specimen_Status, Specimen_Number, Nickname, Version_Number, the instant it entered the Population, and, for a Fossil, its Cause_Of_Death and the instant it died.
- **Specimen_Status**: `alive` (an Incumbent), `on trial` (a Candidate), `fossil` (lost a Selection, was stopped, or was replaced by a Revival) or `extinct` (died in an Extinction).
- **Living_Specimen**: a Specimen whose Specimen_Status is `alive` or `on trial`.
- **Fossil**: a Specimen whose Specimen_Status is `fossil` or `extinct`. A Fossil keeps its genome, its place in the Lineage_Graph and its Cause_Of_Death.
- **Specimen_Number**: a number given to each Specimen when it enters the Population, one more than the highest in the Profile, never reused, shown with four digits ("Nº 0042").
- **Cause_Of_Death**: one sentence, built with words from the I18n_Catalog, saying why a Specimen became a Fossil.
- **Extinction**: a species' Living_Specimens becoming `extinct` Fossils because the species had no Task during its Extinction_Window.
- **Extinction_Window**: the period without Tasks after which a species goes extinct, counted from the later of its last Task's end and the instant its Incumbent entered the Population: 14 days in `real-use`, 3 days under Pilot_Mode and 2 days in Compressed_Mode.
- **Revival**: turning a Fossil back into the Incumbent of its species.
- **Revert**: the Revival of the Incumbent's parent from the Specimen_Card.
- **Lineage_Graph**: the directed graph whose nodes are the genome ids of the Population and whose edges go from each id in a genome's `parents` to that genome. A node has zero, one or two parents.
- **Family**: the Specimens of one species and their Lineage_Graph.
- **Evolution_Lab**: the window that replaces the Spec 2 Evolution lab Placeholder_Window, showing one Family at a time and the Fossil_Record and Unborn_Species_List.
- **Family_Tree**: the drawing of a Family's Lineage_Graph in the Evolution_Lab.
- **Specimen_Card**: the card in the Evolution_Lab that describes the selected Specimen.
- **Dividing_Panel**: the panel in the Evolution_Lab that describes a running Trial of the shown Family.
- **Fossil_Record**: the section of the Evolution_Lab that lists every Fossil of the Active_Profile.
- **Unborn_Species_List**: the section of the Evolution_Lab that lists the records of the `unborn` Collection.
- **Latin_Name**: a two-word Latin-style name for a Specimen, such as "Pecunia celeris", produced by a deterministic function of the species and the Version_Number.
- **Time_Recovered**: the estimate of `genome-format.md`, counting only Selections the Candidate wins: for each, `(median duration of the Fossil, the replaced Incumbent − median duration of the survivor) × number of finished Tasks with the survivor since the Selection and before the survivor's credit interval ends`, with each Selection's term at least 0, summed over the Selections of the Profile. The interval ends at the next Selection of the same species whose survivor differs, or at the instant the survivor is reverted or goes extinct; a Selection that keeps the same survivor does not end it. Tasks inside the Trial window (before the Selection) are deliberately not counted. Selections decided in the `free` Fitness_Mode add nothing, and cut an interval only when their survivor differs, like any other Selection.
- **Weekly_Time_Recovered**: Time_Recovered counting only the survivor Tasks that started in the Monday-to-Sunday local week holding the Clock's current day.
- **Time_Recovered_Counter**: the label in the Top_Bar that shows the Weekly_Time_Recovered as an estimate.
- **Mutation_Critic_Review**: the review of the Mutation_Operators and the Fitness_Formula by the `mutation-critic` agent in `.kiro/agents/mutation-critic.md`, recorded in `.kiro/specs/clayos-evolution/critic-review.md`.
- **Simulated_Week**: the week of simulated use that a later spec produces by running the Evolution_Engine headless in Compressed_Mode.
- **Demo_Genomes**, **Desktop**, **GenomeRenderer**, **Window_Manager**, **Focused_Window**, **Work_Area**, **Dock**, **App_Window**, **App_Tile**, **Kit_Event**, **Kit_Event_Sink**, **Request_Event**, **Request_Handler**, **Suggestion_Chip**, **Reduced_Motion**, **Visual_Genome**, **App_Content**, **I18n_Catalog**: as defined in Spec 2.
- **AiProvider**, **Anthropic_Adapter**, **Fake_AiProvider**, **Fixed_Prompt**, **Request_Context**, **Birth_Endpoint**, **Birth_Client**, **Birth_Window**, **Forming_State**, **Health_Endpoint**, **AI_Requests_Today**, **Spend_Guard**, **Rate_Limiter**, **Usage_Store**, **Model_Bound_Request**, **Demo_Daily_Ceiling**, **Cache_Only_Mode**, **Typed_Error**, **Size_Cap**, **Answer_Origin**, **Response_Cache**, **Cache_Entry**, **Born_Answer**, **Demo_Path_Requests**, **Stamping**, **Bundled_Cache**, **Record_Cache_Script**, **Demo_Store_Schema**, **Store_Schema**, **Bindable_Genome**, **New_Collection**, **Unborn_Species**, **Needs_Sentence**, **Closest_Request**, **Internal_Collections**: as defined in Spec 3, with the Internal_Collections extended by Requirement 3. In the Mutation_Prompt, the Fixed_Prompt and the Request_Context are the mutation's own, built the same way.
- **App_Genome**, **Collection**, **Profile**, **Validation_Registry**, **Validate_Script**: as defined in Spec 1.

## Requirements

### Requirement 1: Mutation-critic review before implementation

**User Story:** As the ClayOS team, I want the operators and the fitness formula reviewed by the immune system before they are built, so that a mutation that only hides information never gets a path to survive.

#### Acceptance Criteria

1. WHEN the Mutation_Operators and the Fitness_Formula are designed and before either is implemented, THE Mutation_Critic_Review SHALL review each of the seven Mutation_Operators, the Viable_Candidate rules, the Fitness_Formula, the Fitness_Config values and the Time_Recovered formula against `.kiro/steering/genome-format.md`.
2. THE Mutation_Critic_Review SHALL record in `.kiro/specs/clayos-evolution/critic-review.md` a verdict of ACCEPT, REJECT or REVISE with one line of reasoning for each reviewed item.
3. IF the Mutation_Critic_Review gives a REJECT or REVISE verdict for an item, THEN THE Evolution_Engine SHALL implement that item only after the design is revised and the Mutation_Critic_Review records ACCEPT for it.

### Requirement 2: A pure, deterministic engine

**User Story:** As a ClayOS developer, I want the evolution engine framework-free and deterministic, so that the time slider can replay it, simulate-week can run it headless and the future native ClayOS can keep it.

#### Acceptance Criteria

1. THE Evolution_Engine SHALL live under `src/core/evolution/` and contain no import of React, no import from `src/shell/`, `src/kit/`, `src/ai/` or `src/pages/`, and no DOM, `fetch` or browser storage access.
2. THE Evolution_Engine SHALL read time only through an injected Clock and randomness only through an injected Random.
3. THE Evolution_Engine SHALL obtain Mutation_Proposals only through an injected Mutation_Source.
4. THE Evolution_Engine SHALL take an Evolution_State and an input event or instant, and return the next Evolution_State, without writing to a DataStore.
5. WHEN the Evolution_Engine is run twice from the same Evolution_State with the same Clock instants, the same Random seed and the same Mutation_Source answers, THE Evolution_Engine SHALL produce the same Evolution_State both times.
6. THE Evolution_Engine SHALL run in Node with no browser globals, so a script can drive it headless on a scripted Clock.

### Requirement 3: Evolution data on the device

**User Story:** As a user, I want everything evolution learns to stay on my device, so that my use is never sent anywhere.

#### Acceptance Criteria

1. WHEN the Desktop starts, THE Desktop SHALL define the Collections `specimens`, `tasks` and `selections` in the Active_Profile.
2. THE Internal_Collections SHALL consist of `apps`, `unborn`, `specimens`, `tasks` and `selections`, so a Bindable_Genome can never read or write the three new Collections and the Birth_Client and the Mutation_Client never send them to a model.
3. THE Fitness_Recorder SHALL save each Task_Record in the `tasks` Collection, each Specimen in the `specimens` Collection and each Selection in the `selections` Collection of the Active_Profile.
4. WHEN the Desktop starts, THE Desktop SHALL load the Evolution_State of the Active_Profile from the `specimens`, `tasks` and `selections` Collections.
5. WHEN the Desktop starts, THE Desktop SHALL add to the Population, as an `alive` Specimen with the Nickname of `evolution.first-nickname`, every Installed_App whose genome `id` has no Specimen.
6. WHEN a born app is installed (Spec 3 Requirement 19.7), THE Desktop SHALL add the newborn to the Population as an `alive` Specimen.
7. WHEN the user presses the Undo of a birth Notification (Spec 3 Requirement 19.10), THE Desktop SHALL remove the newborn's Specimen and its Task_Records. This is the only case in which a Specimen is deleted; Fossils are never deleted otherwise.
8. THE Dock SHALL show one App_Tile per species that has an Incumbent, opening that Incumbent, in the order of the Installed_Apps.

### Requirement 4: Recording tasks from kit events

**User Story:** As the evolution engine, I want every use of a genome measured the same way, so that two versions can be compared on what they cost the user.

#### Acceptance Criteria

1. THE Desktop SHALL give the GenomeRenderer the Fitness_Recorder as its Kit_Event_Sink, in place of the Spec 2 no-op sink.
2. THE Desktop SHALL send the Fitness_Recorder an App_Window_Event each time an App_Window opens or closes.
3. WHEN a `taskStarted` Kit_Event arrives for a genome with no open Task, THE Evolution_Engine SHALL open a Task for that genome at the event's instant.
4. WHILE a Task is open for a genome, WHEN a `step` Kit_Event arrives for that genome, THE Evolution_Engine SHALL add one step to the Task.
5. WHILE a Task is open for a genome, WHEN an `undo` Kit_Event arrives for that genome, THE Evolution_Engine SHALL add one undo to the Task.
6. WHILE a Task is open for a genome, WHEN a `search` Kit_Event arrives for that genome, THE Evolution_Engine SHALL mark the Task as holding a search.
7. WHEN a `taskFinished` Kit_Event arrives for a genome with an open Task, THE Evolution_Engine SHALL end the Task as finished, with the duration from the Task's start to the event's instant.
8. WHEN an `abandoned` Kit_Event arrives for a genome with an open Task, THE Evolution_Engine SHALL end the Task as abandoned, with the duration from the Task's start to the event's instant.
9. IF a Task has received no Kit_Event for the Task_Idle_Limit, THEN THE Evolution_Engine SHALL end the Task as abandoned at the instant of its last Kit_Event.
10. WHEN an App_Window of a species opens within 2 minutes after an App_Window of the same species closed, THE Evolution_Engine SHALL mark the last ended Task of the closed window's genome as Reopened.
11. WHILE no Task is open for a genome, THE Evolution_Engine SHALL ignore `step`, `undo`, `search`, `taskFinished` and `abandoned` Kit_Events for that genome.
12. WHILE a Trial runs for a species, THE Evolution_Engine SHALL tag each Task of either version with that Trial.

### Requirement 5: Fitness formula

**User Story:** As a user, I want the version that gets me out faster to win only when it doesn't make me redo or hunt for things, so that evolution never trades my needs for speed.

#### Acceptance Criteria

1. WHEN the Evolution_Engine summarizes a set of Task_Records, THE Evolution_Engine SHALL produce a Fitness_Summary with the Task count, the median duration in seconds, the median steps, the share of abandoned Tasks, the share of Tasks with at least one undo, the share of Reopened Tasks and the share of Tasks holding a search.
2. WHEN a Fitness_Summary holds at least one Task, THE Evolution_Engine SHALL compute its Fitness_Score with the Fitness_Formula, exactly as written in `.kiro/steering/genome-format.md`.
3. THE Evolution_Engine SHALL read `stepWeight`, `abandonPenalty` and `regretPenalty` only from the Fitness_Config.
4. THE Fitness_Config SHALL be the only file that holds the fitness constants, the Trial_Windows, the mutation thresholds, the Extinction_Windows, the Task_Idle_Limit and the Reopen interval.
5. WHEN a Fitness_Summary holds no Task, THE Evolution_Engine SHALL give it no Fitness_Score.
6. THE Evolution_Engine SHALL compute the median of an even number of values as the mean of the two middle values.
7. THE Fitness_Score and the Selection decision SHALL take a `mode` of `focused` or `free`, default `focused`; WHERE the mode is `free`, THE Evolution_Engine SHALL leave the median duration out of the Fitness_Score and measure only steps, abandons and Regret_Signals.

### Requirement 6: Mutation operators and application

**User Story:** As a ClayOS developer, I want each mutation to be one small, checked change applied by the engine, so that the AI writes genomes, never breaks one, and never touches what the user locked.

#### Acceptance Criteria

1. THE Mutation_Application SHALL support exactly the seven Mutation_Operators `addBlock`, `removeBlock`, `moveBlock`, `changeProp`, `swapType`, `mergeBlocks` and `splitBlock`, and apply exactly one per Mutation_Proposal.
2. WHEN the Mutation_Application applies `addBlock`, THE Mutation_Application SHALL insert the proposal's new block at the proposal's position and leave every other block unchanged.
3. WHEN the Mutation_Application applies `removeBlock`, THE Mutation_Application SHALL remove the named block and leave every other block unchanged.
4. WHEN the Mutation_Application applies `moveBlock`, THE Mutation_Application SHALL move the named block to the proposal's position and leave every block's content unchanged.
5. WHEN the Mutation_Application applies `changeProp`, THE Mutation_Application SHALL set one named key of the named block's `props` to the proposal's value, or delete that key when the proposal gives no value, and leave everything else unchanged.
6. WHEN the Mutation_Application applies `swapType`, THE Mutation_Application SHALL replace the named block's `type` with another of the eight kit pieces and its `props` with the proposal's props, keeping the block's `id`, `reads` and `writes`.
7. WHEN the Mutation_Application applies `mergeBlocks`, THE Mutation_Application SHALL replace two named blocks with the proposal's one block at the position of the first of the two.
8. WHEN the Mutation_Application applies `splitBlock`, THE Mutation_Application SHALL replace one named block with the proposal's two blocks at that block's position.
9. FOR ALL valid App_Genomes, Store_Schemas and Mutation_Proposals of any Mutation_Operator with any arguments, THE Mutation_Application SHALL return either a Candidate that passes `parseAppGenome` and is a Viable_Candidate, or `discarded` (property).
10. FOR ALL valid App_Genomes with any `locked` list and all Mutation_Proposals, THE Mutation_Application SHALL return no Candidate that Touches a Locked_Path of the Incumbent (property).
11. IF a Mutation_Proposal names a block id absent from the Incumbent, a position outside the block list, a newly added `custom` type (a `custom` block the Incumbent already has is preserved), a block count outside 1 to 12, or a result that is not a Viable_Candidate (including one that reorders locked blocks, drops the only writer of a collection or a `reads` binding, or merges blocks without carrying the union of their `reads` and `writes`), THEN THE Mutation_Application SHALL return `discarded` with the reason, reporting `lost-binding` before `touches-lock` when both apply.
12. WHEN the Mutation_Application accepts a proposal, THE Mutation_Application SHALL apply Mutation_Stamping to the Candidate.

### Requirement 7: Mutation endpoint input and guards

**User Story:** As the person paying for the API, I want mutation requests guarded exactly like births, so that the public link can't burn the credit and the demo path stays free.

#### Acceptance Criteria

1. THE Mutation_Endpoint SHALL accept only the `POST` method and answer any other method with the Typed_Error `method_not_allowed` and the status 405.
2. IF a Mutation_Request body is larger than 32 768 bytes, THEN THE Mutation_Endpoint SHALL answer with the Typed_Error `too_large` and the status 413 without parsing the body.
3. THE Mutation_Endpoint SHALL validate the Mutation_Request with a strict Zod schema that rejects unknown fields at every level, requires `genome` to pass `AppGenomeSchema`, holds `collections` to the Size_Cap limits of Spec 3, requires `nextVersion` to be a whole number from 2 to 999, and requires every Fitness_Summary number to be finite and non-negative with every rate at most 1.
4. IF a Mutation_Request fails validation, THEN THE Mutation_Endpoint SHALL answer with the Typed_Error `invalid_input` and the status 400.
5. THE Mutation_Endpoint SHALL accept a `profileId` only under the rule of Spec 3 Requirement 5.5.
6. WHILE the `profileId` of a Mutation_Request equals `DEMO_PROFILE_ID`, THE Mutation_Endpoint SHALL look up the Mutation_Cache before any other step that could reach the AiProvider.
7. WHEN a Mutation_Request is answered from the Mutation_Cache, THE Mutation_Endpoint SHALL answer without calling the AiProvider, without consulting the Rate_Limiter, and without changing any Usage_Store count.
8. THE Rate_Limiter SHALL count the Model_Bound_Requests of the Mutation_Endpoint together with those of the Birth_Endpoint, at most 20 per IP address per rolling hour.
9. IF a Model_Bound_Request arrives at the Mutation_Endpoint from an IP address over the limit of criterion 8, THEN THE Mutation_Endpoint SHALL answer with the Typed_Error `rate_limited`, the status 429 and a `Retry-After` header in seconds.
10. WHILE the `profileId` of a Mutation_Request is a "Start your own" Profile id, THE Spend_Guard SHALL allow at most 20 mutation Model_Bound_Requests per UTC day for that Profile, counted apart from the Profile's births.
11. IF a "Start your own" Profile has used its 20 mutations for the UTC day and no Mutation_Cache_Entry answers the request, THEN THE Mutation_Endpoint SHALL answer with the Typed_Error `daily_cap_reached` and the status 429.
12. WHILE the `profileId` of a Mutation_Request equals `DEMO_PROFILE_ID`, THE Spend_Guard SHALL count each mutation Model_Bound_Request toward the Demo_Daily_Ceiling shared with births.
13. IF the demo profile has used the Demo_Daily_Ceiling for the UTC day and no Mutation_Cache_Entry answers the request, THEN THE Mutation_Endpoint SHALL answer with the Typed_Error `cache_only` and the status 503.
14. WHILE Cache_Only_Mode holds and no Mutation_Cache_Entry answers the request, THE Mutation_Endpoint SHALL answer with the Typed_Error `cache_only` and the status 503.
15. THE Mutation_Endpoint SHALL count each Model_Bound_Request in AI_Requests_Today in the same Usage_Store the Health_Endpoint reads.
16. THE Mutation_Endpoint SHALL answer every Typed_Error and write every log line under the rules of Spec 3 Requirements 5.8, 14.3 and 14.4.
17. THE Mutation_Endpoint SHALL set `prerender` to `false`, so it runs on demand through the Vercel adapter.

### Requirement 8: Mutation pipeline

**User Story:** As a user, I want each mutation to come with one honest sentence about what it should improve, so that I know what is being tried on my app and why.

#### Acceptance Criteria

1. THE Mutation_Pipeline SHALL reach a model only through the AiProvider, passing the JSON Schema derived from the Mutation_Proposal schema with `z.toJSONSchema`.
2. THE Mutation_Pipeline SHALL send the model only the Incumbent, its Fitness_Summary and the Store_Schema, with no Task_Record, no store record, no Profile id, no IP address and no Internal_Collection.
3. THE Mutation_Prompt's Fixed_Prompt SHALL be byte-identical for every mutation served by the same build, so the Anthropic_Adapter can cache it.
4. WHEN the model output passes the Mutation_Proposal schema and the Mutation_Application accepts it, THE Mutation_Pipeline SHALL answer with a Mutated_Answer whose Answer_Origin names the model that answered.
5. IF the model output is not valid JSON, fails the Mutation_Proposal schema, or is `discarded` by the Mutation_Application, THEN THE Mutation_Pipeline SHALL make one repair call to the AiProvider with the reason and the previous output.
6. IF the repair call ends in a Provider_Failure or yields no accepted proposal, or the generation call ends in a Provider_Failure, THEN THE Mutation_Pipeline SHALL answer from the Mutation_Cache when a Mutation_Cache_Entry for the Incumbent's Genome_Content_Key holds a proposal the Mutation_Application accepts on the Incumbent, and otherwise with a No_Mutation_Answer.
7. THE Mutation_Pipeline SHALL make at most two AiProvider calls per Mutation_Request.
8. THE Mutation_Pipeline SHALL hold every Hypothesis to one sentence of at most 200 characters with no line break and every Nickname to at most 24 characters with no line break, and treat a proposal that breaks either as invalid.
9. THE Mutation_Pipeline SHALL answer within 45 seconds of receiving a request, using the Mutation_Cache or a No_Mutation_Answer when the AiProvider has not answered by then.
10. THE Mutation_Pipeline SHALL validate every Mutation_Answer with a strict Zod schema before the Mutation_Endpoint returns it.
11. WHEN the AiProvider reports an authentication or spend-limit error for a mutation, THE Spend_Guard SHALL enter Cache_Only_Mode until the end of the current UTC day.
12. THE Mutation_Pipeline SHALL take time only from an injected Clock and randomness only from an injected Random.

### Requirement 9: Mutation cache recorded from the real model

**User Story:** As a judge, I want "Mutate now" to work every time on the three demo apps and on every app I grow from the demo requests or the suggestions, so that the second wow moment never depends on the network or the API credit.

#### Acceptance Criteria

1. THE Mutation_Cache SHALL hold one Mutation_Cache_Entry for each distinct Genome_Content_Key of the nine Demo_Path_Genomes, keyed by that Genome_Content_Key.
2. THE Record_Cache_Script SHALL, after the births of Spec 3 Requirement 22, send each Demo_Path_Genome once to the Mutation_Pipeline in-process with the Anthropic_Adapter, a Fitness_Summary of zero Tasks and the genome's Recording_Store_Schema, skipping the Mutation_Cache, the Rate_Limiter, the daily caps and the Demo_Daily_Ceiling.
3. THE Record_Cache_Script SHALL take the six birth genomes from the Cache_Entries of the Response_Cache as they stand after the births of Spec 3 Requirement 22, with Stamping applied with the Clock.
4. WHEN two Demo_Path_Genomes share a Genome_Content_Key, THE Record_Cache_Script SHALL send that Genome_Content_Key to the Mutation_Pipeline once and write one Mutation_Cache_Entry for it.
5. IF a Demo_Path_Request has no Cache_Entry in the Response_Cache when the mutations are recorded, THEN THE Record_Cache_Script SHALL name the request in the report and exit with a non-zero status after printing the report.
6. WHEN the Mutation_Pipeline answers a Demo_Path_Genome with a Mutated_Answer whose Answer_Origin is `model` or `fallback-model`, THE Record_Cache_Script SHALL write the Mutation_Cache_Entry to `src/demo/cache/mutate/` with the Genome_Content_Key, the genome `id`, the Mutation_Proposal, `recordedWith` set to the model the AiProvider reported, and `recordedAt` set to the Clock's current instant in ISO 8601 UTC.
7. IF the Mutation_Pipeline answers a Demo_Path_Genome with a No_Mutation_Answer, THEN THE Record_Cache_Script SHALL leave that genome's existing Mutation_Cache_Entry file unchanged, name the genome in the report, and exit with a non-zero status after printing the report.
8. THE Record_Cache_Script SHALL print, for each Demo_Path_Genome, the genome `id`, whether it is a Demo_Genome or the Demo_Path_Request it was born from, the Mutation_Operator, the model that answered and whether the Mutation_Cache_Entry was written.
9. THE Mutation_Cache SHALL hold only Mutation_Cache_Entries written by the Record_Cache_Script from the Mutation_Pipeline's model output, each with its `recordedWith` and `recordedAt` fields.
10. THE Validation_Registry SHALL map `src/demo/cache/mutate/**` to the Mutation_Cache_Entry schema, which requires a non-empty `recordedWith`, a `recordedAt` instant in ISO 8601 UTC and a Mutation_Proposal that passes the Mutation_Proposal schema, without changing the schema of any existing path.
11. THE Mutation_Endpoint, the Mutation_Pipeline and the Mutation_Client SHALL receive the Mutation_Cache as an injected input, so every test runs against fixture Mutation_Cache_Entries and reads no file in `src/demo/cache/mutate/`.
12. WHILE the `profileId` of a Mutation_Request equals `DEMO_PROFILE_ID`, WHEN the Incumbent has the Genome_Content_Key of a Demo_Path_Genome and the Mutation_Application accepts the matching Mutation_Cache_Entry's proposal on the Incumbent, THE Mutation_Endpoint SHALL answer with a Mutated_Answer whose Answer_Origin is `cache`, under any Provider_Failure, Usage_Store state or Cache_Only_Mode.
13. WHILE Cache_Only_Mode holds, WHEN a Mutation_Request from any Profile has an Incumbent with the Genome_Content_Key of a Demo_Path_Genome and the Mutation_Application accepts the matching Mutation_Cache_Entry's proposal on the Incumbent, THE Mutation_Endpoint SHALL answer with a Mutated_Answer whose Answer_Origin is `cache` without calling the AiProvider.
14. WHEN a Mutation_Request's Incumbent has the Genome_Content_Key of a Demo_Path_Genome and the Mutation_Endpoint can't be reached or answers with a status other than 200, THE Mutation_Client SHALL answer from the Mutation_Cache bundled into the client build, applying the proposal with the Mutation_Application and the Desktop's Clock.
15. THE Mutation_Client SHALL bundle every Mutation_Cache_Entry of the Mutation_Cache into the client build, so "Mutate now" answers on all nine Demo_Path_Genomes with no network.

### Requirement 10: Trials by mode

**User Story:** As a user, I want a mutation to compete fairly against the version I have, for as long as my way of using ClayOS needs, so that a winner reflects my use and not chance.

#### Acceptance Criteria

1. WHEN the Mutation_Application accepts a proposal, THE Evolution_Engine SHALL add the Candidate to the Population as an `on trial` Specimen and start a Trial with the Incumbent.
2. THE Evolution_Engine SHALL run at most one Trial per species at a time.
3. WHILE Pilot_Mode is off, WHEN the Incumbent of a species reaches 20 ended Tasks since it became the Incumbent and the species has no Trial, THE Evolution_Engine SHALL ask the Mutation_Source for one Mutation_Proposal and start a `real-use` Trial when it is accepted.
4. WHILE Pilot_Mode is on, WHEN the Incumbent of a species reaches 5 ended Tasks since it became the Incumbent and the species has no Trial, THE Evolution_Engine SHALL ask the Mutation_Source for one Mutation_Proposal and start a `pilot` Trial when it is accepted.
5. WHILE the Evolution_Engine runs in Compressed_Mode, WHEN the Incumbent of a species reaches 5 ended Tasks since it became the Incumbent and the species has no Trial, THE Evolution_Engine SHALL ask the Mutation_Source for one Mutation_Proposal and start a `compressed` Trial when it is accepted.
6. WHEN the user presses "Mutate now", THE Evolution_Engine SHALL start a `live` Trial with the accepted Candidate.
7. WHEN the Trial_Window of a running Trial is reached, THE Evolution_Engine SHALL run the Selection for that Trial.
8. WHILE a `real-use`, `pilot` or `compressed` Trial runs, WHEN the user opens the species' App_Tile, THE Desktop SHALL open the version whose Turn it is.
9. IF the Mutation_Source answers with no accepted proposal for a background Trial, THEN THE Evolution_Engine SHALL start no Trial, post nothing, and ask again only after the Incumbent reaches the same number of further ended Tasks. After every Trial (a Selection, a stop or an extinction) the wait returns to the mode's threshold, so earlier `null` answers do not stretch it.
10. WHEN a background Trial starts, THE Desktop SHALL post a Notification titled "vN is dividing into vM" from the I18n_Catalog, with "One mutation:" followed by the Hypothesis as the reason and an Undo that stops the Trial.

### Requirement 11: Selection

**User Story:** As a user, I want the version that serves me better to be the one I keep, with a plain sentence saying why, so that evolution is never a mystery.

#### Acceptance Criteria

1. WHEN the Evolution_Engine runs a Selection, THE Evolution_Engine SHALL compute the Fitness_Summary of each version over the Task_Records of that Trial.
2. WHEN the Candidate's Fitness_Score is lower than the Incumbent's, THE Evolution_Engine SHALL make the Candidate the `alive` Incumbent and the former Incumbent a `fossil` with a Cause_Of_Death naming the Survival_Sentence.
3. WHEN the Candidate's Fitness_Score is equal to or higher than the Incumbent's, or either version has no Task in the Trial, or a `real-use` Trial ended by its 7-day limit with fewer than 5 Tasks for either version, THE Evolution_Engine SHALL keep the Incumbent and make the Candidate a `fossil` with a Cause_Of_Death.
4. WHEN a Selection ends, THE Evolution_Engine SHALL store a Selection record with both genome ids, both Fitness_Summaries, the Trial_Mode, the Fitness_Mode, the instant and the Survival_Sentence.
5. FOR ALL pairs of Task_Record sets for an Incumbent and a Candidate, THE Evolution_Engine SHALL keep as the Incumbent the version with the lower Fitness_Score, and keep the Incumbent when the two Fitness_Scores are equal (property).
6. FOR ALL pairs of Task_Record sets in which the Candidate's median duration is lower than the Incumbent's and `regretPenalty` times the Candidate's extra regret rate exceeds the Candidate's advantage in the other terms of the Fitness_Formula, THE Evolution_Engine SHALL keep the Incumbent (property: a faster version with more regret can lose).
7. THE Evolution_Engine SHALL build the Survival_Sentence from the metric of the two Fitness_Summaries with the largest relative difference in the survivor's favor, worded with the I18n_Catalog ("This version survived: 2 steps instead of 5.").
8. WHEN a Selection ends outside a Live_Trial, THE Desktop SHALL post a Notification with the title from the I18n_Catalog, the Survival_Sentence as the reason, and an Undo.
9. WHEN the user presses the Undo of a Selection Notification, THE Evolution_Engine SHALL swap the Specimen_Status of the two versions back and remove the Selection record, only WHEN that Selection is the species' latest and the species has no running Trial; otherwise THE Evolution_Engine SHALL do nothing.
10. THE App_Window SHALL show as its Survival_Reason the Survival_Sentence of the latest Selection its genome survived.

### Requirement 12: Mutate now and mitosis

**User Story:** As a judge, I want to press one button and watch an app divide in two, so that I see evolution happen in front of me.

#### Acceptance Criteria

1. THE App_Window SHALL show a "Mutate now" control labeled from the I18n_Catalog, with an accessible name and a touch target of at least 44px by 44px.
2. WHILE the species of an App_Window has a running Trial, or the App_Window is a Birth_Window in the Forming_State, THE App_Window SHALL show the "Mutate now" control as unavailable, with the reason from the I18n_Catalog.
3. WHEN the user presses "Mutate now", THE Desktop SHALL ask the Mutation_Source for one Mutation_Proposal for the window's Incumbent with its Fitness_Summary and the Store_Schema, and show in the App_Window a line from the I18n_Catalog while it waits.
4. WHEN a Mutated_Answer arrives for "Mutate now", THE Desktop SHALL check the Candidate with the Mutation_Application against the Incumbent and the Store_Schema before starting the Live_Trial.
5. WHEN a Live_Trial starts, THE Desktop SHALL play Mitosis with GSAP over the current Visual_Genome's `motion.durationMs`, then open the Candidate in a new App_Window and place the two windows with the Window_Manager's side-by-side operation.
6. WHILE Reduced_Motion is set, THE Desktop SHALL replace Mitosis with a fade of the Candidate's App_Window.
7. WHEN a Live_Trial starts, THE Desktop SHALL show above the two windows the line "Try both. I'll keep the one that gets you out faster." from the I18n_Catalog and the Hypothesis.
8. IF the Mutation_Source answers with a No_Mutation_Answer, a Typed_Error or a failed call, or the Mutation_Application discards the Candidate, THEN THE Desktop SHALL start no Trial and post a Notification with a title and a one-sentence reason from the I18n_Catalog for that outcome.
9. WHEN the Typed_Error is `daily_cap_reached` or `cache_only`, THE Desktop SHALL say in the Notification reason that the demo apps and the apps born from the Suggestion_Chips can still mutate.

### Requirement 13: Live trial

**User Story:** As a judge, I want to try both versions in turn and see the numbers that decided, so that I trust the survivor in under a minute.

#### Acceptance Criteria

1. WHILE a Live_Trial runs, THE Desktop SHALL give the window of the version whose Turn it is the input, and show on the other window a line from the I18n_Catalog saying its turn is next, with the window's content inert.
2. WHEN a Task of a Live_Trial version ends, THE Desktop SHALL pass the Turn to the other version and make its window the Focused_Window.
3. WHILE a Live_Trial runs, THE App_Window of each version SHALL show its Task count out of 3, its median time, its median steps and its count of Regret_Signals, read from the Evolution_Engine.
4. WHEN both versions of a Live_Trial have 3 ended Tasks, THE Desktop SHALL show the Early_Result_Card with both versions' median time, median steps and Regret_Signal counts, the Survival_Sentence, and the label "Early result (3 tasks each)" from the I18n_Catalog.
5. WHEN the Early_Result_Card is shown, THE Desktop SHALL close the window of the version that became a Fossil with the extinction motion (desaturate to the fossil color, then sink toward the Fossil_Record_Tile), or a fade WHILE Reduced_Motion is set.
6. THE Early_Result_Card SHALL offer an Undo that swaps the Selection back under Requirement 11.9 and reopens the other version.
7. WHEN the user closes a window of a Live_Trial, THE Evolution_Engine SHALL keep the Live_Trial running.
8. WHILE a Live_Trial runs, WHEN the user presses the species' App_Tile, THE Desktop SHALL open both versions side by side.
9. THE Early_Result_Card SHALL show each number with the unit words from the I18n_Catalog and as plain text.

### Requirement 14: Extinction and fossils

**User Story:** As a user, I want apps I stopped using to leave quietly but never be lost, so that my desktop stays mine and I can always bring something back.

#### Acceptance Criteria

1. WHEN a species has had no ended Task during its Extinction_Window, THE Evolution_Engine SHALL make every Living_Specimen of that species an `extinct` Fossil with a Cause_Of_Death naming the number of days without use.
2. THE Evolution_Engine SHALL check for Extinction when the Desktop starts and each time the minute of the Clock's current instant changes.
3. WHEN a species goes extinct, THE Dock SHALL remove the species' App_Tile.
4. WHEN a species goes extinct, THE Desktop SHALL close the species' App_Windows with the extinction motion of Requirement 13.5.
5. WHEN a species goes extinct, THE Desktop SHALL post a Notification titled "<App_Title> vN went extinct" from the I18n_Catalog, with a reason in the voice of `.kiro/steering/voice.md` and an Undo that revives the former Incumbent.
6. THE Evolution_Engine SHALL keep the genome, the Lineage_Graph node and the Cause_Of_Death of every Fossil.
7. FOR ALL Evolution_States and all sequences of Extinctions and Revivals, THE Evolution_Engine SHALL keep the number of Living_Specimens plus the number of Fossils unchanged (property).

### Requirement 15: Revival, revert and lineage

**User Story:** As a user, I want to bring back any earlier version and see where each one came from, so that evolution is always reversible and readable.

#### Acceptance Criteria

1. WHEN the user revives a Fossil whose species has no Living_Specimen, THE Evolution_Engine SHALL make that Fossil the `alive` Incumbent.
2. WHEN a Revival gives an extinct species an Incumbent again, THE Dock SHALL show the species' App_Tile again.
3. WHEN the user revives a Fossil whose species has an Incumbent, THE Evolution_Engine SHALL end any running Trial of that species with the Candidate as a `fossil`, make the Incumbent a `fossil` with a Cause_Of_Death naming the revived version, and make the revived Fossil the `alive` Incumbent.
4. WHEN a Specimen is revived, THE Evolution_Engine SHALL keep the Specimen's genome `id`, Specimen_Number and Lineage_Graph node.
5. WHEN a Revival happens, THE Desktop SHALL post a Notification with a title and reason from the I18n_Catalog and an Undo that reverses the Revival.
6. FOR ALL sequences of births, accepted mutations, Selections, Extinctions, Revivals and Reverts, THE Evolution_Engine SHALL keep the Lineage_Graph acyclic and keep in the Population every id named in the `parents` of each Specimen's genome (property).
7. THE Lineage_Graph SHALL accept a node with two parents, so hybrids of a later spec need no change to the graph.
8. THE Evolution_Engine SHALL keep the Specimens of a species distinct by genome `id`, with a Version_Number assigned under Mutation_Stamping.

### Requirement 16: Evolution lab layout

**User Story:** As a judge, I want the Evolution lab to look like a natural-history plate, so that the family of an app reads at a glance.

#### Acceptance Criteria

1. WHEN the user presses the Evolution_Lab_Tile, THE Window_Manager SHALL open the Evolution_Lab, or make the open one the Focused_Window, in place of the Spec 2 Placeholder_Window.
2. WHEN the Evolution_Lab opens from the Evolution_Lab_Tile, THE Evolution_Lab SHALL show the Family of the Focused_Window's app, or the Family of the first Installed_App when no App_Window is focused.
3. WHEN the user presses the Fossil_Record_Tile, THE Window_Manager SHALL open the Evolution_Lab, or focus the open one, scrolled to the Fossil_Record.
4. THE Evolution_Lab SHALL draw a paper background with a 32px grid, a plate label in monospace capitals ("PLATE IV · THE SPENDING FAMILY") with the Family's place in the Installed_Apps as a Roman numeral, the title "Evolution lab" in the display serif, and a counts line ("3 alive · 2 fossils · 1 unborn" (alive includes on-trial versions; the text is the `lab.counts` key)) for the shown Family.
5. THE Evolution_Lab SHALL provide a control to choose the shown Family among every species with a Specimen.
6. THE Evolution_Lab SHALL draw specimen cards with thin ink borders and corners of 4px, and Fossils as dashed cards in the fossil color with labels in `muted` or `ink`.
7. WHILE the Work_Area is narrower than 640px, THE Evolution_Lab SHALL stack the Family_Tree, the Dividing_Panel, the Specimen_Card, the Fossil_Record and the Unborn_Species_List in one column.
8. WHEN the Population of the Active_Profile changes, THE Evolution_Lab SHALL show the change within 1 second.

### Requirement 17: Family tree, specimen card and dividing panel

**User Story:** As a user, I want each version's story in one card, so that I can see why it survived and take back control of any gene.

#### Acceptance Criteria

1. THE Family_Tree SHALL draw one node per Specimen of the shown Family, with an edge from each parent, laid out by generation from left to right, with the handwritten-style label "I think" from the I18n_Catalog.
2. THE Family_Tree node SHALL show "vN · <Nickname>" and a line with "Gen N", the Specimen_Status (with "day D/T" for an `on trial` Specimen of a day-limited Trial), and the median steps of its Tasks.
3. THE Family_Tree SHALL draw `alive` nodes with an ink border, `on trial` nodes with an accent border, and Fossil nodes dashed, with a legend for Alive, On trial and Fossil.
4. WHEN the user presses a Family_Tree node, THE Evolution_Lab SHALL show that Specimen in the Specimen_Card.
5. THE Specimen_Card SHALL show "SPECIMEN Nº" with the Specimen_Number, a status badge ("ALIVE · DOMINANT" for an Incumbent), the App_Title with "vN", the Latin_Name in the italic display serif, and rows for Born (the genome's `born` instant), Parent ("vN · <Nickname>" of each parent, or a line from the I18n_Catalog for a first generation), Habitat (the genome's `environments`, with `any` worded "Every environment") and You asked (the genome's `request` in quotes).
6. WHERE the Specimen survived a Selection, THE Specimen_Card SHALL show "Why it survived" with one line explaining the fitness and the number of Tasks it was measured over, and before → after rows for median steps, median time and abandoned Tasks from that Selection's two Fitness_Summaries.
7. THE Specimen_Card SHALL show the Specimen's genome as indented JSON in the mono typeface, as plain text.
8. WHERE the Specimen is an Incumbent, THE Specimen_Card SHALL show a "Lock a gene" control that lists the genome's lockable paths (each block and each key of each block's `props`) and adds the chosen path to the genome's `locked` list.
9. WHEN the user locks a gene, THE Desktop SHALL save the Incumbent with the new `locked` list and post a Notification with an Undo that removes the path.
10. WHERE the Specimen is an Incumbent whose parent is a Fossil, THE Specimen_Card SHALL show "Revert to vN", which performs the Revert of that parent under Requirement 15.3.
11. WHERE the Specimen is a Fossil, THE Specimen_Card SHALL show its Cause_Of_Death and a Revive control.
12. WHILE the shown Family has a running Trial, THE Dividing_Panel SHALL show a Mitosis illustration, the label "NOW DIVIDING" with the Trial's progress ("TRIAL DAY 3 OF 7" for a day-limited Trial, the Task counts otherwise), the title "vN is dividing into vM", the Hypothesis, and the controls "Let it compete" and "Stop the mutation".
13. WHEN the user presses "Let it compete", THE Dividing_Panel SHALL fold to one line while the Evolution_Engine keeps the Trial running.
14. WHEN the user presses "Stop the mutation", THE Evolution_Engine SHALL end the Trial with no Selection and make the Candidate a `fossil` with a Cause_Of_Death saying the user stopped it.
15. THE Latin_Name function SHALL return the same Latin_Name for the same species and Version_Number on every call.

### Requirement 18: Fossil record, unborn species and time recovered

**User Story:** As a user, I want to see what went extinct, what I asked for that can't grow yet, and how much time evolution gave back, so that I can judge whether ClayOS is worth it.

#### Acceptance Criteria

1. THE Fossil_Record SHALL list every Fossil of the Active_Profile, newest death first, each as a dashed card with "vN · <Nickname>", the App_Title, the Cause_Of_Death, the instant of death and a Revive control.
2. WHEN the Active_Profile has no Fossil, THE Fossil_Record SHALL show a line from the I18n_Catalog in the voice of `.kiro/steering/voice.md`.
3. THE Unborn_Species_List SHALL list every record of the `unborn` Collection with its request text, its Needs_Sentence and the instant it was saved, as plain text, and a button labeled with its Closest_Request that delivers a Request_Event with the source `suggestion` to the Request_Handler.
4. THE Time_Recovered_Counter SHALL show in the Top_Bar the Weekly_Time_Recovered worded "ClayOS gave you back ~23 min this week (estimate)" from the I18n_Catalog, in whole minutes, or in whole seconds below 1 minute, and hide WHILE the Weekly_Time_Recovered is zero.
5. FOR ALL sequences of Task_Records, Selections, Selection undos, Extinctions and Revivals, THE Evolution_Engine SHALL compute a Time_Recovered of at least 0 and SHALL leave Time_Recovered unchanged on every step that is neither a Selection, nor a Selection undo, nor a finished Task of a Selection's survivor after that Selection (property).
6. THE Evolution_Engine SHALL count toward Time_Recovered only Tasks inside ClayOS.
7. WHILE the Work_Area is narrower than 640px, THE Time_Recovered_Counter SHALL show the short form "~23 min back (estimate)" from the I18n_Catalog.

### Requirement 19: Strings, voice and visual rules

**User Story:** As a user, I want evolution to sound like ClayOS and look right in every visual generation, so that nothing about it feels bolted on.

#### Acceptance Criteria

1. THE Desktop and the Evolution_Lab SHALL take every user-facing string of this spec that is not App_Content, a Hypothesis, a Nickname or a Latin_Name from the I18n_Catalog.
2. THE Desktop and the Evolution_Lab SHALL show Hypotheses, Nicknames and genome JSON as plain text, never as markup.
3. THE I18n_Catalog SHALL hold, for each Typed_Error `code` the Mutation_Client can receive and for the No_Mutation_Answer, a title of a few words and a reason of one sentence in the voice of `.kiro/steering/voice.md`.
4. THE I18n_Catalog SHALL use the biology words of `.kiro/steering/voice.md` for Selections, Extinctions, Fossils and mutations, and put humor only on Extinctions and Fossils.
5. THE Desktop and the Evolution_Lab SHALL take every color from a CSS variable, use font sizes only from the scale of `.kiro/steering/design-language.md`, keep spacing in multiples of 4px, and draw text only on color pairs that reach a WCAG AA contrast of at least 4.5:1 under every Visual_Genome in `genomes/visual/`.
6. THE Desktop and the Evolution_Lab SHALL keep the system cursor, draw every icon as inline stroke SVG with a 1.8px stroke, and give every control an accessible name, a visible focus indicator, Tab-key reachability and a touch target of at least 44px by 44px.
7. THE Desktop and the Evolution_Lab SHALL format dates and numbers with the platform's `Intl` API for the UI language.

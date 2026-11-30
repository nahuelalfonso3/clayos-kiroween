# Requirements Document

## Introduction

This feature (Spec 5) gives ClayOS its complete Visual DNA: the system's own look is a genome that can be picked, edited by hand, changed by asking, or changed by ClayOS on its own from how the user uses it. It adds the Visual_DNA_Window (opened from the Dock and from the Evolution_Lab) with the generations list, a live preview and the genes grid; `POST /api/visual`, which turns the current Visual_Genome and a request into a new Visual_Genome and a one-sentence reason; a pure Look_Detector in `src/core/visual/` that proposes a visual mutation from usage; and the Visual_Lineage, in which every accepted look is a generation with parents, a reason and a fossil when replaced. It follows `.kiro/steering/genome-format.md`, `.kiro/steering/design-language.md` and the approved mockup `docs/design/visual-dna.png`.

It builds on Spec 1 (`.kiro/specs/clayos-foundation/`), Spec 2 (`.kiro/specs/clayos-desktop/`), Spec 3 (`.kiro/specs/clayos-birth/`) and Spec 4 (`.kiro/specs/clayos-evolution/`) and reuses their names instead of redefining them: `VisualGenomeSchema`, `parseVisualGenome`, `contrastRatio`, `checkAa`, `REQUIRED_TEXT_PAIRS`, `toCssVariables`, `DEFAULT_VISUAL_GENOME`, the Visual_Genome, the Required_Text_Pairs, the Contrast_Function, the Contrast_Checker, the Validation_Registry, the Validate_Script, `Clock` and `Random` from Spec 1; the Desktop, Theme_Applier, Reduced_Motion, Window_Manager, Focused_Window, Window, Title_Bar, Dock, Notification, Notification_Center, Work_Area, Viewport and I18n_Catalog from Spec 2; the AiProvider, Anthropic_Adapter, Fake_AiProvider, Provider_Failure, Primary_Model, Fallback_Model, Fixed_Prompt, Request_Context, Typed_Error, Size_Cap rules, Rate_Limiter, Spend_Guard, Usage_Store, Cache_Only_Mode, Demo_Daily_Ceiling, Model_Bound_Request, AI_Requests_Today, Answer_Origin, Cache_Key, Record_Cache_Script, Health_Endpoint and Internal_Collections from Spec 3; and the Evolution_Lab, Fitness_Recorder, Fossil, Cause_Of_Death, Revival, Revert and "Lock a gene" ideas from Spec 4.

Scope boundaries:

- In scope: the Visual_DNA_Window with the generations list, the Live_Preview and the Genes_Grid; locking and unlocking genes; editing any gene by hand with the AA and bounds checks; `POST /api/visual` with the same guards as `/api/birth` and `/api/mutate`; the Visual_Client; the Visual_Cache for the Visual_Demo_Request, recorded from the real model by extending `npm run record-cache`, with the Record_Only_Flag so the visual entry can be recorded without re-recording the births and mutations; the Look_Signals recorded by the Fitness_Recorder and the pure Look_Detector with its Visual_Evolution_Config; the Visual_Lineage with fossils and restore; re-theming through the Spec 2 Theme_Applier; the Validation_Registry entry for the Visual_Cache.
- Out of scope (later specs): environments that change the look (Spec 6, item 10); the time slider and `npm run simulate-week` (this spec only keeps the Look_Detector replayable headless); "What I know about you"; the Focused / Free option; `es.json`; hybrids.

Correctness properties: this spec has exactly three, at Requirements 6.6 (every accepted Visual_Genome passes AA for every Required_Text_Pair), 6.7 (no accepted visual mutation, by hand, by request or on its own, changes a Locked_Gene) and 14.6 (applying a Visual_Genome and then Undo restores the previous CSS variables exactly). Every other acceptance criterion is checked by a few example tests per surface or by review. Every test uses the Fake_AiProvider and fixture Visual_Cache_Entries: no test calls the Anthropic API or reads the recorded file in `src/demo/cache/visual/`.

Decisions taken where the inputs leave a gap (open to change on review):

- One function decides acceptance. A hand edit, an answer from `/api/visual`, and a Look_Detector proposal all become a Visual_Candidate and pass through the same Visual_Acceptance in `src/core/visual/`. This is what makes Properties 1 and 2 hold for all three paths at once.
- The model never writes a whole genome. It returns Gene_Changes (gene path to new value), a name and a reason, and the Visual_Pipeline applies them to the current genome. This keeps `format`, `id`, `gen`, `parents` and `locked` out of the model's hands and makes "touches a Locked_Gene" exact.
- The cached answer for "make it feel like a library at night" holds the Gene_Changes recorded on Arcilla viva, keyed by the request's Cache_Key alone. It is applied to whatever generation is current and passes Visual_Acceptance there, so a gene the judge locked is still respected; when the cached changes touch that lock, the answer is a Visual_Rejected_Answer that says so.
- Restoring an earlier generation applies it exactly as it was stored, including its own `locked` list. A restore is not a mutation, so it is outside Property 2; every stored or shipped generation already passed AA, so it stays inside Property 1.
- Lock and unlock change the `locked` list of the current generation in place, without creating a new generation, as "Lock a gene" does in Spec 4. Locks are kept at the level of single genes: unlocking one gene that is covered by a wider path such as `type` replaces that path with the paths of the other genes it covered.
- Undo of a newly born generation removes it from the Visual_Lineage, as Undo of a birth removes the newborn in Spec 3. Undo of a restore restores the generation that was current before. Undo works only while the change is the latest change of the look.
- Every accepted hand edit of one gene is one generation. It keeps the parent's name and gets the label "Edited by hand".
- Font families are limited to the Font_Catalog, a fixed list of Google Fonts under the OFL that the Desktop can load. Numbers and names are held to the Visual_Gene_Bounds. Both live in one config module in `src/core/visual/`, so neither a hand edit nor a model answer can load an arbitrary font or set a radius of 999.
- The Desktop has no brightness or text-size control, so the Look_Signals come from the look changes the user makes: accepted hand edits and picked generations. "Dimming at night" means a user look change that lowers the relative luminance of `ground` during the Night_Window; "enlarging text" means a user look change that raises `type.scale`.
- A Look_Detector proposal is applied on its own and posted with a reason and an Undo, as in the voice example "I darkened the night". The adjustment is computed purely (no model call), so the same signals always give the same proposal and a later simulate-week can replay it.
- Visual mutations share the per-IP Rate_Limiter and the Demo_Daily_Ceiling with births and mutations, and count toward the 20 daily mutations of a "Start your own" Profile (Spec 4 Requirement 7.10). There is no separate visual cap.
- Honesty wins over the mockup's labels. The shipped `dusk.json` and `library.json` get the Visual_Origin `example` and the label "Example", and their reasons say they are examples. Shipped examples claim nothing about this user: only generations really made on the device are labeled "Evolved", "You asked" or "Edited by hand".

## Glossary

- **Visual_DNA_Window**: the Window that shows and changes the Visual_DNA of the Active_Profile: the Generations_List, the Live_Preview, the "Why this generation" line, the Ask_Mutation_Field and the Genes_Grid.
- **Visual_DNA_Tile**: the Dock button that opens the Visual_DNA_Window.
- **Gene**: one of the 20 design-token leaves of a Visual_Genome: the 12 colors (`colors.ground`, `colors.surface`, `colors.ink`, `colors.muted`, `colors.accent`, `colors.onAccent`, `colors.border`, `colors.life`, `colors.lifeSoft`, `colors.fossil`, `colors.field`, `colors.accentSoft`), `type.display`, `type.ui`, `type.mono`, `type.scale`, `shape.radius`, `shape.density`, `motion.style` and `motion.durationMs`.
- **Gene_Path**: the dot path of a Gene, as listed under Gene.
- **Locked_Path**: an entry of a Visual_Genome's `locked` list, a dot path such as `type` or `shape.radius`.
- **Locked_Gene**: a Gene whose Gene_Path equals a Locked_Path of the current Visual_Genome or starts with a Locked_Path followed by a dot.
- **Gene_Tile**: one tile of the Genes_Grid. There is one Gene_Tile per color Gene, plus a Type tile (the four `type` Genes), a Corners tile (the two `shape` Genes) and a Motion tile (the two `motion` Genes).
- **Genes_Grid**: the grid of Gene_Tiles in the Visual_DNA_Window, labeled "Genes · tap one to edit it by hand".
- **Gene_Editor**: the panel that opens from a Gene_Tile to edit the Genes of that tile and to lock or unlock each of them.
- **Font_Catalog**: the fixed list of font families, all Google Fonts under the OFL and including Instrument Serif, Geist and Geist Mono, that the Desktop can load, kept in one config module in `src/core/visual/`.
- **Visual_Gene_Bounds**: the allowed values of the Genes that are not colors, kept in the same config module: `type.display`, `type.ui` and `type.mono` in the Font_Catalog; `type.scale` from 0.875 to 1.5; `shape.radius` a whole number from 0 to 28; `shape.density` one of `compact`, `comfortable` and `spacious`; `motion.style` one of `organic` and `crisp`; `motion.durationMs` a whole number from 0 to 600.
- **Gene_Change**: a pair of a Gene_Path and a new value for that Gene.
- **Visual_Candidate**: a Visual_Genome proposed to replace the current Visual_Genome, built by applying Gene_Changes to the current Visual_Genome.
- **Visual_Acceptance**: the pure function in `src/core/visual/` that takes the current Visual_Genome and a Visual_Candidate and returns either `accepted` or `rejected` with a Rejection_Reason.
- **Rejection_Reason**: why Visual_Acceptance rejected a Visual_Candidate: `invalid` (fails `parseVisualGenome`, with the failing fields), `contrast` (fails `checkAa`, with every failing pair and its ratio), `locked` (touches a Locked_Gene, with every touched Gene_Path), `bounds` (outside the Visual_Gene_Bounds, with every offending Gene_Path) or `no-change` (equal in every Gene to the current Visual_Genome).
- **Touches**: a Visual_Candidate Touches a Locked_Gene when the value of that Gene differs between the current Visual_Genome and the Visual_Candidate.
- **Visual_Stamping**: setting the fields of an accepted Visual_Candidate that no proposer chooses: `format` to 1, `id` to a Visual_Id, `gen` to the current generation's `gen` plus 1, `parents` to the current generation's `id` alone, `locked` to the current generation's `locked` list, `name` to the proposer's name or the current generation's name, and `reason` to the proposer's reason.
- **Visual_Id**: `visual-` followed by the kebab-case form of the generation's name, with a hyphen and the lowest number from 2 upward appended when that id is already taken in the Visual_Lineage.
- **Visual_Generation**: one entry of the Visual_Lineage: a Visual_Genome with its Visual_Origin, its Visual_Status, the instant it entered the Visual_Lineage and, for a Visual_Fossil, its Cause_Of_Death and the instant it was replaced.
- **Visual_Origin**: how a Visual_Generation came to be: `installed` (Arcilla viva, and any other Shipped_Generation with an empty `parents` list), `example` (every other Shipped_Generation, including Dusk and Library), `evolved` (only a Look_Proposal applied on this device), `asked` (only a Visual_Endpoint answer accepted on this device) or `edited` (only a hand edit accepted on this device).
- **Visual_Status**: `current` (the one applied to the Desktop), `fossil` (was current and was replaced) or `available` (a Shipped_Generation never applied in the Active_Profile).
- **Visual_Fossil**: a Visual_Generation whose Visual_Status is `fossil`.
- **Shipped_Generation**: a Visual_Generation loaded from a file in `genomes/visual/`, found when the site is built.
- **Visual_Lineage**: every Visual_Generation of the Active_Profile, the Shipped_Generations and those born on the device, with the edges given by each genome's `parents`.
- **Generations_List**: the list of Visual_Generations in the Visual_DNA_Window, labeled "Generations · pick one to re-theme everything".
- **Live_Preview**: the miniature desktop in the Visual_DNA_Window (a window, a notification, the request bar and color swatches) drawn under the Previewed_Genome with CSS variables scoped to the preview.
- **Previewed_Genome**: the Visual_Genome the Live_Preview shows: the draft of an open Gene_Editor, else the Visual_Generation under the pointer or keyboard focus in the Generations_List, else the current Visual_Genome.
- **Restore**: making a Visual_Generation that is not current the current one, exactly as it was stored.
- **Look_Change**: any change of the current Visual_Generation: an accepted hand edit, an accepted Visual_Endpoint answer, an applied Look_Proposal, or a Restore.
- **Look_Undo**: the Undo of the latest Look_Change.
- **Ask_Mutation_Field**: the text field and the "Mutate" button under "Ask for a mutation" in the Visual_DNA_Window.
- **Visual_Endpoint**: the route `POST /api/visual` in `src/pages/api/visual.ts`.
- **Visual_Request**: the JSON body of a call to the Visual_Endpoint: `profileId`, `genome` (the current Visual_Genome) and `request` (the request text).
- **Visual_Model_Output**: the Zod schema of what the model returns for a visual mutation: one to twenty Gene_Changes, a `name` of at most 24 characters and a `reason` of one sentence of at most 200 characters, both with no line break.
- **Visual_Pipeline**: the server module that turns a validated Visual_Request into a Visual_Answer: it builds the Visual_Prompt, calls the AiProvider, applies the Gene_Changes, runs Visual_Acceptance, repairs once, and falls back to the Visual_Cache.
- **Visual_Prompt**: the prompt the Visual_Pipeline sends: a Fixed_Prompt (the instructions, the Genes with the Visual_Gene_Bounds and the Font_Catalog, the AA rule with the Required_Text_Pairs, the rule that Locked_Genes never change, and the three Shipped_Generations as examples) followed by a Request_Context holding only the current Visual_Genome and the request text.
- **Visual_Answer**: the body the Visual_Endpoint returns for a request it answers: a Visual_Mutated_Answer or a Visual_Rejected_Answer.
- **Visual_Mutated_Answer**: a Visual_Answer with the accepted Visual_Candidate (Visual_Stamping applied), its Gene_Changes, its name, its reason and an Answer_Origin of `model`, `fallback-model` or `cache`.
- **Visual_Rejected_Answer**: a Visual_Answer with no Visual_Candidate and the Rejection_Reason of the last check, or the reason `no-answer` when no model output could be checked.
- **Visual_Client**: the browser module in `src/ai/` that calls the Visual_Endpoint and is the only browser code that does.
- **Visual_Demo_Request**: the request text "make it feel like a library at night".
- **Visual_Cache**: the cached answer in `src/demo/cache/visual/`: one JSON file per Visual_Cache_Entry, written only by the Record_Cache_Script.
- **Visual_Cache_Entry**: one Visual_Cache file: the request texts it answers, the Gene_Changes, the name and the reason the model returned, the `id` of the Visual_Genome it was recorded on, `recordedWith` (the model that answered) and `recordedAt` (the instant of recording, ISO 8601 UTC).
- **Record_Group**: one of the three groups of cache files the Record_Cache_Script writes: `births` (the Cache_Entries of Spec 3 Requirement 22 in `src/demo/cache/birth/`), `mutations` (the Mutation_Cache_Entries of Spec 4 Requirement 9 in `src/demo/cache/mutate/`) and `visual` (the Visual_Cache_Entry of Requirement 9).
- **Record_Only_Flag**: the optional `--only=<value>` argument of the Record_Cache_Script, passed as `npm run record-cache -- --only=visual`, whose accepted values are `births`, `mutations` and `visual`, each selecting the Record_Group of the same name.
- **Look_Signal**: a record of one user-made Look_Change (an accepted hand edit or a Restore picked by the user): the instant, the change in relative luminance of `colors.ground`, and the change of `type.scale`.
- **Night_Window**: the local hours from 21:00 to 05:00, in the time zone given to the Look_Detector.
- **Look_Pattern**: a pattern the Look_Detector finds in the Look_Signals: `night-dimming` or `text-enlarging`.
- **Look_Proposal**: what the Look_Detector returns for a Look_Pattern: the Look_Pattern, the Gene_Changes, the name, and the counts that the reason sentence quotes.
- **Look_Detector**: the pure function in `src/core/visual/` that takes the Look_Signals, the current Visual_Genome, the past Look_Proposals, an instant and a time zone, and returns at most one Look_Proposal.
- **Visual_Evolution_Config**: the one file in `src/core/visual/` that holds the Look_Detector's thresholds: `night-dimming` after Look_Signals that lowered the luminance of `ground` inside the Night_Window on at least 3 distinct nights in the last 7 days; `text-enlarging` after at least 3 Look_Signals that raised `type.scale` in the last 7 days; and a quiet period of 7 days after a Look_Proposal for the same Look_Pattern.
- **Active_Profile**, **Desktop**, **Dock**, **Fossil_Record_Tile**, **Kit**, **Kit_Event**, **Focused_Window**, **I18n_Catalog**, **Notification**, **Notification_Center**, **Reduced_Motion**, **Theme_Applier**, **Title_Bar**, **Viewport**, **Window**, **Window_Manager**, **Work_Area**: as defined in Spec 2.
- **AiProvider**, **Anthropic_Adapter**, **AI_Requests_Today**, **Birth_Endpoint**, **Answer_Origin**, **Cache_Key**, **Cache_Only_Mode**, **Demo_Daily_Ceiling**, **Fake_AiProvider**, **Fallback_Model**, **Fixed_Prompt**, **Health_Endpoint**, **Internal_Collections**, **Model_Bound_Request**, **Primary_Model**, **Provider_Failure**, **Rate_Limiter**, **Record_Cache_Script**, **Request_Context**, **Spend_Guard**, **Typed_Error**, **Usage_Store**: as defined in Spec 3, with the Internal_Collections extended by Requirement 2.
- **Cause_Of_Death**, **Evolution_Lab**, **Fitness_Recorder**, **Mutation_Endpoint**: as defined in Spec 4.
- **DEMO_PROFILE_ID**: the demo Profile id from Spec 1.
- **Contrast_Checker**, **Contrast_Function**, **Required_Text_Pairs**, **Validate_Script**, **Validation_Registry**, **Visual_Genome**: as defined in Spec 1.

## Requirements

### Requirement 1: Visual DNA window

**User Story:** As a judge, I want one window where the whole look of the OS lives, so that I can see the system's own genome and change it.

#### Acceptance Criteria

1. THE Dock SHALL show the Visual_DNA_Tile after the Fossil_Record_Tile, with a drawn inline stroke SVG icon, an accessible name from the I18n_Catalog and a touch target of at least 44px by 44px.
2. WHEN the user presses the Visual_DNA_Tile, THE Window_Manager SHALL open the Visual_DNA_Window, or make the open one the Focused_Window.
3. THE Evolution_Lab SHALL show a "Visual DNA" control labeled from the I18n_Catalog that opens the Visual_DNA_Window, or makes the open one the Focused_Window.
4. THE Visual_DNA_Window SHALL show the label "The system's own genome" in monospace capitals, the title "Visual DNA" in the display serif and the introduction line from the I18n_Catalog, following `docs/design/visual-dna.png`.
5. THE Visual_DNA_Window SHALL show the Generations_List and the Ask_Mutation_Field in one column and the Live_Preview, the "Why this generation" line and the Genes_Grid in a second column.
6. WHILE the Work_Area is narrower than 640px, THE Visual_DNA_Window SHALL stack the Live_Preview, the "Why this generation" line, the Generations_List, the Ask_Mutation_Field and the Genes_Grid in one column.
7. THE Visual_DNA_Window SHALL show the "Why this generation" line with the `reason` of the Previewed_Genome as plain text.

### Requirement 2: Visual lineage on the device

**User Story:** As a user, I want every look my system has had kept on my device, so that I can always go back to one.

#### Acceptance Criteria

1. WHEN the Desktop starts, THE Desktop SHALL define the Collections `visuals` and `look-signals` in the Active_Profile.
2. THE Internal_Collections SHALL consist of `apps`, `unborn`, `specimens`, `tasks`, `selections`, `visuals` and `look-signals`, so no genome can bind to the two new Collections and no client sends them to a model.
3. THE Desktop SHALL save each Visual_Generation born on the device, the Visual_Status and Cause_Of_Death of every Visual_Generation, and the `locked` list of every Shipped_Generation edited on the device, in the `visuals` Collection of the Active_Profile.
4. THE Visual_Lineage SHALL hold every Shipped_Generation, found when the site is built from the files in `genomes/visual/`, so a new file adds a generation without a code change.
5. THE Visual_Lineage SHALL give the Visual_Origin `installed` to `visual-arcilla-viva` and to any other Shipped_Generation whose `parents` list is empty, and the Visual_Origin `example` to every other Shipped_Generation, including `visual-dusk` and `visual-library`, so no Shipped_Generation has the Visual_Origin `evolved`, `asked` or `edited`.
6. WHEN the Active_Profile has no current Visual_Generation, THE Desktop SHALL make the Shipped_Generation `visual-arcilla-viva` current and give every other Shipped_Generation the Visual_Status `available`.
7. WHEN the Desktop starts, THE Desktop SHALL apply the current Visual_Generation of the Active_Profile with the Theme_Applier without a tween, in place of the `DEFAULT_VISUAL_GENOME` of Spec 2 Requirement 24.4.
8. IF the stored current Visual_Generation fails `parseVisualGenome` or `checkAa`, THEN THE Desktop SHALL apply `DEFAULT_VISUAL_GENOME`, make `visual-arcilla-viva` current, and post a Notification from the I18n_Catalog saying the saved look could not be read.

### Requirement 3: Generations list

**User Story:** As a judge, I want to pick a generation and see the entire OS change, so that the third wow moment works in one click.

#### Acceptance Criteria

1. THE Generations_List SHALL show one card per Visual_Generation of the Visual_Lineage, ordered by `gen` and then by the instant each entered the Visual_Lineage.
2. THE Generations_List card SHALL show "Gen N" in monospace capitals, the Visual_Origin label ("Installed", "Example", "Evolved", "You asked" or "Edited by hand") from the I18n_Catalog, the genome's `name` in the display serif, and the genome's `reason` as plain text, so on a fresh device Dusk and Library show "Example".
3. THE Generations_List card SHALL show, for a Visual_Generation with a parent, the parent's name and "Gen N" from the I18n_Catalog.
4. THE Generations_List SHALL draw the current Visual_Generation with an accent border, a Visual_Fossil as a dashed card in the fossil color, and give a Visual_Fossil card its Cause_Of_Death.
5. WHEN the user picks a Generations_List card that is not current, THE Desktop SHALL Restore that Visual_Generation.
6. WHEN the pointer rests on, or keyboard focus enters, a Generations_List card, THE Live_Preview SHALL show that Visual_Generation without changing the look of the Desktop.

### Requirement 4: Live preview

**User Story:** As a user, I want to see a look before I commit to it, so that changing the system never feels like a gamble.

#### Acceptance Criteria

1. THE Live_Preview SHALL draw a miniature desktop with a window, a notification, the request bar and swatches of the `ground`, `accentSoft`, `ink` and `border` colors under the Previewed_Genome.
2. THE Live_Preview SHALL apply the CSS variables produced by `toCssVariables` from the Previewed_Genome to the preview element only.
3. WHEN the Previewed_Genome changes, THE Live_Preview SHALL show the new Previewed_Genome within 100 ms.
4. THE Live_Preview SHALL be inert: it holds no focusable control and emits no Kit_Event.

### Requirement 5: Genes grid, locks and hand edits

**User Story:** As a user, I want to change any gene by hand and lock the ones I love, so that the look is mine and stays mine.

#### Acceptance Criteria

1. THE Genes_Grid SHALL show one Gene_Tile per color Gene and the Type, Corners and Motion tiles, each with its label from the I18n_Catalog, its current values in the mono typeface, a color swatch for a color Gene, and a lock icon.
2. THE Gene_Tile SHALL show a closed lock when every Gene of the tile is a Locked_Gene, a partly closed lock when some are, and an open lock when none are, with an accessible name from the I18n_Catalog that names the locked Genes.
3. WHEN the user presses a Gene_Tile, THE Visual_DNA_Window SHALL open the Gene_Editor for that tile, with one input per Gene of the tile and one lock toggle per Gene.
4. THE Gene_Editor SHALL offer a `#RRGGBB` text input for a color Gene, a choice from the Font_Catalog for a font Gene, a choice from the Visual_Gene_Bounds for `shape.density` and `motion.style`, and a number input limited to the Visual_Gene_Bounds for `type.scale`, `shape.radius` and `motion.durationMs`.
5. WHILE a Gene is a Locked_Gene, THE Gene_Editor SHALL show that Gene's input as unavailable, with the reason from the I18n_Catalog.
6. WHEN the user locks a Gene, THE Desktop SHALL add its Gene_Path to the `locked` list of the current Visual_Generation and save the Visual_Generation, without creating a new Visual_Generation.
7. WHEN the user unlocks a Gene whose Gene_Path is itself a Locked_Path, THE Desktop SHALL remove that Locked_Path from the `locked` list of the current Visual_Generation and save the Visual_Generation.
8. WHEN the user unlocks a Gene covered by a wider Locked_Path, THE Desktop SHALL replace that Locked_Path with the Gene_Paths of the other Genes it covered, so only the chosen Gene is unlocked.
9. WHEN the user applies a value in the Gene_Editor, THE Desktop SHALL build a Visual_Candidate from the current Visual_Genome with that one Gene_Change and pass it to Visual_Acceptance.
10. WHEN Visual_Acceptance accepts a hand edit, THE Desktop SHALL add the Visual_Candidate to the Visual_Lineage with the Visual_Origin `edited`, the current generation's name and the reason "Edited by hand: <Gene label>." from the I18n_Catalog, and make it current.
11. IF Visual_Acceptance rejects a hand edit with the reason `contrast`, THEN THE Gene_Editor SHALL keep the current Visual_Genome and show each failing pair with its ratio rounded down to one decimal place ("Ink on surface would be 3.2:1; text needs 4.5:1."), worded from the I18n_Catalog.
12. IF Visual_Acceptance rejects a hand edit with the reason `invalid` or `bounds`, THEN THE Gene_Editor SHALL keep the current Visual_Genome and show the allowed form or range from the I18n_Catalog beside the input.
13. WHILE a Gene_Editor is open, THE Live_Preview SHALL show the draft value of every input that holds a well-formed value.

### Requirement 6: Visual acceptance

**User Story:** As a user, I want one gatekeeper for every new look, so that no path can ship an unreadable theme or touch what I locked.

#### Acceptance Criteria

1. THE Visual_Acceptance SHALL live in `src/core/visual/`, import nothing from `src/shell/`, `src/kit/`, `src/ai/` or `src/pages/`, and read no clock, no randomness and no browser global.
2. THE Desktop, the Visual_Pipeline, the Visual_Client and the Look_Detector's caller SHALL accept a Visual_Candidate only when Visual_Acceptance returns `accepted` for it against the current Visual_Genome.
3. THE Visual_Acceptance SHALL return `accepted` only for a Visual_Candidate that passes `parseVisualGenome`, passes `checkAa`, lies inside the Visual_Gene_Bounds, Touches no Locked_Gene of the current Visual_Genome, keeps the current Visual_Genome's `locked` list, and differs from the current Visual_Genome in at least one Gene.
4. IF a Visual_Candidate fails more than one check, THEN THE Visual_Acceptance SHALL report the first of `invalid`, `locked`, `bounds`, `contrast` and `no-change` that applies, with every offending field, Gene_Path or pair of that check.
5. WHEN a Visual_Candidate is accepted, THE Desktop or the Visual_Pipeline SHALL apply Visual_Stamping to it before it enters the Visual_Lineage.
6. FOR ALL current Visual_Genomes and all Visual_Candidates, whether built from a hand edit, from a Visual_Model_Output or from a Look_Proposal, every Visual_Candidate that Visual_Acceptance accepts SHALL reach a contrast ratio of at least 4.5:1 for each of the Required_Text_Pairs (property).
7. FOR ALL current Visual_Genomes with any `locked` list and all Gene_Changes, whether from a hand edit, from a Visual_Model_Output or from a Look_Proposal, no Visual_Candidate that Visual_Acceptance accepts SHALL hold a value different from the current Visual_Genome at any Locked_Gene (property).

### Requirement 7: Visual endpoint input and guards

**User Story:** As the person paying for the API, I want visual mutations guarded exactly like births and app mutations, so that the public link can't burn the credit and the demo path stays free.

#### Acceptance Criteria

1. THE Visual_Endpoint SHALL accept only the `POST` method and answer any other method with the Typed_Error `method_not_allowed` and the status 405.
2. IF a Visual_Request body is larger than 16 384 bytes, THEN THE Visual_Endpoint SHALL answer with the Typed_Error `too_large` and the status 413 without parsing the body.
3. THE Visual_Endpoint SHALL validate the Visual_Request with a strict Zod schema that rejects unknown fields at every level, requires `genome` to pass `VisualGenomeSchema`, and requires `request` to hold 1 to 500 characters after trimming.
4. IF a Visual_Request fails validation, THEN THE Visual_Endpoint SHALL answer with the Typed_Error `invalid_input` and the status 400.
5. THE Visual_Endpoint SHALL accept a `profileId` only under the rule of Spec 3 Requirement 5.5.
6. WHILE the `profileId` of a Visual_Request equals `DEMO_PROFILE_ID`, THE Visual_Endpoint SHALL look up the Visual_Cache before any other step that could reach the AiProvider.
7. WHEN a Visual_Request is answered from the Visual_Cache, THE Visual_Endpoint SHALL answer without calling the AiProvider, without consulting the Rate_Limiter, and without changing any Usage_Store count.
8. THE Rate_Limiter SHALL count the Model_Bound_Requests of the Visual_Endpoint together with those of the Birth_Endpoint and the Mutation_Endpoint, at most 20 per IP address per rolling hour.
9. IF a Model_Bound_Request arrives at the Visual_Endpoint from an IP address over the limit of criterion 8, THEN THE Visual_Endpoint SHALL answer with the Typed_Error `rate_limited`, the status 429 and a `Retry-After` header in seconds.
10. WHILE the `profileId` of a Visual_Request is a "Start your own" Profile id, THE Spend_Guard SHALL count each visual Model_Bound_Request toward that Profile's 20 daily mutations of Spec 4 Requirement 7.10.
11. IF a "Start your own" Profile has used its 20 daily mutations and no Visual_Cache_Entry answers the request, THEN THE Visual_Endpoint SHALL answer with the Typed_Error `daily_cap_reached` and the status 429.
12. WHILE the `profileId` of a Visual_Request equals `DEMO_PROFILE_ID`, THE Spend_Guard SHALL count each visual Model_Bound_Request toward the Demo_Daily_Ceiling shared with births and mutations.
13. IF the Demo_Daily_Ceiling is used for the UTC day, or Cache_Only_Mode holds, and no Visual_Cache_Entry answers the request, THEN THE Visual_Endpoint SHALL answer with the Typed_Error `cache_only` and the status 503.
14. THE Visual_Endpoint SHALL count each Model_Bound_Request in AI_Requests_Today in the same Usage_Store the Health_Endpoint reads.
15. THE Visual_Endpoint SHALL answer every Typed_Error and write every log line under the rules of Spec 3 Requirements 5.8, 14.3 and 14.4, and set `prerender` to `false`.

### Requirement 8: Visual pipeline

**User Story:** As a user, I want each visual mutation to come with one honest sentence about why, and to be refused with a reason when it would break something, so that the look never changes without an explanation.

#### Acceptance Criteria

1. THE Visual_Pipeline SHALL reach a model only through the AiProvider, passing the JSON Schema derived from the Visual_Model_Output schema with `z.toJSONSchema`.
2. THE Visual_Pipeline SHALL send the model only the current Visual_Genome and the request text, with no Look_Signal, no store record, no Profile id and no IP address.
3. THE Visual_Prompt's Fixed_Prompt SHALL be byte-identical for every visual mutation served by the same build, so the Anthropic_Adapter can cache it.
4. WHEN the model output passes the Visual_Model_Output schema, THE Visual_Pipeline SHALL build the Visual_Candidate by applying its Gene_Changes to the current Visual_Genome and pass it to Visual_Acceptance.
5. WHEN Visual_Acceptance accepts the Visual_Candidate, THE Visual_Pipeline SHALL answer with a Visual_Mutated_Answer whose Answer_Origin names the model that answered.
6. IF the model output is not valid JSON, fails the Visual_Model_Output schema, names a path that is not a Gene_Path, or yields a Visual_Candidate that Visual_Acceptance rejects, THEN THE Visual_Pipeline SHALL make one repair call to the AiProvider with the reason and the previous output.
7. IF the repair call ends in a Provider_Failure or yields no accepted Visual_Candidate, or the generation call ends in a Provider_Failure, THEN THE Visual_Pipeline SHALL answer from the Visual_Cache when a Visual_Cache_Entry matches the request's Cache_Key and its Gene_Changes are accepted on the current Visual_Genome, and otherwise with a Visual_Rejected_Answer carrying the Rejection_Reason of the last check, or `no-answer`.
8. THE Visual_Pipeline SHALL make at most two AiProvider calls per Visual_Request and answer within 45 seconds of receiving it.
9. THE Visual_Pipeline SHALL validate every Visual_Answer with a strict Zod schema before the Visual_Endpoint returns it.
10. WHEN the AiProvider reports an authentication or spend-limit error for a visual mutation, THE Spend_Guard SHALL enter Cache_Only_Mode until the end of the current UTC day.
11. THE Visual_Pipeline SHALL take time only from an injected Clock and randomness only from an injected Random.

### Requirement 9: Visual cache recorded from the real model

**User Story:** As a judge, I want "make it feel like a library at night" to work every time, so that the third wow moment never depends on the network or the API credit.

#### Acceptance Criteria

1. THE Visual_Cache SHALL hold one Visual_Cache_Entry that answers the Visual_Demo_Request.
2. WHEN the Record_Cache_Script records the `visual` Record_Group, THE Record_Cache_Script SHALL send the Visual_Demo_Request once to the Visual_Pipeline in-process with the Anthropic_Adapter and `DEFAULT_VISUAL_GENOME` as the current Visual_Genome, skipping the Visual_Cache, the Rate_Limiter, the daily caps and the Demo_Daily_Ceiling.
3. WHEN the Visual_Pipeline answers the Visual_Demo_Request with a Visual_Mutated_Answer whose Answer_Origin is `model` or `fallback-model`, THE Record_Cache_Script SHALL write the Visual_Cache_Entry to `src/demo/cache/visual/` with the request text, the Gene_Changes, the name, the reason, the `id` of `DEFAULT_VISUAL_GENOME`, `recordedWith` set to the model the AiProvider reported, and `recordedAt` set to the Clock's current instant in ISO 8601 UTC.
4. IF the Visual_Pipeline answers the Visual_Demo_Request with a Visual_Rejected_Answer, THEN THE Record_Cache_Script SHALL leave the existing Visual_Cache_Entry file unchanged, name the request in the report, and exit with a non-zero status after printing the report.
5. THE Record_Cache_Script SHALL print, for the Visual_Demo_Request, the model that answered, the Gene_Paths it changed and whether the Visual_Cache_Entry was written.
6. THE Visual_Cache SHALL hold only Visual_Cache_Entries written by the Record_Cache_Script from the Visual_Pipeline's model output.
7. THE Validation_Registry SHALL map `src/demo/cache/visual/**` to the Visual_Cache_Entry schema, which requires a non-empty `recordedWith`, a `recordedAt` instant in ISO 8601 UTC, and Gene_Changes, a name and a reason that pass the Visual_Model_Output schema, without changing the schema of any existing path.
8. THE Visual_Endpoint, the Visual_Pipeline and the Visual_Client SHALL receive the Visual_Cache as an injected input, so every test runs against fixture Visual_Cache_Entries and reads no file in `src/demo/cache/visual/`.
9. WHILE the `profileId` of a Visual_Request equals `DEMO_PROFILE_ID`, WHEN the request's Cache_Key equals the Cache_Key of the Visual_Demo_Request, THE Visual_Endpoint SHALL answer from the Visual_Cache_Entry under any Provider_Failure, Usage_Store state or Cache_Only_Mode, with a Visual_Mutated_Answer whose Answer_Origin is `cache` when Visual_Acceptance accepts the cached Gene_Changes on the current Visual_Genome, and otherwise with a Visual_Rejected_Answer carrying that Rejection_Reason.
10. WHEN a Visual_Request's text has the Cache_Key of the Visual_Demo_Request and the Visual_Endpoint can't be reached or answers with a status other than 200, THE Visual_Client SHALL answer from the Visual_Cache bundled into the client build, applying the Gene_Changes to the current Visual_Genome and running Visual_Acceptance.
11. WHEN the Record_Cache_Script runs without the Record_Only_Flag, THE Record_Cache_Script SHALL record the `births`, `mutations` and `visual` Record_Groups in that order, as Spec 3 Requirement 22 and Spec 4 Requirement 9 describe for the first two.
12. WHEN the Record_Cache_Script runs with the Record_Only_Flag set to an accepted value, THE Record_Cache_Script SHALL record only the Record_Group named by that value.
13. WHILE the Record_Only_Flag selects one Record_Group, THE Record_Cache_Script SHALL send the AiProvider only the requests of the selected Record_Group.
14. WHILE the Record_Only_Flag selects one Record_Group, THE Record_Cache_Script SHALL leave every cache file of the other two Record_Groups byte-for-byte unchanged.
15. WHILE the Record_Only_Flag is `mutations`, THE Record_Cache_Script SHALL take the Demo_Path_Genomes of Spec 4 from the Cache_Entries already in `src/demo/cache/birth/`.
16. IF the Record_Only_Flag holds a value other than `births`, `mutations` and `visual`, THEN THE Record_Cache_Script SHALL print the accepted values and exit with a non-zero status before sending any request to the AiProvider or writing any file.
17. THE Record_Cache_Script SHALL print report lines for, and set its exit status from, only the Record_Groups recorded in that run.

### Requirement 10: Ask for a mutation

**User Story:** As a judge, I want to type how I want the OS to feel and watch it re-theme, so that I see the look evolve on request.

#### Acceptance Criteria

1. THE Ask_Mutation_Field SHALL show a text field with the placeholder "Make it feel like a library at night" from the I18n_Catalog, limited to 500 characters, a "Mutate" button and the line "Mutations are small, explained and reversible. One that breaks text contrast never ships." from the I18n_Catalog.
2. WHEN the user submits the Ask_Mutation_Field with text that holds a non-space character, THE Visual_Client SHALL send a Visual_Request with the Active_Profile id, the current Visual_Genome and the trimmed text, and the Visual_DNA_Window SHALL show a waiting line from the I18n_Catalog.
3. THE Visual_Client SHALL validate every Visual_Endpoint answer with the Visual_Answer schema or the Typed_Error schema, treat an answer that passes neither as a failed call, and stop a call that runs longer than 50 seconds.
4. WHEN a Visual_Mutated_Answer arrives, THE Visual_Client SHALL run Visual_Acceptance on its Visual_Candidate against the current Visual_Genome before the Desktop applies it.
5. WHEN the Visual_Client accepts a Visual_Mutated_Answer, THE Desktop SHALL add the Visual_Candidate to the Visual_Lineage with the Visual_Origin `asked`, make it current, and post a Notification with the name as title, the reason as plain text and an Undo.
6. IF the answer is a Visual_Rejected_Answer, THEN THE Visual_DNA_Window SHALL keep the current Visual_Genome and say why in one sentence from the I18n_Catalog for that Rejection_Reason, naming the failing pair and its ratio for `contrast` and the touched Genes for `locked`.
7. IF the Visual_Client receives a Typed_Error or a failed call that the bundled Visual_Cache can't answer, THEN THE Visual_DNA_Window SHALL keep the current Visual_Genome and show a title and a one-sentence reason from the I18n_Catalog for that outcome.
8. WHEN the Typed_Error is `daily_cap_reached` or `cache_only`, THE Visual_DNA_Window SHALL say that picking a generation and editing genes by hand still work.

### Requirement 11: Look signals

**User Story:** As a user, I want ClayOS to notice how I change its look, using only what happens on my device, so that it can adapt without watching me.

#### Acceptance Criteria

1. WHEN the user makes a Look_Change by an accepted hand edit or by picking a generation to Restore, THE Fitness_Recorder SHALL save a Look_Signal in the `look-signals` Collection of the Active_Profile.
2. THE Look_Signal SHALL hold only the instant, the change in relative luminance of `colors.ground` from the replaced to the new Visual_Genome, and the change of `type.scale`.
3. THE Fitness_Recorder SHALL record no Look_Signal for a Look_Change made by the Visual_Endpoint, by a Look_Proposal or by a Look_Undo.
4. WHEN the user presses the Look_Undo of a Look_Change that produced a Look_Signal, THE Fitness_Recorder SHALL remove that Look_Signal.

### Requirement 12: Look detector

**User Story:** As the future simulate-week script, I want the visual detector pure and deterministic, so that a week of simulated use always yields the same visual evolution.

#### Acceptance Criteria

1. THE Look_Detector SHALL live in `src/core/visual/`, import nothing from `src/shell/`, `src/kit/`, `src/ai/` or `src/pages/`, read time only from the instant it is given and local time only from the time zone it is given, and run in Node with no browser globals.
2. WHEN the Look_Signals hold signals that lowered the relative luminance of `ground` inside the Night_Window on at least the number of distinct nights the Visual_Evolution_Config sets, within the days it sets, THE Look_Detector SHALL return a `night-dimming` Look_Proposal.
3. WHEN the Look_Signals hold at least the number of signals that raised `type.scale` the Visual_Evolution_Config sets, within the days it sets, THE Look_Detector SHALL return a `text-enlarging` Look_Proposal.
4. THE `night-dimming` Look_Proposal SHALL hold Gene_Changes that give `ground` and `surface` a lower relative luminance than in the current Visual_Genome and change no Locked_Gene.
5. THE `text-enlarging` Look_Proposal SHALL hold the one Gene_Change that raises `type.scale` by 0.125, capped at the upper bound of the Visual_Gene_Bounds.
6. IF a Look_Proposal of the same Look_Pattern was made within the quiet period of the Visual_Evolution_Config, or `ground`, `surface` or `type.scale` needed by the Look_Pattern is a Locked_Gene, THEN THE Look_Detector SHALL return no Look_Proposal for that Look_Pattern.
7. WHEN both Look_Patterns are found, THE Look_Detector SHALL return the `night-dimming` Look_Proposal.
8. WHEN the Look_Detector runs twice with the same Look_Signals, current Visual_Genome, past Look_Proposals, instant and time zone, THE Look_Detector SHALL return the same result both times.
9. THE Visual_Evolution_Config SHALL be the only file that holds the Look_Detector's thresholds, windows and quiet period.

### Requirement 13: Visual evolution on its own

**User Story:** As a user, I want ClayOS to adjust its look when it learns how I use it, and tell me why, so that the system adapts without surprising me.

#### Acceptance Criteria

1. THE Desktop SHALL run the Look_Detector when the Desktop starts and each time a Look_Signal is saved, with the Clock's current instant and the device's time zone.
2. WHEN the Look_Detector returns a Look_Proposal, THE Desktop SHALL build the Visual_Candidate from its Gene_Changes and pass it to Visual_Acceptance.
3. WHEN Visual_Acceptance accepts a Look_Proposal's Visual_Candidate, THE Desktop SHALL add it to the Visual_Lineage with the Visual_Origin `evolved`, make it current, and save the Look_Proposal so the quiet period applies.
4. WHEN a Look_Proposal is applied, THE Desktop SHALL post a Notification with a title from the I18n_Catalog ("I darkened the night" for `night-dimming`), a reason that quotes the counts of the Look_Proposal ("You dimmed the screen after 21:00 on 3 nights this week. Undo anytime."), and an Undo.
5. IF Visual_Acceptance rejects a Look_Proposal's Visual_Candidate, THEN THE Desktop SHALL apply nothing, post nothing, and save the Look_Proposal so the quiet period applies.

### Requirement 14: Re-theme, fossils, restore and undo

**User Story:** As a user, I want every change of look to be smooth, kept in the lineage and undoable, so that I can try anything without losing what I had.

#### Acceptance Criteria

1. WHEN a Visual_Generation becomes current, THE Desktop SHALL apply it with the Theme_Applier, which tweens every color variable over 400 ms, or writes the variables at once WHILE Reduced_Motion is set.
2. WHEN a Visual_Generation becomes current through a Look_Change other than a Look_Undo, THE Desktop SHALL give the replaced Visual_Generation the Visual_Status `fossil` with a Cause_Of_Death from the I18n_Catalog naming the new generation's name and "Gen N".
3. WHEN the user Restores a Visual_Generation, THE Desktop SHALL make it current with its stored genome unchanged, including its `id`, `gen`, `parents` and `locked` list, and post a Notification with a title and reason from the I18n_Catalog and an Undo.
4. WHEN the user presses the Look_Undo of a Look_Change that added a Visual_Generation, THE Desktop SHALL remove that Visual_Generation from the Visual_Lineage and make the replaced Visual_Generation current again with its former Visual_Status.
5. WHEN the user presses the Look_Undo of a Restore, THE Desktop SHALL make the replaced Visual_Generation current again and give the restored Visual_Generation back its former Visual_Status and Cause_Of_Death.
6. FOR ALL pairs of valid Visual_Genomes, applying the second with the Theme_Applier after the first and then applying the Look_Undo SHALL leave every CSS custom property on the root element, once the tween has settled or been interrupted, equal to its value before the second was applied (property).
7. IF the change of a Look_Undo is no longer the latest Look_Change, THEN THE Desktop SHALL do nothing and say so in the Notification with a line from the I18n_Catalog.
8. THE Desktop, the Kit, the Visual_DNA_Window and the Live_Preview SHALL change their look between Visual_Genomes only through CSS variables, with no branch on a genome's `id`, `name` or Visual_Origin.

### Requirement 15: Strings, voice and visual rules

**User Story:** As a user, I want the Visual DNA to sound like ClayOS and look right in every generation, so that the place where the look lives is itself polished.

#### Acceptance Criteria

1. THE Visual_DNA_Window and the Desktop SHALL take every user-facing string of this spec that is not a genome's `name` or `reason` from the I18n_Catalog, and show every `name` and `reason` as plain text.
2. THE I18n_Catalog SHALL hold, for each Typed_Error `code` the Visual_Client can receive and for each Rejection_Reason, a title of a few words and a reason of one sentence in the voice of `.kiro/steering/voice.md`.
3. THE Visual_DNA_Window SHALL take every color from a CSS variable, use font sizes only from the scale of `.kiro/steering/design-language.md`, keep spacing in multiples of 4px, and draw text only on color pairs that reach a WCAG AA contrast of at least 4.5:1 under every Shipped_Generation.
4. THE Visual_DNA_Window SHALL keep the system cursor, draw every icon as inline stroke SVG with a 1.8px stroke, and give every control an accessible name, a visible focus indicator, Tab-key reachability and a touch target of at least 44px by 44px.
5. THE Visual_Genome SHALL keep no cursor gene, and the Visual_Model_Output schema and the Gene_Editor SHALL offer none.
6. THE Visual_DNA_Window SHALL format dates and numbers with the platform's `Intl` API for the UI language.

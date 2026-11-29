# Requirements Document

## Introduction

This feature establishes the foundation of ClayOS: the framework-free core (`src/core/`), the project scaffolding, the shared strings catalog, the validation script, and a blank boot page that applies the default visual genome as CSS variables. It delivers no product UI beyond that blank page. Its purpose is to make every later spec (desktop shell, app birth, evolution engine, Visual DNA, and the extras) build on a working, type-safe, deterministic, local-first core.

Scope boundaries for this spec:

- In scope: project scaffolding and scripts; the app genome schema with readable errors and fallback templates; the visual genome schema, WCAG contrast function, AA check, and genome-to-CSS-variables generator; the local-first data store with profiles and read-only system sources plus an in-memory implementation; the injectable clock and seeded random generator; `en.json` as the single source of UI strings; the `validate` script; and a blank page that applies the default visual genome.
- Out of scope (later specs): AI provider and endpoints, kit rendering, desktop/shell UI, the evolution engine, and `es.json` (Spec 8).

The app genome format and the visual genome format defined in `.kiro/steering/genome-format.md` are the authoritative source of truth. The three existing visual genomes (`genomes/visual/arcilla-viva.json`, `dusk.json`, `library.json`) and the Power's example genome (`powers/clayos-genome/skills/write-app-genome/references/example-dev-news.json`) MUST pass the new schemas and the validate script; if any file does not match the authoritative format, the mismatch is reported rather than silently changing the schema.

## Glossary

- **ClayOS_Core**: the framework-free TypeScript modules under `src/core/`. It contains no DOM access, no React, and no network calls.
- **Build_Scaffold**: the project configuration and tooling (Astro, React, Tailwind CSS, GSAP, TypeScript in strict mode, the Vercel adapter, Vitest, and fast-check) plus the npm scripts.
- **App_Genome**: an app's JSON recipe as defined in `.kiro/steering/genome-format.md` (format 1): `format`, `id`, `species`, `gen`, `parents`, `born`, `request`, `purpose`, `environments`, `blocks`, optional `end`, `locked`, and `hypothesis`. A block of type `custom` also carries a `piece` reference to an AI-written piece; no other block type carries `piece`.
- **App_Genome_Validator**: the `src/core/genome/` module that parses and validates an App_Genome against its Zod schema.
- **Kit_Type**: one of the eight kit piece types `list`, `cards`, `table`, `chart`, `calendar`, `timer`, `form`, `text`, plus `custom` for an AI-written piece.
- **Fallback_Template**: a minimal valid App_Genome, one per Kit_Type, used when validation of a produced genome fails.
- **Visual_Genome**: the design-token JSON that themes the whole OS as defined in `.kiro/steering/genome-format.md` (format 1): `format`, `id`, optional `name`, `gen`, `parents`, `colors`, `type`, `shape`, `motion`, `locked`, and `reason`.
- **Visual_Genome_Validator**: the `src/core/visual/` module that parses and validates a Visual_Genome against its Zod schema.
- **Contrast_Function**: the function that computes the WCAG 2.1 contrast ratio between two colors.
- **Contrast_Checker**: the function that verifies a Visual_Genome meets WCAG AA (ratio of at least 4.5:1) for the required text pairs.
- **Required_Text_Pairs**: the color pairs that must meet AA, from `.kiro/steering/genome-format.md`: `ink`/`ground`, `ink`/`surface`, `muted`/`surface`, and `onAccent`/`accent`.
- **CSS_Variable_Generator**: the function that converts a Visual_Genome into the set of CSS custom properties (one per design token).
- **Default_Visual_Genome**: the Visual_Genome loaded from `genomes/visual/arcilla-viva.json`, the default species "Arcilla viva".
- **Data_Store**: the local-first shared data store under `src/core/store/`, defined by a storage interface with two implementations.
- **In_Memory_Store**: the implementation of the Data_Store interface that holds data in memory, used by tests.
- **IndexedDB_Store_Adapter**: the implementation of the Data_Store interface backed by IndexedDB; it is the only part of the store that accesses browser storage.
- **Collection**: a named, typed set of records inside a Profile.
- **System_Source_Collection**: a Collection fed by a system source (for the hackathon, `news`) that callers of the Data_Store can read but can never write or remove from; it is filled only through the System_Source_Feed.
- **System_Source_Feed**: a privileged capability, separate from the Data_Store interface given to apps, whose operation `feed(profileId, collection, records)` is the only way to fill a System_Source_Collection.
- **Profile**: an isolated namespace of Collections and records; the demo profile and each "Start your own" profile are separate Profiles.
- **Clock**: the injectable time source under `src/core/time/` that returns the current time.
- **Random_Generator**: the injectable seeded pseudorandom number generator under `src/core/time/`.
- **I18n_Catalog**: `src/i18n/en.json`, the single source of every user-facing UI string for this spec.
- **Validate_Script**: `scripts/validate.ts`, run by `npm run validate`.
- **Validation_Registry**: the explicit list of path pattern → schema entries that the Validate_Script uses to decide which JSON files it validates and which schema applies to each file.
- **Boot_Page**: the blank page served at `/os` from `src/pages/os/index.astro` that applies the Default_Visual_Genome as CSS variables and renders no other UI (`/` is reserved for the landing page in Spec 7).

## Requirements

### Requirement 1: Project scaffolding and scripts

**User Story:** As a ClayOS developer, I want the project scaffolded with the agreed stack and npm scripts, so that every later spec builds, tests, and validates with the same commands.

#### Acceptance Criteria

1. THE Build_Scaffold SHALL configure Astro with the Vercel adapter, React mounted as a client-only island, Tailwind CSS, GSAP, and TypeScript with `strict` set to `true`.
2. THE Build_Scaffold SHALL configure Vitest as the test runner and make fast-check available for property-based tests.
3. THE Build_Scaffold SHALL define the npm script `dev` that starts the Astro development server.
4. THE Build_Scaffold SHALL define the npm script `build` that produces the Vercel production build.
5. THE Build_Scaffold SHALL define the npm script `preview` that serves the production build locally.
6. THE Build_Scaffold SHALL define the npm script `test` that runs Vitest a single time without watch mode.
7. THE Build_Scaffold SHALL define the npm script `validate` that runs the Validate_Script.
8. THE Build_Scaffold SHALL place unit tests in files named `*.test.ts` and property-based tests in files named `*.prop.test.ts`, located next to the code under test.

### Requirement 2: Framework-free core boundary

**User Story:** As a ClayOS developer, I want the core to stay framework-free, so that it can later boot on a native ClayOS without a browser.

#### Acceptance Criteria

1. THE ClayOS_Core SHALL contain no import of React, no import from `src/shell/`, `src/kit/`, `src/ai/`, or `src/pages/`, and no direct DOM or `fetch` call.
2. WHERE browser storage access is required inside `src/core/store/`, THE Data_Store SHALL expose a storage interface and confine browser storage access to the IndexedDB_Store_Adapter.
3. THE Validate_Script SHALL report a failure WHEN a module under `src/core/` imports React or a module from `src/shell/`, `src/kit/`, `src/ai/`, or `src/pages/`.

### Requirement 3: App genome schema and validation

**User Story:** As a ClayOS developer, I want a Zod schema for the app genome that matches the open standard, so that only genomes that can render are accepted.

#### Acceptance Criteria

1. THE App_Genome_Validator SHALL accept an App_Genome whose fields match the format 1 structure defined in `.kiro/steering/genome-format.md`.
2. WHEN an App_Genome declares a block whose `type` is one of the nine allowed Kit_Type values, THE App_Genome_Validator SHALL accept that block type.
3. IF an App_Genome declares a block whose `type` is not one of the nine allowed Kit_Type values, THEN THE App_Genome_Validator SHALL reject the App_Genome.
4. IF an App_Genome contains fewer than 1 block or more than 12 blocks, THEN THE App_Genome_Validator SHALL reject the App_Genome.
5. IF an App_Genome contains a field not defined in the format 1 structure, THEN THE App_Genome_Validator SHALL reject the App_Genome.
6. THE App_Genome_Validator SHALL accept an App_Genome that declares an `end` condition with a `when` value and a `message` value.
7. THE App_Genome_Validator SHALL accept an App_Genome whose `parents` list contains two parent identifiers.
8. WHERE a block declares a `reads` or `writes` binding, THE App_Genome_Validator SHALL require the binding value to be a Collection name.
9. IF validation of an App_Genome fails, THEN THE App_Genome_Validator SHALL return an error that names each failing field and states the reason for each failure.
10. IF a block's `type` is `custom`, THEN THE App_Genome_Validator SHALL require a `piece` reference on that block.
11. IF a block whose `type` is not `custom` declares a `piece` reference, THEN THE App_Genome_Validator SHALL reject the App_Genome.
12. THE App_Genome_Validator SHALL accept an App_Genome whose `hypothesis` is either a string or `null`, as in the `.kiro/steering/genome-format.md` example.

### Requirement 4: App genome round-trip (property)

**User Story:** As a ClayOS developer, I want app genomes to survive serialization, so that genomes can be stored, sent, and reloaded without change.

#### Acceptance Criteria

1. FOR ALL valid App_Genome values, THE App_Genome_Validator SHALL parse the result of serializing that App_Genome to JSON into a genome equal to the original (round-trip property).

### Requirement 5: Fallback templates

**User Story:** As a ClayOS developer, I want one fallback template per kit piece, so that a failed genome can still render something valid.

#### Acceptance Criteria

1. THE App_Genome_Validator SHALL provide one Fallback_Template for each of the eight kit piece Kit_Type values `list`, `cards`, `table`, `chart`, `calendar`, `timer`, `form`, and `text`.
2. THE App_Genome_Validator SHALL produce each Fallback_Template as an App_Genome that the App_Genome_Validator accepts.

### Requirement 6: Visual genome schema and validation

**User Story:** As a ClayOS developer, I want a Zod schema for the visual genome that matches the open standard, so that only themeable, readable genomes are accepted.

#### Acceptance Criteria

1. THE Visual_Genome_Validator SHALL accept a Visual_Genome whose fields match the format 1 structure defined in `.kiro/steering/genome-format.md`.
2. IF a Visual_Genome contains a field not defined in the format 1 structure, THEN THE Visual_Genome_Validator SHALL reject the Visual_Genome.
3. THE Visual_Genome_Validator SHALL define no cursor gene at any level of the Visual_Genome schema (`.kiro/steering/genome-format.md`: there is no cursor gene).
4. THE Visual_Genome_Validator SHALL accept each of the three existing visual genomes `genomes/visual/arcilla-viva.json`, `genomes/visual/dusk.json`, and `genomes/visual/library.json`.

### Requirement 7: WCAG contrast function

**User Story:** As a ClayOS developer, I want a WCAG contrast function, so that the system can judge whether text is readable before any theme ships.

#### Acceptance Criteria

1. WHEN the Contrast_Function receives two colors, THE Contrast_Function SHALL return the WCAG 2.1 contrast ratio between those two colors.
2. FOR ALL color pairs, THE Contrast_Function SHALL return the same ratio for `Contrast(a, b)` as for `Contrast(b, a)` (symmetry property).
3. FOR ALL color pairs, THE Contrast_Function SHALL return a ratio greater than or equal to 1 and less than or equal to 21 (range property).

### Requirement 8: AA contrast check over text pairs

**User Story:** As a ClayOS developer, I want the AA check to cover exactly the required text pairs, so that every visual genome stays legible.

#### Acceptance Criteria

1. WHEN the Contrast_Checker receives a Visual_Genome, THE Contrast_Checker SHALL evaluate the Contrast_Function for each of the Required_Text_Pairs.
2. WHEN every Required_Text_Pair of a Visual_Genome has a contrast ratio greater than or equal to 4.5, THE Contrast_Checker SHALL report that Visual_Genome as passing.
3. IF any Required_Text_Pair of a Visual_Genome has a contrast ratio less than 4.5, THEN THE Contrast_Checker SHALL report that Visual_Genome as failing and name each failing pair.

### Requirement 9: Genome-to-CSS-variables generation

**User Story:** As a ClayOS developer, I want a visual genome turned into CSS variables, so that applying a theme only rewrites CSS variables and components never branch on the theme.

#### Acceptance Criteria

1. WHEN the CSS_Variable_Generator receives a Visual_Genome, THE CSS_Variable_Generator SHALL produce one CSS custom property for each design token in that Visual_Genome.
2. FOR ALL valid Visual_Genome values, THE CSS_Variable_Generator SHALL include every design token exactly once in the output (coverage property).
3. THE CSS_Variable_Generator SHALL produce no CSS custom property that sets a cursor.

### Requirement 10: Default visual genome loading and boot page

**User Story:** As a judge opening the project, I want a page that applies the default theme, so that the foundation is visibly wired end to end.

#### Acceptance Criteria

1. THE Visual_Genome_Validator SHALL load `genomes/visual/arcilla-viva.json` as the Default_Visual_Genome.
2. WHEN the Boot_Page loads, THE Boot_Page SHALL apply the CSS custom properties produced from the Default_Visual_Genome by the CSS_Variable_Generator.
3. THE Boot_Page SHALL render no user interface other than applying the Default_Visual_Genome as CSS variables.
4. THE Boot_Page SHALL set no custom cursor.
5. THE Boot_Page SHALL be served at the `/os` route from `src/pages/os/index.astro`.

### Requirement 11: Shared data store with typed collections and profiles

**User Story:** As a ClayOS developer, I want a local-first store with typed collections and separate profiles, so that apps read and write shared data privately on the device.

#### Acceptance Criteria

1. THE Data_Store SHALL expose typed Collections that callers read from and write to by Collection name.
2. THE Data_Store SHALL provide the In_Memory_Store implementation and the IndexedDB_Store_Adapter implementation of the same storage interface.
3. THE Data_Store SHALL keep each Profile's Collections and records in a namespace separate from every other Profile.
4. THE Data_Store SHALL provide the demo Profile and SHALL support creating additional "Start your own" Profiles.
5. WHEN a caller writes a record to a Collection in a Profile and then reads that record from the same Collection and Profile, THE Data_Store SHALL return a record equal to the one written (round-trip property).
6. IF a caller writes to a System_Source_Collection with `put` through the Data_Store interface, THEN THE Data_Store SHALL reject the write and leave that Collection unchanged.
7. WHEN a caller reads from a System_Source_Collection, THE Data_Store SHALL return the records of that Collection.
8. FOR ALL pairs of distinct Profiles, THE Data_Store SHALL return from one Profile no record written in the other Profile (isolation property).
9. THE Data_Store SHALL describe the Collections of a Profile (name, record fields, and whether it is a System_Source_Collection), so later specs can send the store schema to the AI at app birth.
10. WHEN a caller calls `defineCollection(profileId, schema)`, THE Data_Store SHALL create a typed Collection with that schema in that Profile.
11. FOR ALL Collection schemas, after a caller calls `defineCollection(profileId, schema)`, THE Data_Store SHALL include a descriptor equal to that schema in the Collection description of criterion 9 returned by `listCollections(profileId)` (define/list round-trip property).
12. WHEN a caller calls `remove(profileId, collection, id)` on a Collection that is not a System_Source_Collection, THE Data_Store SHALL delete the record with that id from that Collection in that Profile.
13. IF a caller calls `remove` on a System_Source_Collection through the Data_Store interface, THEN THE Data_Store SHALL reject the removal and leave that Collection unchanged.
14. FOR ALL records written to a Collection in a Profile, after a caller removes that record's id with `remove` from the same Collection and Profile, THE Data_Store SHALL return no record with that id on a read of that Collection in that Profile (remove property).
15. WHEN a caller calls `subscribe(profileId, collection, listener)` with a plain function as the listener, THE Data_Store SHALL register that listener for that Profile and Collection and return an unsubscribe function.
16. FOR ALL records written successfully with `put` to a Collection in a Profile, THE Data_Store SHALL notify each listener subscribed to that Collection in that Profile after the write (put notification property).
17. FOR ALL records deleted successfully with `remove` from a Collection in a Profile, THE Data_Store SHALL notify each listener subscribed to that Collection in that Profile after the deletion (remove notification property).
18. FOR ALL pairs of distinct Profile and Collection combinations, THE Data_Store SHALL withhold from a listener subscribed to one combination every notification for `put` and `remove` operations on the other combination (notification scope property).
19. WHEN a caller calls the unsubscribe function returned by `subscribe`, THE Data_Store SHALL withhold from that listener every notification for later `put` and `remove` operations.
20. WHEN `feed(profileId, collection, records)` is called for a System_Source_Collection, THE System_Source_Feed SHALL store those records in that Collection in that Profile.
21. THE System_Source_Feed SHALL be the only means of filling a System_Source_Collection.
22. THE System_Source_Feed SHALL be provided as a capability separate from the Data_Store interface given to apps.
23. FOR ALL lists of records, after the System_Source_Feed feeds that list into `news` in a Profile, THE Data_Store SHALL return each fed record on a read of `news` in that Profile (feed property).
24. FOR ALL records, after the System_Source_Feed has filled `news` in a Profile, THE Data_Store SHALL reject a `put` of that record to `news` in that Profile and leave `news` unchanged.
25. THE In_Memory_Store and THE IndexedDB_Store_Adapter SHALL each satisfy the same shared contract, consisting of every other acceptance criterion of this Requirement.

### Requirement 12: Deterministic clock and seeded random generator

**User Story:** As a ClayOS developer, I want an injectable clock and seeded random generator, so that the time slider can replay history deterministically and evolution can be tested.

#### Acceptance Criteria

1. THE Clock SHALL return the current time through an injectable interface that callers can replace with a fixed or scripted time source.
2. WHEN the Random_Generator is created with a seed, THE Random_Generator SHALL produce a pseudorandom sequence determined by that seed.
3. FOR ALL seeds, THE Random_Generator SHALL produce the same sequence of values on every run created from that seed (reproducibility property).
4. THE ClayOS_Core SHALL read time only through the Clock and randomness only through the Random_Generator.

### Requirement 13: UI string catalog

**User Story:** As a ClayOS developer, I want English UI strings in one catalog, so that every later spec draws its text from a single source and Spanish can be added in Spec 8.

#### Acceptance Criteria

1. THE I18n_Catalog SHALL provide the English value for every user-facing UI string introduced in this spec.
2. THE Build_Scaffold SHALL omit `src/i18n/es.json` from this spec, deferring Spanish to Spec 8.

### Requirement 14: Validate script

**User Story:** As a ClayOS developer, I want one validation command, so that invalid genomes, failing contrast, and custom cursors are caught before they ship.

#### Acceptance Criteria

1. WHEN the Validate_Script runs, THE Validate_Script SHALL validate each JSON file that matches a path pattern in the Validation_Registry against the schema that the Validation_Registry assigns to that pattern.
2. WHEN the Validate_Script runs, THE Validate_Script SHALL run the Contrast_Checker on every file that the Validation_Registry maps to the Visual_Genome schema and report a failure IF any Visual_Genome fails AA for a Required_Text_Pair.
3. IF any file under `src/` contains the text `cursor: url(`, `cursor: none`, or the Tailwind class `cursor-none`, THEN THE Validate_Script SHALL report a failure and name each offending file.
4. IF any JSON file matched by the Validation_Registry fails its assigned schema, THEN THE Validate_Script SHALL report a failure and name each offending file with the reason.
5. WHEN every file matched by the Validation_Registry passes its assigned schema, every Visual_Genome passes AA, no custom cursor is present, no `src/core/` module breaks the import boundary, and no forbidden time or randomness call is present, THE Validate_Script SHALL exit with a success status.
6. IF any existing JSON genome file does not match the format defined in `.kiro/steering/genome-format.md`, THEN THE Validate_Script SHALL report the mismatch rather than altering the schema to accept the file.
7. IF a file under `src/core/` outside `src/core/time/` calls `Date.now()`, `new Date()` with no arguments, or `Math.random()`, THEN THE Validate_Script SHALL report a failure and name the file.
8. THE Validation_Registry SHALL map the path pattern `genomes/visual/**` to the Visual_Genome schema.
9. THE Validation_Registry SHALL map the path patterns `genomes/apps/**`, `src/demo/genomes/**`, and `powers/**/references/**` to the App_Genome schema.
10. WHEN a JSON file under `genomes/`, `src/demo/`, or `powers/**/references/` matches no path pattern in the Validation_Registry, THE Validate_Script SHALL list that file as "not validated yet".
11. WHEN a JSON file under `genomes/`, `src/demo/`, or `powers/**/references/` matches no path pattern in the Validation_Registry, THE Validate_Script SHALL exclude that file from the failures that determine the exit status.
12. THE Validation_Registry SHALL allow a later spec to add a path pattern → schema entry without a change to the checks performed by the Validate_Script.

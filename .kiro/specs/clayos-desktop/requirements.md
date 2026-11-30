# Requirements Document

## Introduction

This feature (Spec 2) turns the blank boot page at `/os` into the ClayOS desktop: a window manager, a top bar, a dock, notifications, a request bar, the eight kit pieces in `src/kit/`, a kit gallery at `/os/kit`, and the GenomeRenderer that shows any valid app genome in a window. It follows `.kiro/steering/design-language.md` and the approved mockup `docs/design/desktop.png`, and it seeds the three demo genomes (7-Minute Workout, Spending, Dev News).

It builds on the Spec 1 core (`.kiro/specs/clayos-foundation/`) and reuses its names instead of redefining them: the app-facing `DataStore` (`read`, `put`, `remove`, `subscribe`, `defineCollection`) from `bootstrapStore`, `createIndexedDbStore` and `createInMemoryStore`; `DEMO_PROFILE_ID`; `toCssVariables`, `cssVariablesToRootRule`, `parseVisualGenome` and `DEFAULT_VISUAL_GENOME`; `parseAppGenome`, `AppGenomeSchema` and `KIT_TYPES`; `Clock` and `Random`; the idb-keyval backend in `src/shell/store/`; and `src/i18n/en.json`.

Scope boundaries:

- In scope: the desktop at `/os`; window open, focus, move, resize, close and side by side inside the viewport; top bar; dock; notifications; request bar that emits a request event; the eight kit pieces with their states and events; the kit gallery; the GenomeRenderer with store binding, end message and streaming without layout shift; GSAP motion for window open/close, block entrance and re-theme, with reduced-motion support; and the three demo genomes.
- Out of scope (later specs): AI birth and mutation endpoints; the evolution engine and fitness recording; Evolution lab and Fossil record contents (the dock opens placeholder windows); Visual DNA editing and visual mutation; choosing environments from the clock and calendar (the chip shows a default environment); the time slider; the Focused / Free option (this spec behaves as Focused); the sandbox host for AI-written `custom` pieces (a placeholder is shown); voice requests; the `/api/news` source; `es.json` (Spec 8); saving the window layout across reloads.

Correctness properties: this spec has exactly four, at Requirements 2.10, 3.6, 20.14 and 22.6. Every other acceptance criterion is checked by a few example tests per kit piece or by review. No other property tests are added.

Decisions taken where the inputs differ (open to change on review):

- App tiles show two-letter serif monograms, as in the mockup and `design-language.md`. The new app, Evolution lab and Fossil record tiles show drawn inline SVG icons.
- The mic button in the mockup is left out until voice requests (extra 18), and the Wi-Fi and battery icons are left out because the desktop has no real data for them. ClayOS never shows a control or reading it can't back.
- The demo genomes are first generation (`gen: 1`, no parents). Later generations come only from the real evolution engine run on simulated use (`product.md`), so the mockup's "Gen 4" is not hand-written here.
- No demo records are seeded: Spending starts empty, and Dev News stays empty until the news source spec feeds `news`.

## Glossary

- **Desktop**: the React island mounted at `/os` that holds the Top_Bar, the Work_Area with its Windows, the Notification_Center, the Request_Bar and the Dock.
- **Viewport**: the browser's visible area that the Desktop fills.
- **Work_Area**: the part of the Viewport below the Top_Bar where Windows are placed.
- **Window**: a movable, resizable frame in the Work_Area. An App_Window shows one app genome through the GenomeRenderer; a Placeholder_Window shows an entry point for a feature that arrives in a later spec.
- **Window_Manager**: the shell module that holds each Window's position, size, z-index and focus, and applies open, focus, move, resize, close and side-by-side operations.
- **Focused_Window**: the one Window that receives keyboard input and is drawn above every other Window. There is no Focused_Window when no Window is open.
- **Title_Bar**: the 48px strip at the top of a Window with the three dots, the App_Title and the Generation_Label.
- **Resize_Handle**: the control at a Window's bottom-right corner that the user drags to resize the Window.
- **App_Title**: an app's name, derived from the genome's `species`: hyphens become spaces, except a hyphen right after a word made only of digits, and each word starts with a capital letter (`7-minute-workout` → "7-Minute Workout", `dev-news` → "Dev News").
- **App_Monogram**: two letters for an app's App_Tile, taken from the words of the App_Title made only of letters: the first letter of each of the first two such words when there are two or more ("Dev News" → "Dn"), or the first two letters of the only such word ("7-Minute Workout" → "Wo", "Spending" → "Sp"), with the second letter lower-case. When no word is made only of letters, the first two characters of the App_Title.
- **Generation_Label**: the text at the right of an App_Window's Title_Bar with the genome's generation and the time since the genome's `born` instant.
- **Survival_Reason**: an optional one-sentence reason why the shown genome version survived selection, shown in the App_Window footer. No producer exists in this spec; the evolution engine supplies it later.
- **Top_Bar**: the bar at the top of the Viewport with the Wordmark, the Environment_Chip and the date and time.
- **Wordmark**: the ClayOS product name in the Top_Bar, taken from the I18n_Catalog.
- **Environment_Chip**: the pill in the Top_Bar with a colored dot, the Current_Environment's name and the time the Current_Environment started.
- **Current_Environment**: the environment the Environment_Chip shows. In this spec it is always the Default_Environment.
- **Default_Environment**: the environment the Desktop uses until environment selection arrives: a name from the I18n_Catalog, a dot colored from a CSS variable, and a start time equal to the moment the Desktop started.
- **Dock**: the floating bar centered at the bottom of the Viewport with the App_Tiles, the New_App_Tile, the Evolution_Lab_Tile and the Fossil_Record_Tile.
- **App_Tile**: a Dock button for one Installed_App, showing its App_Monogram.
- **New_App_Tile**: the dashed Dock button that sends the user to the Request_Bar.
- **Evolution_Lab_Tile**: the ink-colored Dock button that opens the Evolution lab Placeholder_Window.
- **Fossil_Record_Tile**: the Dock button that opens the Fossil record Placeholder_Window.
- **Installed_Apps**: the ordered list of app genomes the Dock shows. In this spec, the three Demo_Genomes.
- **Notification**: a card with a short title, a one-sentence reason, an optional undo action and an optional explanation shown by "Why this?".
- **Notification_Center**: the shell module that shows Notifications at the top right of the Work_Area.
- **Request_Bar**: the 64px-tall text field centered above the Dock, with a clay seed dot and the Suggestion_Chips below.
- **Suggestion_Chip**: a pill below the Request_Bar holding the text of a request the kit builds well.
- **Request_Event**: what the Request_Bar emits on a request: the trimmed request text, its source (`typed` or `suggestion`) and the Clock instant.
- **Request_Handler**: the function the Desktop is created with that receives every Request_Event. Birth (a later spec) replaces the default handler, which does nothing.
- **Kit**: the eight design pieces in `src/kit/`.
- **Kit_Piece**: one of `list`, `cards`, `table`, `chart`, `calendar`, `timer`, `form` and `text`, matching `KIT_TYPES` in `src/core/genome/kit-types.ts`. Named List_Piece, Cards_Piece, Table_Piece, Chart_Piece, Calendar_Piece, Timer_Piece, Form_Piece and Text_Piece below.
- **Piece_State**: the state a Kit_Piece is drawn in: `ready` (content), `empty` (a short line on what will appear and one action), `loading` (a skeleton in the piece's shape), `error` (one sentence in ClayOS's voice and a retry) or `ended` (the End_Message).
- **Kit_Event**: an event a Kit_Piece emits, of one of six types: `taskStarted`, `step`, `taskFinished`, `abandoned`, `undo` and `search`.
- **Keystroke_Burst**: a run of keystrokes in one field that ends after 1000 ms with no keystroke.
- **Find_Field**: a text field inside a List_Piece, Cards_Piece or Table_Piece that filters the shown records.
- **Write_Request**: a request from a Kit_Piece to the GenomeRenderer to `put` a record into, or `remove` a record from, the block's `writes` collection.
- **Retry_Request**: a request from a Kit_Piece in the `error` state to the GenomeRenderer to repeat the failed read or write.
- **Kit_Event_Sink**: the function the Desktop gives the GenomeRenderer to receive every Kit_Event. Fitness recording (a later spec) replaces the default sink, which does nothing.
- **GenomeRenderer**: the shell component that renders a valid app genome in an App_Window, one Kit_Piece per block, binds blocks to store collections and shows the End_Message.
- **Active_Profile**: the Profile the Desktop reads and writes. In this spec, the demo Profile (`DEMO_PROFILE_ID`).
- **End_Condition**: the `end.when` value of a genome. This spec supports `allRead` (reported by the Cards_Piece) and `timerDone` (reported by the Timer_Piece).
- **End_Message**: the `end.message` text of a genome.
- **Record_Instant**: a record's `at` field when the field holds a valid ISO 8601 instant.
- **Template_Expression**: a `{{...}}` placeholder in a Text_Piece template, of the form `{{count <collection>}}` or `{{sum <collection>.<field>}}`, each optionally followed by a period word `today` or `week`.
- **Kit_Gallery**: the page at `/os/kit` that shows every Kit_Piece in every Piece_State under every Visual_Genome in `genomes/visual/`.
- **Theme_Applier**: the shell module that applies a Visual_Genome at runtime by writing its CSS variables.
- **Visual_Genome**: a visual genome as defined in Spec 1 and `.kiro/steering/genome-format.md`.
- **Reduced_Motion**: the user's `prefers-reduced-motion: reduce` setting.
- **Demo_Genomes**: the three app genomes seeded in `src/demo/genomes/`: 7-Minute Workout, Spending and Dev News.
- **I18n_Catalog**: `src/i18n/en.json`, the single source of every user-facing UI string.
- **App_Content**: text that belongs to a genome (block props such as templates, placeholders, exercise names, and the End_Message) or to a store record. App_Content is data, not a UI string.

## Requirements

### Requirement 1: Desktop at /os

**User Story:** As a judge or a user, I want ClayOS to open as a desktop at `/os`, so that I use apps in windows the way I use an operating system.

#### Acceptance Criteria

1. THE Desktop SHALL be served at the `/os` route from `src/pages/os/index.astro`, mounted as one React island with `client:only="react"`.
2. THE `/os` page SHALL keep the build-time `:root` rule produced by `toCssVariables` and `cssVariablesToRootRule` from the `DEFAULT_VISUAL_GENOME`, so the first paint uses the default species before the Desktop loads.
3. THE `/os` page SHALL render the Desktop in place of the empty boot page of Spec 1 Requirement 10.3, while still meeting Spec 1 Requirements 10.1, 10.2, 10.4 and 10.5.
4. WHEN the Desktop starts, THE Desktop SHALL open its store with `createIndexedDbStore` over the idb-keyval backend from `src/shell/store/` and use the demo Profile as the Active_Profile.
5. IF opening the IndexedDB store rejects, THEN THE Desktop SHALL use a store from `createInMemoryStore` and post a Notification saying that changes last only until the tab closes.
6. THE Desktop SHALL give the GenomeRenderer only the app-facing `DataStore` face returned by the store bootstrap.
7. THE Desktop SHALL read time only through an injected `Clock` and randomness only through an injected `Random`.
8. WHEN the Desktop starts, THE Desktop SHALL show the Top_Bar, an empty Work_Area, the Request_Bar and the Dock.

### Requirement 2: Open, focus and close windows

**User Story:** As a user, I want to open, focus and close app windows, so that I can work with several apps at once.

#### Acceptance Criteria

1. WHEN the user presses the App_Tile of an app that has no open Window, THE Window_Manager SHALL open an App_Window for that app and make the new Window the Focused_Window.
2. WHEN the user presses the App_Tile of an app whose App_Window is open, THE Window_Manager SHALL make that App_Window the Focused_Window.
3. WHEN the user presses anywhere inside a Window that is not the Focused_Window, THE Window_Manager SHALL make that Window the Focused_Window.
4. WHEN a Window becomes the Focused_Window, THE Window_Manager SHALL give that Window a z-index higher than the z-index of every other open Window.
5. WHEN the user activates a Window's close control, THE Window_Manager SHALL remove that Window from the Work_Area.
6. WHEN the Focused_Window is closed while other Windows are open, THE Window_Manager SHALL make the open Window with the highest z-index the Focused_Window.
7. WHEN a Window opens while another Window is open, THE Window_Manager SHALL place the new Window 32px right of and 32px below the most recently opened open Window, clamped to the Work_Area.
8. WHEN a Window opens while no Window is open, THE Window_Manager SHALL place the new Window 32px right of and 32px below the top-left corner of the Work_Area, with a size of 560px by 480px clamped to the Work_Area.
9. WHILE the Work_Area is narrower than 640px, THE Window_Manager SHALL open each Window at the full width of the Work_Area.
10. FOR ALL sequences of open, focus, resize and close operations, THE Window_Manager SHALL keep the z-indexes of the open Windows pairwise distinct and hold at most one Focused_Window (property).

### Requirement 3: Move and resize inside the viewport

**User Story:** As a user, I want to move and resize windows without losing them off screen, so that every window stays reachable.

#### Acceptance Criteria

1. WHEN the user drags a Window's Title_Bar with a mouse, pen or touch pointer, THE Window_Manager SHALL move the Window by the pointer's displacement.
2. WHEN the user drags a Window's Resize_Handle, THE Window_Manager SHALL change the Window's width and height by the pointer's displacement.
3. THE Window_Manager SHALL keep each Window at least 320px wide and 200px tall, or as wide and as tall as the Work_Area when the Work_Area is smaller.
4. WHEN a move or a resize would place part of a Window outside the Work_Area, THE Window_Manager SHALL clamp the Window's position and size so the whole Window stays inside the Work_Area.
5. WHEN the Viewport changes size, THE Window_Manager SHALL clamp every open Window to the new Work_Area.
6. FOR ALL drag and resize operations, THE Window_Manager SHALL keep the Title_Bar of every Window inside the Viewport (property).

### Requirement 4: Side by side

**User Story:** As a user, I want to put two windows side by side, so that I can compare or use two apps together.

#### Acceptance Criteria

1. WHILE the Work_Area is at least 640px wide, WHEN the user releases a Title_Bar drag with the pointer within 16px of the left or right edge of the Work_Area, THE Window_Manager SHALL place the Window in that half of the Work_Area at the full height of the Work_Area.
2. THE Window_Manager SHALL provide a side-by-side operation that places two given open Windows in the left and right halves of the Work_Area at the full height of the Work_Area.
3. WHILE the Work_Area is narrower than 640px, THE Window_Manager SHALL place the two Windows of a side-by-side operation in the top and bottom halves of the Work_Area at the full width of the Work_Area.

### Requirement 5: Window chrome

**User Story:** As a user, I want each window to show what app it is and which generation I'm looking at, so that I know what evolved.

#### Acceptance Criteria

1. THE Window SHALL show a 48px Title_Bar with three dots at the left, the App_Title, and the Generation_Label at the right.
2. THE App_Window SHALL show the Generation_Label as the genome's generation and the time from the genome's `born` instant to the Clock's current instant, worded "Gen 4 · evolved 2 days ago" for a later generation and "Gen 1 · born 2 days ago" for the first generation, with the words from the I18n_Catalog.
3. THE Placeholder_Window SHALL show a title from the I18n_Catalog and no Generation_Label.
4. THE Window SHALL provide a close control with an accessible name from the I18n_Catalog and a touch target of at least 44px by 44px.
5. WHERE a Survival_Reason is supplied for the shown genome, THE App_Window SHALL show the Survival_Reason in a footer line under the content.
6. WHEN the content of a Window is taller than the Window's body, THE Window SHALL scroll the body vertically while the Title_Bar stays in place.
7. THE Window SHALL draw its surface, border, shadow and title-bar dots with colors from CSS variables, and round its corners with the `--clay-shape-radius` variable.

### Requirement 6: Top bar

**User Story:** As a user, I want a quiet top bar with the environment and the time, so that I know where I am and when.

#### Acceptance Criteria

1. THE Top_Bar SHALL sit at the top of the Viewport and show the Wordmark at the left, followed by the Environment_Chip.
2. THE Environment_Chip SHALL show a colored dot, the Current_Environment's name and the time the Current_Environment started.
3. THE Desktop SHALL use the Default_Environment as the Current_Environment.
4. THE Top_Bar SHALL show at the right the current date as short weekday, day and short month ("Thu 26 Nov") and the current time on a 24-hour clock without a leading zero ("7:42", "21:05"), in the device's local time zone, read from the Clock.
5. WHEN the minute of the Clock's current instant changes, THE Top_Bar SHALL show the new date and time within 1 second.

### Requirement 7: Dock

**User Story:** As a user, I want a dock with my apps and the system's entry points, so that I can open anything in one tap.

#### Acceptance Criteria

1. THE Dock SHALL float centered at the bottom of the Viewport on a translucent surface, drawn above every Window.
2. THE Dock SHALL show one App_Tile per Installed_App, in the order of the Installed_Apps, each with the app's App_Monogram in the display serif and a background from a CSS variable.
3. WHILE an app has an open App_Window, THE Dock SHALL show a dot in the accent color under that app's App_Tile.
4. THE Dock SHALL show the New_App_Tile with a dashed border and a drawn plus icon after the App_Tiles.
5. WHEN the user presses the New_App_Tile, THE Dock SHALL move keyboard focus to the Request_Bar's text field.
6. THE Dock SHALL show the Evolution_Lab_Tile on the ink color and the Fossil_Record_Tile after the New_App_Tile, each with a drawn icon.
7. WHEN the user presses the Evolution_Lab_Tile or the Fossil_Record_Tile, THE Window_Manager SHALL open that feature's Placeholder_Window, or make the open one the Focused_Window.
8. THE Placeholder_Window SHALL show one line from the I18n_Catalog, in ClayOS's voice, saying the feature arrives in a later version.
9. THE Dock SHALL give every tile an accessible name from the I18n_Catalog and a touch target of at least 44px by 44px.
10. WHILE the Dock is wider than the Viewport, THE Dock SHALL scroll its tiles horizontally.

### Requirement 8: Notifications

**User Story:** As a user, I want short notifications that say why something happened and let me undo it, so that the system never surprises me.

#### Acceptance Criteria

1. WHEN the shell posts a Notification, THE Notification_Center SHALL show the Notification at the top right of the Work_Area, above every Window, with the newest Notification first.
2. THE Notification SHALL show a short title and a one-sentence reason.
3. WHERE a Notification carries an undo action, THE Notification SHALL show an Undo button labeled from the I18n_Catalog.
4. WHEN the user presses a Notification's Undo button, THE Notification_Center SHALL run the Notification's undo action and remove the Notification.
5. WHERE a Notification carries an explanation, THE Notification SHALL show a "Why this?" button labeled from the I18n_Catalog.
6. WHEN the user presses a Notification's "Why this?" button, THE Notification SHALL show the explanation inside the Notification.
7. WHEN the user presses a Notification's dismiss control, THE Notification_Center SHALL remove the Notification.
8. WHILE more than three Notifications are posted, THE Notification_Center SHALL show the three newest.
9. WHEN a Notification appears, THE Notification_Center SHALL announce its title and reason through a polite live region.

### Requirement 9: Request bar

**User Story:** As a user, I want one place to ask for what I need, with suggestions that work well, so that I can start an app without knowing how.

#### Acceptance Criteria

1. THE Request_Bar SHALL be 64px tall, centered horizontally above the Dock, with a field-colored text field, a clay seed dot at the left and a placeholder from the I18n_Catalog.
2. WHEN the user submits the Request_Bar with text that holds a non-space character, THE Request_Bar SHALL emit a Request_Event with the trimmed text, the source `typed` and the Clock's current instant, and then clear the field.
3. IF the user submits the Request_Bar with an empty field or a field of only spaces, THEN THE Request_Bar SHALL keep the field as it is and emit no Request_Event.
4. THE Request_Bar SHALL limit its text field to 500 characters.
5. THE Request_Bar SHALL show three Suggestion_Chips below the field, with texts from the I18n_Catalog for requests the kit builds well (trackers, logs, timers, checklists, planners or digests).
6. WHEN the user presses a Suggestion_Chip, THE Request_Bar SHALL emit a Request_Event with the chip's text, the source `suggestion` and the Clock's current instant.
7. THE Desktop SHALL deliver each Request_Event to its Request_Handler.
8. WHILE the Viewport is narrower than 640px, THE Request_Bar SHALL span the Viewport width minus 16px on each side and wrap the Suggestion_Chips onto more lines.

### Requirement 10: Kit piece contract

**User Story:** As a ClayOS developer, I want every kit piece to render one genome block and only report what happens, so that the AI writes genomes, never code, and the shell stays in charge of data.

#### Acceptance Criteria

1. THE Kit SHALL provide one Kit_Piece in `src/kit/` for each of the eight values of `KIT_TYPES`: `list`, `cards`, `table`, `chart`, `calendar`, `timer`, `form` and `text`.
2. THE Kit_Piece SHALL render exactly one genome block from its inputs: the block, the records of the block's `reads` collection, the Piece_State, the End_Message when the genome has one, and the Clock.
3. THE Kit_Piece SHALL obtain data only through its inputs and change stored data only by emitting Write_Requests, with no import from `src/ai/`, `src/core/store/` or `src/shell/`.
4. THE Kit_Piece SHALL accept any JSON value in the block's `props`, use the props the piece defines, ignore the others, and use the piece's default for each defined prop that is missing or has the wrong shape.
5. THE Kit_Piece SHALL draw each of the five Piece_States: `ready`, `empty`, `loading`, `error` and `ended`.
6. WHILE in the `loading` state, THE Kit_Piece SHALL draw a skeleton in the piece's shape at the piece's minimum `ready` height, never a spinner alone.
7. WHILE in the `error` state, THE Kit_Piece SHALL show one sentence from the I18n_Catalog in ClayOS's voice and a retry button.
8. WHEN the user presses the retry button of a Kit_Piece, THE Kit_Piece SHALL emit a Retry_Request.
9. WHILE in the `ended` state, THE Kit_Piece SHALL show the End_Message.
10. THE Kit_Piece SHALL render App_Content as plain text, never as markup.
11. THE Kit_Piece SHALL take every color from a CSS variable and draw every icon as inline stroke SVG with a 1.8px stroke.

### Requirement 11: Kit events

**User Story:** As the future evolution engine, I want every piece to report tasks, steps and regrets in the same words, so that versions can be compared on fitness.

#### Acceptance Criteria

1. THE Kit_Piece SHALL emit Kit_Events only of the types `taskStarted`, `step`, `taskFinished`, `abandoned`, `undo` and `search`.
2. WHEN the user first interacts with a Kit_Piece after the Window opened, or after the piece's last `taskFinished`, THE Kit_Piece SHALL emit `taskStarted`.
3. WHEN the user presses a control of a Kit_Piece, THE Kit_Piece SHALL emit one `step`.
4. WHEN the user types in a field of a Kit_Piece, THE Kit_Piece SHALL emit one `step` per Keystroke_Burst.
5. WHEN a Kit_Piece completes the job its props describe, THE Kit_Piece SHALL emit `taskFinished`.
6. WHEN a Kit_Piece leaves the screen after emitting `taskStarted` and before emitting the matching `taskFinished`, THE Kit_Piece SHALL emit `abandoned`.
7. WHEN the user undoes an action in a Kit_Piece, THE Kit_Piece SHALL emit `undo`.
8. WHEN the user enters a query in a Find_Field, THE Kit_Piece SHALL emit one `search` per Keystroke_Burst in that field.
9. THE Kit_Piece SHALL emit a `step` only for input from the user, so changes made by the piece itself or by the store produce no `step`.

### Requirement 12: List piece

**User Story:** As a user, I want a list of my entries grouped the way I think about them, so that I see what I logged at a glance.

#### Acceptance Criteria

1. THE List_Piece SHALL render each record as a row with the first field of its `fields` prop as the label and the second field right-aligned in the mono typeface.
2. WHERE the `fields` prop is missing, THE List_Piece SHALL show the first two fields of each record other than `id` and `at`, in the record's key order.
3. WHERE the `groupBy` prop is `day`, THE List_Piece SHALL group rows under one heading per local calendar day of their Record_Instant, newest day first.
4. WHERE the `groupBy` prop names a record field, THE List_Piece SHALL group rows under one heading per value of that field.
5. WHERE the block's `writes` names the same collection as its `reads`, THE List_Piece SHALL show a remove control on each row.
6. WHEN the user presses a row's remove control, THE List_Piece SHALL emit a `remove` Write_Request for that record and show an Undo control for 10 seconds.
7. WHEN the user presses that Undo control, THE List_Piece SHALL emit a `put` Write_Request with the removed record and emit `undo`.
8. WHILE the bound collection holds more than 8 records, THE List_Piece SHALL show a Find_Field that keeps only rows whose shown values contain the query, ignoring case.
9. WHEN the bound collection holds no records, THE List_Piece SHALL draw the `empty` state.

### Requirement 13: Cards piece

**User Story:** As a user, I want a short digest of cards I can mark as read, so that I'm done when I've seen what matters.

#### Acceptance Criteria

1. THE Cards_Piece SHALL render up to `limit` records (default 7) as cards, with the first field of its `fields` prop (default `title`, `summary`, `source`) as the card title and the other fields below.
2. WHERE a record's `url` field holds an `http` or `https` URL, THE Cards_Piece SHALL make the card title a link that opens in a new tab with `rel="noopener noreferrer"`.
3. IF a record's `url` field holds a URL with any other scheme, THEN THE Cards_Piece SHALL show the card title as plain text.
4. WHERE the `markAsRead` prop is `true`, THE Cards_Piece SHALL show a mark-as-read control on each card.
5. WHEN the user presses a card's mark-as-read control, THE Cards_Piece SHALL draw that card as read for as long as the Window stays open.
6. WHEN every card the Cards_Piece rendered is read, THE Cards_Piece SHALL report the End_Condition `allRead` and emit `taskFinished`.
7. WHILE the bound collection holds more records than `limit`, THE Cards_Piece SHALL show a Find_Field that searches every record of the collection.
8. WHEN the bound collection holds no records, THE Cards_Piece SHALL draw the `empty` state.

### Requirement 14: Table piece

**User Story:** As a user, I want a table I can sort, so that I can compare entries by any column.

#### Acceptance Criteria

1. THE Table_Piece SHALL render a header row with one column per field of its `columns` prop and one row per record.
2. WHERE the `columns` prop is missing, THE Table_Piece SHALL use every field of the first record other than `id`, in that record's key order.
3. WHEN the user presses a column header, THE Table_Piece SHALL sort the rows by that column in ascending order, and in descending order on the next press of the same header.
4. THE Table_Piece SHALL right-align numeric values in the mono typeface.
5. WHILE the bound collection holds more than 8 records, THE Table_Piece SHALL show a Find_Field that keeps only rows with a value containing the query, ignoring case.
6. WHEN the bound collection holds no records, THE Table_Piece SHALL draw the `empty` state.

### Requirement 15: Chart piece

**User Story:** As a user, I want a small bar chart of recent days, so that I see the shape of my week without reading numbers.

#### Acceptance Criteria

1. THE Chart_Piece SHALL draw an inline SVG bar chart with one bar per local calendar day for the `days` days (default 7) ending on the Clock's current day, each bar the sum of the `field` prop (default `amount`) over the records whose Record_Instant falls on that day.
2. THE Chart_Piece SHALL draw the bar of the current day in the accent color and every other bar in the soft accent color.
3. THE Chart_Piece SHALL skip field values that are not finite numbers.
4. THE Chart_Piece SHALL provide a text alternative listing each day and its sum for assistive technology.
5. WHEN every bar sums to zero, THE Chart_Piece SHALL draw the `empty` state.

### Requirement 16: Calendar piece

**User Story:** As a user, I want my entries on a calendar, so that I see which days hold what.

#### Acceptance Criteria

1. WHERE the `view` prop is `week` or missing, THE Calendar_Piece SHALL show the Monday-to-Sunday week that holds the Clock's current day.
2. WHERE the `view` prop is `month`, THE Calendar_Piece SHALL show the month that holds the Clock's current day, in weeks starting on Monday.
3. THE Calendar_Piece SHALL mark the Clock's current day.
4. THE Calendar_Piece SHALL place each record that has a Record_Instant on its local calendar day, showing the record's `label` field, or its `title` field when it has no `label`.
5. WHEN the user presses a day, THE Calendar_Piece SHALL list that day's records below the grid.
6. WHEN no record has a Record_Instant inside the shown period, THE Calendar_Piece SHALL draw the grid with the `empty` state line below.

### Requirement 17: Timer piece

**User Story:** As a user doing a workout, I want a timer that moves on by itself, so that I never have to tap between exercises.

#### Acceptance Criteria

1. THE Timer_Piece SHALL show the current step's `label` in the display serif, the step's remaining time as `m:ss`, the step's `hint`, the position "Exercise 5 of 12", the next step's label, and the total time remaining with a progress bar.
2. WHEN the user presses the start control, THE Timer_Piece SHALL start counting down the first step, measuring elapsed time with the Clock.
3. WHILE counting, THE Timer_Piece SHALL show a remaining time within 1 second of the remaining time computed from the Clock.
4. WHEN the current step's remaining time reaches zero and the `autoAdvance` prop is `true` or missing, THE Timer_Piece SHALL start the next step without user input.
5. WHEN the user presses the pause, resume or skip control, THE Timer_Piece SHALL pause, resume or skip the current step.
6. WHEN the last step ends, THE Timer_Piece SHALL report the End_Condition `timerDone` and emit `taskFinished`.
7. IF the `steps` prop is missing, empty or holds no step with a `label` and a positive whole number of `seconds`, THEN THE Timer_Piece SHALL draw the `empty` state.

### Requirement 18: Form piece

**User Story:** As a user, I want to log an entry by typing it the way I'd say it, so that recording a coffee takes one line and one tap.

#### Acceptance Criteria

1. THE Form_Piece SHALL render one input per entry of its `fields` prop, each with its `placeholder`, and a submit button labeled from the I18n_Catalog.
2. WHEN the user submits the Form_Piece with every field holding a valid value, THE Form_Piece SHALL emit a `put` Write_Request with a new record whose `id` comes from the Random, whose `at` is the Clock's current instant, and which holds one value per field under the field's `name`.
3. WHERE a field's `kind` is `free-text` and its text ends with a number, THE Form_Piece SHALL also store the text before the number as `label` and the number as `amount` ("Coffee 180" → `label` "Coffee", `amount` 180).
4. WHERE a field's `kind` is `free-text` and its text ends with no number, THE Form_Piece SHALL also store the whole text as `label`.
5. IF the user submits the Form_Piece with a `number` field that holds no number, THEN THE Form_Piece SHALL show a message from the I18n_Catalog beside that field and emit no Write_Request.
6. IF the user submits the Form_Piece with every field empty, THEN THE Form_Piece SHALL emit no Write_Request.
7. WHEN the GenomeRenderer reports that the Form_Piece's write succeeded, THE Form_Piece SHALL emit `taskFinished`, clear its fields and show a confirmation with an Undo control for 10 seconds.
8. WHEN the user presses that Undo control, THE Form_Piece SHALL emit a `remove` Write_Request for the saved record and emit `undo`.
9. IF the block declares no `writes`, THEN THE Form_Piece SHALL draw the `error` state.

### Requirement 19: Text piece

**User Story:** As a user, I want a line of text that answers my question with a live number, so that I don't have to count anything myself.

#### Acceptance Criteria

1. THE Text_Piece SHALL render its `template` prop with each Template_Expression replaced by its value and every other character shown as written.
2. THE Text_Piece SHALL give `{{count <collection>}}` the number of records and `{{sum <collection>.<field>}}` the sum of that field's finite numeric values, over the records of the block's `reads` collection.
3. WHERE a Template_Expression ends with `today`, THE Text_Piece SHALL count only records whose Record_Instant falls on the Clock's current local day, plus the records with no Record_Instant.
4. WHERE a Template_Expression ends with `week`, THE Text_Piece SHALL count only records whose Record_Instant falls in the Monday-to-Sunday local week that holds the Clock's current day, plus the records with no Record_Instant.
5. THE Text_Piece SHALL format each value with the number grouping of the UI language.
6. IF a Template_Expression is malformed or names a collection other than the block's `reads`, THEN THE Text_Piece SHALL show an em dash (—) in its place.
7. WHERE the `template` prop is missing or empty, THE Text_Piece SHALL draw the `empty` state.

### Requirement 20: GenomeRenderer

**User Story:** As a user, I want any valid app to appear in a window bound to my data, so that what the system grows for me just works.

#### Acceptance Criteria

1. THE GenomeRenderer SHALL render the blocks of a valid app genome in their order inside the App_Window body, each with the Kit_Piece of the block's `type`.
2. WHEN a rendered block declares `reads`, THE GenomeRenderer SHALL read that collection from the DataStore in the Active_Profile, pass the records to the block's Kit_Piece, and draw the piece in the `loading` state until the first read settles.
3. WHEN the DataStore notifies a change to a collection a rendered block reads, THE GenomeRenderer SHALL read that collection again and pass the new records to every block that reads the collection.
4. WHEN an App_Window closes, THE GenomeRenderer SHALL call the unsubscribe function of every subscription the GenomeRenderer registered for that App_Window.
5. WHEN a Kit_Piece emits a Write_Request, THE GenomeRenderer SHALL apply the `put` or `remove` to the block's `writes` collection in the Active_Profile and report the outcome to the piece.
6. IF a read or a write of a block is rejected, THEN THE GenomeRenderer SHALL draw that block's Kit_Piece in the `error` state.
7. WHEN a Kit_Piece emits a Retry_Request, THE GenomeRenderer SHALL repeat the failed read or write of that block.
8. WHEN a Kit_Piece reports the End_Condition named by the genome's `end.when`, THE GenomeRenderer SHALL show the End_Message and draw every block of the genome in the `ended` state (the Focused behavior; the Focused / Free option arrives in a later spec).
9. IF the genome's `end.when` is a value no Kit_Piece reports, THEN THE GenomeRenderer SHALL keep the app running without an end.
10. WHERE a block's `type` is `custom`, THE GenomeRenderer SHALL show a line from the I18n_Catalog saying the piece is still growing, in place of the block.
11. WHEN a Kit_Piece emits a Kit_Event, THE GenomeRenderer SHALL deliver the event to the Kit_Event_Sink with the genome's `id`, the block's `id` and the Clock's current instant.
12. WHEN the user scrolls the App_Window body, THE GenomeRenderer SHALL deliver one `step` to the Kit_Event_Sink per scroll gesture, a gesture ending after 300 ms with no scroll movement.
13. IF the GenomeRenderer receives input that fails `parseAppGenome`, THEN THE GenomeRenderer SHALL show the `error` line "This app is still forming." from the I18n_Catalog and render no block.
14. FOR ALL valid app genomes, THE GenomeRenderer SHALL render the genome without throwing (property).

### Requirement 21: Streaming without layout shift

**User Story:** As a user watching an app being born, I want its blocks to appear one by one without anything jumping, so that birth feels calm.

#### Acceptance Criteria

1. WHEN the GenomeRenderer receives a genome whose block list extends the block list the GenomeRenderer is rendering, THE GenomeRenderer SHALL keep the rendered blocks mounted and append the new blocks after them.
2. WHEN blocks are appended, THE GenomeRenderer SHALL keep the vertical position of every block rendered before them unchanged.
3. WHEN blocks are appended, THE GenomeRenderer SHALL bring each new block in with the entrance motion of Requirement 23, 40 ms after the previous new block.

### Requirement 22: Kit gallery

**User Story:** As the person polishing ClayOS, I want every piece in every state under every visual generation on one page, so that anything that looks wrong is caught before it ships.

#### Acceptance Criteria

1. THE Kit_Gallery SHALL be served at the `/os/kit` route.
2. THE Kit_Gallery SHALL show one section per Visual_Genome file in `genomes/visual/`, found when the site is built, labeled with the genome's `name`, so a new file adds a section without a code change.
3. THE Kit_Gallery SHALL apply each section's CSS variables, produced by `toCssVariables`, to that section only.
4. THE Kit_Gallery SHALL show, in each section, every Kit_Piece in each of the five Piece_States, with sample blocks and records from gallery fixtures.
5. THE Kit_Gallery SHALL render with a fixed Clock and a fixed Random seed and deliver Kit_Events to a sink that does nothing, so every render of the page is the same.
6. FOR ALL Kit_Pieces, Piece_States and Visual_Genome files in `genomes/visual/`, THE Kit_Gallery SHALL render that piece in that state under that visual genome without throwing (property).

### Requirement 23: Motion

**User Story:** As a user, I want calm motion that respects my settings, so that the system feels alive without making me dizzy.

#### Acceptance Criteria

1. WHEN a Window opens, THE Desktop SHALL animate the Window with GSAP from scale 0.96 and opacity 0 to scale 1 and opacity 1, over the current Visual_Genome's `motion.durationMs` with the `power2.out` ease.
2. WHEN a Window closes, THE Desktop SHALL play the open animation in reverse before removing the Window from the screen.
3. WHEN a block enters a Window, THE Desktop SHALL animate the block from opacity 0 to opacity 1 over the current Visual_Genome's `motion.durationMs` with the `power2.out` ease.
4. WHILE Reduced_Motion is set, THE Desktop SHALL animate only opacity, with no scale or translation.
5. THE Desktop SHALL animate only the appearance of a Window and leave its position, size, z-index and focus as the Window_Manager sets them at the start of the animation.
6. WHILE the user drags a Title_Bar or a Resize_Handle, THE Desktop SHALL move or resize the Window with the pointer, without animation.

### Requirement 24: Runtime theme

**User Story:** As a user, I want the whole OS to change its look smoothly, so that a new visual generation feels like the same place.

#### Acceptance Criteria

1. THE Theme_Applier SHALL apply a Visual_Genome by writing the CSS custom properties produced by `toCssVariables` onto the document's root element.
2. WHEN the Theme_Applier applies a Visual_Genome while another Visual_Genome is applied, THE Theme_Applier SHALL tween each color variable from its old value to its new value over 400 ms.
3. WHEN the Theme_Applier applies a Visual_Genome, THE Theme_Applier SHALL write the type, shape and motion variables at the start of the tween.
4. WHEN the Desktop starts, THE Desktop SHALL apply the `DEFAULT_VISUAL_GENOME` with the Theme_Applier.
5. THE Desktop and the Kit SHALL change their look between Visual_Genomes only through CSS variables.
6. THE Desktop SHALL load the typefaces named by the type genes of the applied Visual_Genome (Instrument Serif, Geist and Geist Mono in the shipped genomes).

### Requirement 25: Demo genomes

**User Story:** As a judge, I want three very different apps ready in the dock, so that the desktop reads as an OS, not as one app.

#### Acceptance Criteria

1. THE Demo_Genomes SHALL be three files in `src/demo/genomes/`: `7-minute-workout-v1.json`, `spending-v1.json` and `dev-news-v1.json`.
2. THE Demo_Genomes SHALL each pass `parseAppGenome` and `npm run validate`, which routes `src/demo/genomes/**` to the app genome schema.
3. THE Demo_Genomes SHALL each be a first generation: `gen` 1, empty `parents`, and an `id` of the form `<species>-v1`.
4. THE 7-Minute Workout genome SHALL hold one `timer` block with the twelve exercises of the 7-minute workout, 30 seconds each with 10-second rests between them, and an `end` with the End_Condition `timerDone`.
5. THE Spending genome SHALL hold a `form` block with one `free-text` field (placeholder "Coffee 180") that writes `expenses`, a `text` block with the week's total, a `chart` block and a `list` block, each reading `expenses`.
6. THE Dev News genome SHALL hold a `text` block and a `cards` block with `markAsRead` set to `true`, both reading `news`, and an `end` with the End_Condition `allRead` and the End_Message "You're up to date.".
7. THE Desktop SHALL list the Demo_Genomes as the Installed_Apps in the order 7-Minute Workout, Spending, Dev News.
8. WHEN the Desktop starts, THE Desktop SHALL define the `expenses` collection with the fields `entry`, `label`, `amount` and `at` in the Active_Profile.

### Requirement 26: Visual, accessibility and language rules

**User Story:** As a user on any screen, I want the desktop to be readable, reachable and polished in every visual generation, so that nothing is built for someone else's setup.

#### Acceptance Criteria

1. THE Desktop and the Kit SHALL take every color, including shadows and the title-bar dots, from a CSS variable, with no color literal in `src/kit/` or `src/shell/`.
2. THE Desktop and the Kit SHALL keep the system cursor, with no `cursor: url(`, `cursor: none` or `cursor-none` anywhere in `src/`.
3. THE Desktop and the Kit SHALL draw text only on color pairs that reach a WCAG AA contrast of at least 4.5:1 under every Visual_Genome in `genomes/visual/`.
4. THE Desktop and the Kit SHALL give every interactive control a touch target of at least 44px by 44px.
5. THE Desktop and the Kit SHALL use font sizes only from the scale 12, 13, 14, 15, 17, 20, 26, 32, 46 and 60 px, and spacing in multiples of 4px.
6. THE Desktop and the Kit SHALL take every user-facing UI string from the I18n_Catalog, format dates and numbers with the platform's `Intl` API for the UI language, and show App_Content as stored.
7. THE Desktop and the Kit SHALL make every control reachable with the Tab key, show a visible focus indicator, and give every control an accessible name.
8. THE Desktop SHALL lay out without horizontal scrolling of the page at Viewport widths from 390px to 1440px.

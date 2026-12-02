# Requirements Document

## Introduction

This feature (Spec 7) finishes ClayOS for judges. It adds the Landing_Page at `/`, which is also the project website; the Judge_Tour that the first opening of `/os` shows; the installable full-screen PWA (Web_Manifest, ClayOS_Icons and a Service_Worker that caches the app shell and the bundled demo caches); `npm run simulate-week`, which runs the real Evolution_Engine, Look_Detector and Environment_Engine headless on a seeded Simulated_User of the three Demo_Genomes and writes the Simulated_Week to `src/demo/week/`; the loading of that Simulated_Week into the demo Profile; the Time_Slider labeled "Simulated week" in the Evolution_Lab; and a polish pass of `/`, `/os` and `/os/kit` against the polish checklist of `.kiro/steering/design-language.md`. It follows `.kiro/steering/product.md` (in particular "Honesty in the demo" and "Story rules"), `design-language.md`, `voice.md` and `security.md`.

It builds on Spec 1 (`.kiro/specs/clayos-foundation/`), Spec 2 (`.kiro/specs/clayos-desktop/`), Spec 3 (`.kiro/specs/clayos-birth/`), Spec 4 (`.kiro/specs/clayos-evolution/`), Spec 5 (`.kiro/specs/clayos-visual-dna/`) and Spec 6 (`.kiro/specs/clayos-adapt/`) and reuses their names instead of redefining them. Spec 6 is still being implemented in another session, so this spec relies on the interfaces its documents define (the Environment_Engine, Environment_State, Environment_Switch, Switch_Reason, LookHost, Memory, Memory_Window, Settings_Window, Device_Record, Own_Profile, Share_Window and Week_Summary), not on its code being complete.

Scope boundaries:

- In scope: the Landing_Page with the tagline, the pitch, "Open ClayOS", Install, the Phone_QR and the GitHub link; the Site_URL config value; the Judge_Tour with its Tour_Record and the Settings_Window control that reopens it; the Web_Manifest, the ClayOS_Icons, the iOS home-screen meta tags and the Service_Worker; the pure Simulation in `src/core/`, its Simulation_Config, the Simulate_Week_Script and its Record_Flag; the Simulated_Week file and its Validation_Registry entry; the Week_Incumbents added to the Demo_Path_Genomes of Spec 4; the Week_Seed that loads the Simulated_Week into the demo Profile; the Time_Slider; the Simulated_Labels; the polish pass and its Polish_Report; the README sections for the landing, the PWA and `simulate-week`; the Demo_Keeper_Run with every FAIL fixed.
- Out of scope: the Devpost text and the video; `es.json` (extra 17); hybrids (extra 16); voice requests (extra 18); AI-written `custom` pieces (extra 19); live phone sync (extra 20); the pilot itself; deploying to Vercel and setting the Site_URL to the real address, which are done by hand later; any change to the fitness formula, the Mutation_Operators, the Visual_Acceptance rules or the Environment rules.

Correctness properties: this spec has exactly two, at Requirements 8.7 (running the Simulation twice with the same seed produces the same lineage, fossils, visual generations and environment switches) and 7.6 (the Judge_Tour never shows again on its own once dismissed). Every other acceptance criterion is checked by a few example tests per surface or by review. Every test uses fakes (the Fake_AiProvider of Spec 3, an in-memory `DataStore`, a scripted `Clock`, a seeded `Random`, fixture Mutation_Cache_Entries and a fixture Simulated_Week); no test calls the Anthropic API, and no test reads the recorded files in `src/demo/cache/` or `src/demo/week/`.

Decisions taken where the inputs leave a gap (open to change on review):

- The request says "seeded simulated users". The demo Profile belongs to one person, so each run of the Simulation drives one Simulated_User, whose behavior comes from the Simulation_Config and the seed. A different seed is a different simulated user.
- No outcome is written by hand. The Simulation_Config describes only what the Simulated_User does (which app, when, how often, which look changes at night, when the user stops using an app). Every Selection, Fossil, Extinction, Visual_Generation and Environment_Switch in the Simulated_Week is what the Evolution_Engine, the Look_Detector and the Environment_Engine decided from that behavior.
- The Simulated_User's duration and steps for a Task are computed from the genome being used (its blocks and their order) and the seeded `Random`, so two versions of an app can really differ in fitness and the engine decides which one survives.
- The Simulation gets Mutation_Proposals only from recorded model output: the Mutation_Cache of Spec 4, keyed by Genome_Content_Key. When no entry answers, the Simulation's Mutation_Source answers with no proposal, and the Evolution_Engine waits as Spec 4 Requirement 10.9 says. A normal run makes no network call, so the same seed and the same cache files always give the same week. The Record_Flag (`npm run simulate-week -- --record`, run by hand with a key, like `npm run record-cache`) asks the real model once for each Incumbent the Simulation reaches without an entry, writes the entry to the Mutation_Cache, and answers the Simulation with it.
- After the Simulated_Week is loaded, the Incumbents in the demo Dock are the Week_Incumbents, not the first-generation Demo_Genomes, so "Mutate now" on them needs Mutation_Cache_Entries too. The Week_Incumbents join the Demo_Path_Genomes of Spec 4, the Record_Flag records their entries, and the demo-keeper agent's check 4 counts them. This widens Spec 4 Requirement 9.9: the Simulate_Week_Script in record mode may also write Mutation_Cache_Entries.
- The Simulation uses Compressed_Mode (Spec 4), runs in one fixed Simulation_Time_Zone from a fixed start instant (a Monday at 00:00), uses no calendar and no Study_Blocks, and reads no wall clock, so the Simulated_Week file holds no instant of when the script ran.
- The Simulated_Week ends with no running Trial, so loading it never leaves a Compressed_Mode Trial running in the live demo Profile.
- Loading the Simulated_Week moves every instant by a whole number of days (the Week_Shift), so the week ends on the day the judge opens ClayOS, local times of day in the Simulation_Time_Zone stay as simulated, and no species goes extinct on load because the week is old. The Week_Seed is written once per device and Simulated_Week id; a new build with a different Simulated_Week replaces the demo Profile's records with the new week.
- One demo app may go extinct in the Simulated_Week, so the demo Dock can show two of the three demo apps; the extinct one is in the Fossil_Record and can be revived. Because a born app could then take the `id` of a Fossil (`7-minute-workout-v1`), the Birth_Client's collision rule (Spec 3 Requirement 19.6) counts every genome `id` in the Population, Fossils included.
- The Time_Slider is a read-only playback inside the Evolution_Lab. Dragging or playing it changes what the Time_Slider shows (the Week_Events up to that instant, the Family_Tree as it stood then, and the look and Environment then) and never changes the live Desktop, the store or the Evolution_State.
- The Phone_QR encodes the URL of `/os` built from the Site_URL, so one scan opens ClayOS on the phone. Until the Site_URL is set, the Landing_Page shows a placeholder that says so, never a QR code for a made-up address.
- "Labeled everywhere": every surface that shows numbers or history from the Simulated_Week shows a Simulated_Label while the demo Profile is active. The Share_JSON of Spec 6 keeps its strict fields; in the demo Profile the Share_Window and the Share_Text say that the numbers come from the simulated week.
- The Tour_Record lives on the device outside every Profile, like the Device_Record, so dismissing the Judge_Tour holds for every Profile on that device. Reopening it from the Settings_Window shows it once more without clearing the dismissal.

## Glossary

- **Landing_Page**: the static page at `/` served from `src/pages/index.astro`, which is also the project website.
- **Tagline**: the sentence "An operating system made of clay: it molds itself to you." from `product.md`.
- **Pitch**: the sentences "Every operating system gives everyone the same apps. ClayOS grows its own for you, and keeps evolving them, and itself." from `product.md`.
- **Open_Link**: the "Open ClayOS" link on the Landing_Page that goes to `/os`.
- **Install_Control**: the Install button and its instructions on the Landing_Page.
- **Install_Prompt**: the `beforeinstallprompt` event a browser fires when it can install the PWA, and the prompt it shows when asked.
- **Install_Instructions**: plain steps from the I18n_Catalog for adding ClayOS to the home screen or the desktop when no Install_Prompt is available.
- **Site_URL**: the one config value, read when the site is built, that holds the public `https` address of ClayOS without a trailing slash. It is empty until the address is known.
- **OS_URL**: the Site_URL followed by `/os`.
- **Phone_QR**: the QR code on the Landing_Page, generated as inline SVG when the site is built, that encodes the OS_URL.
- **QR_Placeholder**: the box shown in place of the Phone_QR while the Site_URL is empty or is not an `https` URL, with a line from the I18n_Catalog saying the QR code appears once the site URL is set.
- **Repo_URL**: `https://github.com/nahuelalfonso3/clayos-kiroween`.
- **Web_Manifest**: the web app manifest of ClayOS, generated when the site is built.
- **ClayOS_Icons**: the app icons drawn for ClayOS as the project's own artwork: an SVG source, PNG icons of 192 and 512 pixels, a 512-pixel maskable PNG icon and a 180-pixel Apple touch icon, with no third-party mark.
- **Service_Worker**: the service worker of ClayOS, served from the site root with the scope `/`.
- **App_Shell**: the files the Landing_Page and the `/os` page need to render: their HTML, every JavaScript, CSS and font file the build emits for them, the Web_Manifest and the ClayOS_Icons. The bundled demo caches (Spec 3 Bundled_Cache with the Response_Cache, the news snapshot, the Mutation_Cache and the Visual_Cache) and the Simulated_Week travel inside the `/os` JavaScript.
- **Shell_Cache**: the Cache Storage entry, named after the build, in which the Service_Worker keeps the App_Shell.
- **Judge_Tour**: the guided start on `/os`, shown as the Judge_Tour_Card.
- **Judge_Tour_Card**: the dismissible, non-modal card titled "Try these 3 things" with the three Tour_Steps and a dismiss control.
- **Tour_Step**: one of the three entries of the Judge_Tour_Card: Ask_Step ("Ask for an app"), Mutate_Step ("Press Mutate now") and Visual_Step ("Change the Visual DNA").
- **Mutate_Ready_App**: the first Installed_App, in Dock order, whose Incumbent's Genome_Content_Key has a Mutation_Cache_Entry whose proposal the Mutation_Application accepts on that Incumbent.
- **Tour_Record**: the record kept on the device, outside every Profile, that says whether the Judge_Tour was dismissed on that device.
- **Tour_State**: the pure state of the Judge_Tour: whether the Judge_Tour_Card is visible and whether the Tour_Record says dismissed.
- **Tour_Action**: an input to the Tour_State: `osOpened` (the `/os` page loaded or reloaded), `profileSwitched`, `stepPressed`, `dismissed` or `reopened`.
- **Simulation**: the pure modules under `src/core/` that build the Simulated_Week by driving the Evolution_Engine, the Look_Detector, the Visual_Lineage and the Environment_Engine with the Simulated_User's use on a scripted Clock.
- **Simulated_User**: the simulated person whose use of the three Demo_Genomes the Simulation generates from the Simulation_Config and the seed.
- **Simulation_Config**: the one file in `src/core/` that holds the Simulated_User's behavior, the default seed, the Simulation_Time_Zone, the start instant (a Monday at 00:00 in the Simulation_Time_Zone), the length of 7 days and the Week_Minimums.
- **Simulation_Time_Zone**: the fixed IANA time zone the Simulation passes to the Look_Detector and the Environment_Engine.
- **Simulated_Use**: the Evolution_Engine inputs the Simulation generates for the Simulated_User: App_Window_Events and the Kit_Events `taskStarted`, `step`, `taskFinished`, `abandoned`, `undo` and `search`, the same inputs the Fitness_Recorder sends.
- **Simulated_Look_Change**: a hand edit of one Gene that the Simulated_User makes, which passes through Visual_Acceptance and yields a Look_Signal as Spec 5 Requirement 11 describes.
- **Simulation_Mutation_Source**: the Mutation_Source the Simulation runs with, which answers only from the Mutation_Cache and otherwise with no proposal.
- **Simulated_Week**: the file `src/demo/week/simulated-week.json` that the Simulate_Week_Script writes: its Simulated_Week_Id, the seed, the Simulation_Time_Zone, the start and end instants, the final records of the demo Profile (Specimens, Task_Records, Selections, Visual_Generations, Look_Signals, Look_Proposals, the Environment_State and the Environment_Use) and the Week_Events.
- **Simulated_Week_Id**: a hash of the Simulated_Week's content, stored in the file.
- **Week_Event**: one entry of the Simulated_Week timeline: its instant, its kind (`mutation`, `selection`, `extinction`, `visual` or `environment`), the ids it concerns, and the I18n_Catalog key and values of its sentence.
- **Week_Sentence**: the sentence a Week_Event shows, rendered from its key and values with the I18n_Catalog: for `mutation` the "vN is dividing into vM" title and the Hypothesis; for `selection` the Survival_Sentence; for `extinction` the extinction title and the Cause_Of_Death; for `visual` the Look_Proposal Notification title and reason of Spec 5 Requirement 13.4, or the hand-edit reason; for `environment` the Environment_Switch title and Switch_Reason.
- **Week_Minimums**: what every Simulated_Week must hold: at least two Selections, at least one Selection the Candidate won, at least one Fossil with a Cause_Of_Death, at least one Extinction, at least one Visual_Generation with the Visual_Origin `evolved`, and at least one Environment_Switch to `morning` and one to `night`.
- **Week_Incumbents**: the Incumbents of the living species at the end of the Simulated_Week.
- **Simulate_Week_Script**: `npm run simulate-week`, which runs `scripts/simulate-week.ts`.
- **Seed_Flag**: the optional `--seed=<n>` argument of the Simulate_Week_Script, a whole number from 0 to 4 294 967 295.
- **Record_Flag**: the optional `--record` argument of the Simulate_Week_Script.
- **Week_Seed**: the loading of the Simulated_Week into the demo Profile, and the record in the `demo-week` Collection that says which Simulated_Week_Id was loaded, when, with which Week_Shift, and the genome ids of the Specimens it brought.
- **Week_Shift**: the whole number of days added to every instant of the Simulated_Week when it is loaded: the smallest number that makes the week's end instant no later than the Clock's current instant.
- **Simulated_Specimen**: a Specimen whose genome `id` the Week_Seed lists.
- **Time_Slider**: the section of the Evolution_Lab, titled "Simulated week", that plays back the Week_Events.
- **Slider_Instant**: the instant inside the Simulated_Week that the Time_Slider shows.
- **Slider_View**: what the Time_Slider shows for a Slider_Instant: the Week_Events up to it, the Family_Tree of the shown Family as it stood then, and a Look_Swatch with the Environment then current.
- **Look_Swatch**: a small preview of the Visual_Generation current at the Slider_Instant, drawn with CSS variables scoped to the swatch, as the Live_Preview of Spec 5 is.
- **Simulated_Label**: the text "Simulated week" from the I18n_Catalog, and the line "Simulated week: the real engine, run on simulated use." from `voice.md` where a surface has room for it.
- **Polish_Checklist**: the "Polish checklist (before the freeze)" and "Hard rules" sections of `.kiro/steering/design-language.md`.
- **Polish_Report**: the file `.kiro/specs/clayos-judges/polish-report.md` that lists each Polish_Checklist item for `/`, `/os` and `/os/kit` with PASS or the fix made.
- **Demo_Keeper**: the `demo-keeper` agent defined in `.kiro/agents/demo-keeper.md`.
- **Demo_Keeper_Run**: one run of the Demo_Keeper with its report of PASS and FAIL items.
- **Demo_Keeper_Report**: the file `.kiro/specs/clayos-judges/demo-keeper-report.md` that holds the report of each Demo_Keeper_Run and the fix made for each FAIL.
- **Active_Profile**, **App_Content**, **App_Tile**, **App_Title**, **App_Window**, **Desktop**, **Demo_Genomes**, **Dock**, **Focused_Window**, **Generation_Label**, **GenomeRenderer**, **I18n_Catalog**, **Installed_Apps**, **Kit_Event**, **Kit_Gallery**, **Notification**, **Reduced_Motion**, **Request_Bar**, **Suggestion_Chip**, **Theme_Applier**, **Top_Bar**, **Viewport**, **Window**, **Window_Manager**, **Work_Area**: as defined in Spec 2.
- **AiProvider**, **Anthropic_Adapter**, **Answer_Origin**, **Birth_Client**, **Bundled_Cache**, **Demo_Daily_Ceiling**, **Demo_Path_Requests**, **Demo_Store_Schema**, **Fake_AiProvider**, **Health_Endpoint**, **Internal_Collections**, **Rate_Limiter**, **Record_Cache_Script**, **Response_Cache**: as defined in Spec 3, with the Internal_Collections extended by Requirement 12.
- **App_Window_Event**, **Cause_Of_Death**, **Compressed_Mode**, **Demo_Path_Genomes**, **Evolution_Engine**, **Evolution_Lab**, **Evolution_State**, **Extinction**, **Family**, **Family_Tree**, **Fitness_Summary**, **Fossil**, **Fossil_Record**, **Genome_Content_Key**, **Hypothesis**, **Incumbent**, **Candidate**, **Lineage_Graph**, **Mutated_Answer**, **Mutation_Application**, **Mutation_Cache**, **Mutation_Cache_Entry**, **Mutation_Pipeline**, **Mutation_Proposal**, **Mutation_Source**, **Population**, **Selection**, **Specimen**, **Specimen_Card**, **Specimen_Status**, **Survival_Sentence**, **Task_Record**, **Time_Recovered_Counter**, **Trial**: as defined in Spec 4, with the Demo_Path_Genomes extended by Requirement 11.
- **Gene**, **Live_Preview**, **Look_Detector**, **Look_Proposal**, **Look_Signal**, **Shipped_Generation**, **Visual_Acceptance**, **Visual_DNA_Window**, **Visual_Demo_Request**, **Visual_Generation**, **Visual_Lineage**, **Visual_Origin**: as defined in Spec 5.
- **Device_Record**, **Environment**, **Environment_Engine**, **Environment_State**, **Environment_Switch**, **Environment_Use**, **Fact_Source**, **Learned_Fact**, **LookHost**, **Memory**, **Memory_Window**, **Own_Profile**, **Settings_Window**, **Share_JSON**, **Share_Text**, **Share_Window**, **Switch_Reason**, **Week_Summary**: as defined in Spec 6.
- **Clock**, **Random**, **DEMO_PROFILE_ID**, **Profile**, **Collection**, **Validation_Registry**, **Validate_Script**, **Build_Scaffold**, **Visual_Genome**, **DEFAULT_VISUAL_GENOME**: as defined in Spec 1.

## Requirements

### Requirement 1: Landing page

**User Story:** As a judge, I want a first page that says what ClayOS is and opens it in one click, so that I can try it in 30 seconds without an account.

#### Acceptance Criteria

1. THE Landing_Page SHALL be served at the `/` route from `src/pages/index.astro` as a static page.
2. THE Landing_Page SHALL show the Tagline as its main heading in the display serif and the Pitch below it.
3. THE Landing_Page SHALL show the Open_Link as its primary action, labeled "Open ClayOS" from the I18n_Catalog, going to `/os` with no account, no login and no form.
4. THE Landing_Page SHALL show the three moments of `product.md` (an app born from a request, "Mutate now" with the Evolution lab, and the Visual DNA), one short line each from the I18n_Catalog.
5. THE Landing_Page SHALL say what ClayOS is today in one line from the I18n_Catalog: the OS layer running as an installable web app, never a kernel or a full operating system.
6. THE Landing_Page SHALL say in one line from the I18n_Catalog that the demo opens with a Simulated_Week produced by the real engine on simulated use.
7. THE Landing_Page SHALL show a link to the Repo_URL labeled from the I18n_Catalog, and the MIT license.
8. THE Landing_Page SHALL inline the `:root` rule produced by `toCssVariables` and `cssVariablesToRootRule` from the `DEFAULT_VISUAL_GENOME` and load Instrument Serif, Geist and Geist Mono, as the `/os` page does.
9. THE Landing_Page SHALL take every user-facing string from the I18n_Catalog and set the page title and description from it.
10. THE Landing_Page SHALL render its content without client JavaScript, except the Install_Control script and the Service_Worker registration.

### Requirement 2: Install from the landing page

**User Story:** As a judge on any browser, I want to install ClayOS from the landing page or be told how, so that it opens like a desktop and not like a web page.

#### Acceptance Criteria

1. WHEN the browser fires the Install_Prompt event on the Landing_Page, THE Install_Control SHALL keep the event and show an Install button labeled from the I18n_Catalog.
2. WHEN the user presses the Install button, THE Install_Control SHALL show the browser's Install_Prompt.
3. WHEN the browser reports that ClayOS was installed, THE Install_Control SHALL replace the Install button with a line from the I18n_Catalog saying ClayOS is installed.
4. WHILE no Install_Prompt event has fired, THE Install_Control SHALL show the Install_Instructions: the iOS steps ("Share, then Add to Home Screen") on iOS Safari, and the browser-menu steps on every other browser.
5. WHILE the Landing_Page runs in the `fullscreen` or `standalone` display mode, THE Install_Control SHALL show the line saying ClayOS is installed.
6. THE Install_Control SHALL give the Install button an accessible name, a visible focus indicator and a touch target of at least 44px by 44px.

### Requirement 3: QR code for phones

**User Story:** As a judge at a desk, I want to scan a code and open ClayOS on my phone, so that I can try it on both screens.

#### Acceptance Criteria

1. THE Site_URL SHALL be kept in exactly one config value that the Landing_Page, the Web_Manifest and the README read.
2. WHEN the site is built with a Site_URL that is an `https` URL, THE Landing_Page SHALL show the Phone_QR as inline SVG that encodes the OS_URL exactly.
3. THE Phone_QR SHALL be generated when the site is built, with no network request at build time or in the browser.
4. IF the Site_URL is empty or is not an `https` URL when the site is built, THEN THE Landing_Page SHALL show the QR_Placeholder in place of the Phone_QR and the Build_Scaffold SHALL print one warning line naming the Site_URL config value and finish with a success status.
5. THE Phone_QR SHALL be drawn with colors from CSS variables, with a quiet zone of at least 4 modules, and a text alternative from the I18n_Catalog that names the OS_URL.
6. THE Landing_Page SHALL show the OS_URL as text beside the Phone_QR.

### Requirement 4: Installable full-screen PWA

**User Story:** As a judge on a desktop or a phone, I want ClayOS installed to open full screen with no browser bar, so that it looks like an operating system.

#### Acceptance Criteria

1. THE Build_Scaffold SHALL emit the Web_Manifest with `name` "ClayOS", a `short_name`, the Tagline as `description`, `start_url` `/os`, `scope` `/`, `display` `fullscreen` and `display_override` `["fullscreen", "standalone"]`.
2. THE Web_Manifest SHALL take its `theme_color` and `background_color` from the `ground` color of the `DEFAULT_VISUAL_GENOME` when the site is built.
3. THE Web_Manifest SHALL list the ClayOS_Icons with their sizes, types and `purpose`, including the maskable icon.
4. THE ClayOS_Icons SHALL be the project's own drawing, kept in `public/` with an SVG source, holding no third-party trademark or logo.
5. THE Landing_Page and the `/os` page SHALL link the Web_Manifest, a `theme-color` meta tag, the SVG icon and the Apple touch icon, and the meta tags that make an iOS home-screen launch open with no browser bar.
6. THE Web_Manifest SHALL pass the installability rules of Chromium browsers: a name, a 192-pixel and a 512-pixel icon, a `start_url` inside the `scope`, and a `display` other than `browser`.

### Requirement 5: Offline app shell

**User Story:** As a judge with a weak connection, I want ClayOS and its demo to open from the device, so that the demo path never depends on the network.

#### Acceptance Criteria

1. THE Landing_Page and the `/os` page SHALL register the Service_Worker with the scope `/` WHERE the browser supports service workers.
2. WHEN the Service_Worker installs, THE Service_Worker SHALL store every file of the App_Shell in the Shell_Cache, from a list of files generated when the site is built.
3. WHEN the Service_Worker activates, THE Service_Worker SHALL delete every Cache Storage entry of ClayOS other than the current Shell_Cache.
4. WHEN a navigation to `/` or `/os` fails because the network is unreachable, THE Service_Worker SHALL answer with the page from the Shell_Cache.
5. WHEN a request for a file of the App_Shell arrives, THE Service_Worker SHALL answer from the Shell_Cache and fall back to the network when the file is missing there.
6. THE Service_Worker SHALL pass every request under `/api/` to the network without storing the response, so the endpoints and the clients' bundled caches keep their own fallbacks.
7. WHILE the network is unreachable after one visit, THE `/os` page SHALL open the demo Profile and answer the six Demo_Path_Requests, "Mutate now" on every Demo_Path_Genome and the Visual_Demo_Request from the Bundled_Cache.
8. THE Service_Worker SHALL make no request to any origin other than the site's own.

### Requirement 6: Judge tour

**User Story:** As a judge opening ClayOS for the first time, I want three things to try, each one tap away, so that I see the three wow moments without reading anything.

#### Acceptance Criteria

1. WHEN `/os` opens and the Tour_Record does not say dismissed, THE Desktop SHALL show the Judge_Tour_Card in the Work_Area, above every Window and below the Notifications.
2. THE Judge_Tour_Card SHALL show the title "Try these 3 things", the Ask_Step, the Mutate_Step and the Visual_Step, each with one line from the I18n_Catalog, and a dismiss control with an accessible name.
3. WHEN the user presses the Ask_Step, THE Desktop SHALL move keyboard focus to the Request_Bar's text field with the Suggestion_Chips in view.
4. WHEN the user presses the Mutate_Step, THE Window_Manager SHALL open the App_Window of the Mutate_Ready_App, or make the open one the Focused_Window, and THE Desktop SHALL move keyboard focus to that window's "Mutate now" control.
5. IF no Installed_App is a Mutate_Ready_App when the user presses the Mutate_Step, THEN THE Desktop SHALL move keyboard focus to the Request_Bar and show a line from the I18n_Catalog saying to grow an app first and then press "Mutate now".
6. WHEN the user presses the Visual_Step, THE Window_Manager SHALL open the Visual_DNA_Window, or make the open one the Focused_Window.
7. WHILE the Judge_Tour_Card is visible, THE Desktop SHALL keep every other control of the Desktop usable, so the Judge_Tour_Card never blocks the Desktop.
8. THE Judge_Tour_Card SHALL stay visible after a Tour_Step is pressed, until the user dismisses it.
9. WHILE the Viewport is narrower than 640px, THE Judge_Tour_Card SHALL span the Work_Area width minus 16px on each side and stay clear of the Request_Bar and the Dock.

### Requirement 7: The tour remembers its dismissal

**User Story:** As a judge, I want the tour gone for good once I close it, and back only if I ask for it, so that it never nags me.

#### Acceptance Criteria

1. WHEN the user presses the dismiss control of the Judge_Tour_Card, THE Desktop SHALL hide the Judge_Tour_Card and write the Tour_Record as dismissed.
2. THE Tour_Record SHALL be kept on the device outside every Profile, so the dismissal holds for the demo Profile and the Own_Profile alike.
3. IF writing the Tour_Record fails, THEN THE Desktop SHALL keep the Judge_Tour_Card hidden until the `/os` page is closed.
4. THE Settings_Window SHALL show a "Show the judge tour" control labeled from the I18n_Catalog after the "Share my week" control of Spec 6 Requirement 14.3.
5. WHEN the user presses "Show the judge tour", THE Desktop SHALL show the Judge_Tour_Card and leave the Tour_Record as dismissed.
6. FOR ALL sequences of Tour_Actions that hold a `dismissed` action, THE Tour_State SHALL make the Judge_Tour_Card visible after that `dismissed` action only through a `reopened` action, and no `osOpened`, `profileSwitched` or `stepPressed` action SHALL make the Judge_Tour_Card visible (property).
7. THE Tour_State SHALL be computed by one pure function of the Tour_Record and the Tour_Action, apart from its storage, so criterion 6 is tested without a browser.

### Requirement 8: A pure, deterministic simulation

**User Story:** As the ClayOS team, I want the simulated week produced by the real engines and the same every time for one seed, so that the demo history is honest and replayable.

#### Acceptance Criteria

1. THE Simulation SHALL live under `src/core/` and contain no import of React, no import from `src/shell/`, `src/kit/`, `src/ai/` or `src/pages/`, and no DOM, `fetch` or browser storage access, so it runs in Node with no browser globals.
2. THE Simulation SHALL read time only from a scripted Clock that starts at the start instant of the Simulation_Config, and randomness only from a `Random` created from the seed.
3. THE Simulation SHALL feed the Simulated_Use to the Evolution_Engine through the Spec 4 evolution loop in Compressed_Mode, with the Simulation_Mutation_Source as its Mutation_Source.
4. THE Simulation SHALL run the Look_Detector after each Simulated_Look_Change and apply each accepted Look_Proposal to the Visual_Lineage, as Spec 5 Requirements 13.1 to 13.5 describe, with the Simulation_Time_Zone.
5. THE Simulation SHALL run the Environment_Engine at each simulated minute tick with the Simulation_Time_Zone and no Study_Block, and wear each Environment's look through Visual_Acceptance and the Visual_Lineage, as Spec 6 Requirement 7 describes.
6. THE Simulation SHALL compute each Simulated_Use Task's duration and steps from the blocks of the genome in use and the seeded `Random`, so the Evolution_Engine, not the Simulation_Config, decides every Selection.
7. FOR ALL seeds, running the Simulation twice with the same seed, the same Simulation_Config, the same Demo_Genomes and the same Mutation_Cache SHALL produce the same Simulated_Week: the same Lineage_Graph, the same Fossils with the same Causes_Of_Death, the same Visual_Generations and the same Environment_Switches, serialized to the same bytes (property).
8. THE Simulation_Mutation_Source SHALL answer an Incumbent with the proposal of the Mutation_Cache_Entry for its Genome_Content_Key, and with no proposal when the Mutation_Cache holds no such entry.
9. THE Simulation SHALL end with no running Trial.

### Requirement 9: What the simulated week holds

**User Story:** As a judge, I want the demo's history to show a real week of evolution, with an extinction and a change of look, and to be told it is simulated, so that I see evolution and know where it came from.

#### Acceptance Criteria

1. THE Simulated_Week SHALL hold the final records of the demo Profile produced by the Simulation, the Week_Events in time order, the seed, the Simulation_Time_Zone, the start and end instants and the Simulated_Week_Id.
2. THE Simulated_Week SHALL hold one Week_Event for each accepted mutation, each Selection, each Extinction, each Visual_Generation added to the Visual_Lineage and each Environment_Switch of the run, with the I18n_Catalog key and values of its Week_Sentence.
3. THE Simulated_Week SHALL meet the Week_Minimums.
4. THE Simulated_Week SHALL hold only records and Week_Events produced by the Simulation, and no instant read from the wall clock.
5. THE Validation_Registry SHALL map `src/demo/week/**` to the Simulated_Week schema, which checks every genome with `AppGenomeSchema`, every Visual_Genome with `VisualGenomeSchema` and `checkAa`, every Mutation_Proposal record and every Week_Event key against the I18n_Catalog, without changing the schema of any existing path.
6. THE Simulated_Week SHALL be the only file in `src/demo/` that holds Specimens, Task_Records, Selections, Look_Signals, Look_Proposals or Environment_Switches of the demo Profile, so it replaces every hand-made demo history.

### Requirement 10: The simulate-week script

**User Story:** As the ClayOS team, I want one command that writes the demo week and tells me what happened in it, so that the demo history is regenerated, never edited.

#### Acceptance Criteria

1. THE Simulate_Week_Script SHALL run the Simulation with the seed of the Seed_Flag, or the default seed of the Simulation_Config when the Seed_Flag is absent, and write the Simulated_Week to `src/demo/week/simulated-week.json`.
2. IF the Seed_Flag holds a value that is not a whole number from 0 to 4 294 967 295, THEN THE Simulate_Week_Script SHALL print the accepted form and exit with a non-zero status before running the Simulation or writing any file.
3. IF the Simulated_Week of a run misses one of the Week_Minimums, THEN THE Simulate_Week_Script SHALL leave the existing Simulated_Week file unchanged, name each missing minimum in the report, and exit with a non-zero status after printing the report.
4. THE Simulate_Week_Script SHALL print a report with the seed, the number of Selections, Fossils, Extinctions, Visual_Generations and Environment_Switches, each Week_Incumbent with whether a Mutation_Cache_Entry answers it, and whether the Simulated_Week file was written.
5. WHILE the Record_Flag is absent, THE Simulate_Week_Script SHALL make no network request and leave `ANTHROPIC_API_KEY` unread.
6. THE Simulate_Week_Script SHALL use the fixed Simulation_Config start instant, so two runs on different days with the same seed write the same bytes.

### Requirement 11: Mutation cache for the simulated week

**User Story:** As a judge, I want "Mutate now" to work from cache on every app of the demo week, so that the second wow moment never depends on the network after the week is loaded.

#### Acceptance Criteria

1. THE Demo_Path_Genomes SHALL consist of the nine genomes of Spec 4 and the Week_Incumbents.
2. WHILE the Record_Flag is set, WHEN the Simulation asks the Simulation_Mutation_Source for an Incumbent that has no Mutation_Cache_Entry, THE Simulate_Week_Script SHALL send that Incumbent once to the Mutation_Pipeline in-process with the Anthropic_Adapter, a Fitness_Summary of the Incumbent's Task_Records and the Demo_Store_Schema, skipping the Rate_Limiter, the daily caps and the Demo_Daily_Ceiling, and answer the Simulation with the result.
3. WHILE the Record_Flag is set, WHEN the Simulation ends, THE Simulate_Week_Script SHALL send each Week_Incumbent that has no Mutation_Cache_Entry once to the Mutation_Pipeline in the same way.
4. WHEN the Mutation_Pipeline answers a request of criteria 2 or 3 with a Mutated_Answer whose Answer_Origin is `model` or `fallback-model`, THE Simulate_Week_Script SHALL write the Mutation_Cache_Entry to `src/demo/cache/mutate/` with the Genome_Content_Key, the genome `id`, the Mutation_Proposal, `recordedWith` set to the model the AiProvider reported, and `recordedAt` set to the instant of recording in ISO 8601 UTC, as Spec 4 Requirement 9.6 describes.
5. IF the Record_Flag is set and `ANTHROPIC_API_KEY` is empty, THEN THE Simulate_Week_Script SHALL print that recording needs the key and exit with a non-zero status before running the Simulation or writing any file.
6. THE Mutation_Cache SHALL hold only Mutation_Cache_Entries written by the Record_Cache_Script or by the Simulate_Week_Script with the Record_Flag, from the Mutation_Pipeline's model output.
7. THE Demo_Keeper's check 4 in `.kiro/agents/demo-keeper.md` SHALL require one Mutation_Cache_Entry for each distinct Genome_Content_Key of the Demo_Path_Genomes, including the Week_Incumbents read from the Simulated_Week, and name `npm run simulate-week -- --record` as the fix for a missing Week_Incumbent entry.

### Requirement 12: The simulated week in the demo profile

**User Story:** As a judge, I want the demo to open with a week of history already lived, so that the family trees, fossils and time slider have something to show on my first visit.

#### Acceptance Criteria

1. WHEN the Desktop opens a Profile, THE Desktop SHALL define the Collection `demo-week` in that Profile.
2. THE Internal_Collections SHALL consist of the Internal_Collections of Spec 6 Requirement 1.2 and `demo-week`, so no genome can bind to `demo-week` and no client sends it to a model.
3. WHEN the Desktop opens the demo Profile and the `demo-week` Collection holds no Week_Seed with the bundled Simulated_Week_Id, THE Desktop SHALL replace the demo Profile's `specimens`, `tasks`, `selections`, `visuals`, `look-signals`, `environment` and `environment-use` records with the records of the bundled Simulated_Week moved by the Week_Shift, then write the Week_Seed.
4. THE Week_Shift SHALL move every instant of the loaded records by the same whole number of days, so the end instant of the Simulated_Week falls within the 24 hours before the Clock's current instant.
5. WHEN the Week_Seed is written, THE Desktop SHALL load the Evolution_State, the Visual_Lineage and the Environment_State from the stored records and post no Notification for any event inside the Simulated_Week.
6. WHILE the Active_Profile is an Own_Profile, THE Desktop SHALL write no Simulated_Week record to that Profile.
7. THE Desktop SHALL give the Birth_Client the genome `id` of every Specimen in the Population, Fossils included, in place of the Installed_App ids of Spec 3 Requirement 19.6, so a born app never takes the `id` of a Fossil.
8. WHEN the Week_Seed has been written, THE Memory_Window SHALL list the Learned_Facts the Memory computes from the loaded records, each with its Fact_Source.
9. THE Desktop SHALL bundle the Simulated_Week into the client build, so loading it needs no network.

### Requirement 13: Time slider

**User Story:** As a judge, I want to drag through the simulated week and watch apps mutate, survive, go extinct and change their look, so that a week of evolution fits in a few seconds.

#### Acceptance Criteria

1. WHILE the Active_Profile is the demo Profile and holds a Week_Seed, THE Evolution_Lab SHALL show the Time_Slider titled with the Simulated_Label, with the line "Simulated week: the real engine, run on simulated use." from the I18n_Catalog.
2. THE Time_Slider SHALL show a range control from the start to the end of the Simulated_Week with one tick per simulated day labeled "Day 1" to "Day 7", a play and pause control, and the Slider_Instant as its day and its time in the Simulation_Time_Zone.
3. WHEN the user drags the range control or moves it with the arrow keys, THE Time_Slider SHALL set the Slider_Instant and show the Slider_View for it within 100 ms.
4. WHEN the user presses play, THE Time_Slider SHALL advance the Slider_Instant from its position to the end of the Simulated_Week over 30 seconds with GSAP, and stop at the end.
5. THE Slider_View SHALL list the Week_Events up to the Slider_Instant, newest first, each with its day, its time, a drawn icon for its kind and its Week_Sentence as plain text.
6. THE Slider_View SHALL draw the Family_Tree of the shown Family with only the Specimens that had entered the Population by the Slider_Instant, each with the Specimen_Status it held at that instant.
7. WHEN the Slider_Instant passes an `extinction` Week_Event of the shown Family, THE Slider_View SHALL draw the extinct nodes with the extinction motion of Spec 4 Requirement 13.5, or a fade WHILE Reduced_Motion is set.
8. THE Slider_View SHALL show the Look_Swatch of the Visual_Generation current at the Slider_Instant and the name of the Environment current at that instant.
9. THE Time_Slider SHALL compute the Slider_View with one pure function in `src/core/time/` from the Simulated_Week and the Slider_Instant.
10. THE Time_Slider SHALL leave the Desktop's look, Windows, store records and Evolution_State unchanged and emit no Kit_Event, whatever Slider_Instant it shows.
11. THE Time_Slider SHALL give the range control an accessible name and value text naming the day and time, keyboard control with the arrow, Home and End keys, and a touch target of at least 44px tall.
12. WHILE Reduced_Motion is set, THE Time_Slider SHALL change the Slider_View with fades only.
13. WHEN the Evolution_Lab opens with the Time_Slider, THE Time_Slider SHALL start at the end of the Simulated_Week.

### Requirement 14: Honest labels for the simulated week

**User Story:** As a judge, I want every number and story that comes from the simulated week marked as simulated, so that I never mistake it for real use.

#### Acceptance Criteria

1. WHILE the Active_Profile is the demo Profile and holds a Week_Seed, THE Evolution_Lab SHALL show the Simulated_Label beside its title.
2. WHILE the Specimen_Card shows a Simulated_Specimen, THE Specimen_Card SHALL show the Simulated_Label beside its Born row and its "Why it survived" section.
3. WHILE an App_Window shows a Simulated_Specimen, THE Generation_Label SHALL end with the Simulated_Label.
4. WHILE the Active_Profile is the demo Profile and holds a Week_Seed, THE Time_Recovered_Counter SHALL show the Simulated_Label with its estimate.
5. WHILE the Active_Profile is the demo Profile and holds a Week_Seed, THE Memory_Window SHALL show a line from the I18n_Catalog saying its facts come from the simulated week.
6. WHILE the Active_Profile is the demo Profile and holds a Week_Seed, THE Share_Window SHALL show a line from the I18n_Catalog saying the numbers come from the simulated week and that pilot testers use "Start your own ClayOS", and THE Share_Text SHALL start with the Simulated_Label.
7. THE Landing_Page, the README and every Week_Sentence surface SHALL call the demo history a simulated week and never present it as real use or as a pilot result.

### Requirement 15: Polish pass

**User Story:** As the person polishing ClayOS before the freeze, I want every page checked against the design checklist and fixed, so that judges see nothing broken.

#### Acceptance Criteria

1. THE Landing_Page, the Desktop at `/os` and the Kit_Gallery at `/os/kit` SHALL take every color from a CSS variable and draw text only on color pairs that reach a WCAG AA contrast of at least 4.5:1 under every Shipped_Generation.
2. THE Landing_Page, the Desktop and the Kit_Gallery SHALL use font sizes only from the scale 12, 13, 14, 15, 17, 20, 26, 32, 46 and 60 px, and spacing in multiples of 4px.
3. THE Landing_Page, the Desktop and the Kit_Gallery SHALL show a visible focus indicator on every focusable control, with a contrast of at least 3:1 against its background under every Shipped_Generation.
4. THE Landing_Page, the Desktop and the Kit_Gallery SHALL give every interactive control a touch target of at least 44px by 44px.
5. WHILE Reduced_Motion is set, THE Landing_Page, the Desktop and the Kit_Gallery SHALL animate only opacity.
6. THE Landing_Page, the Desktop and the Kit_Gallery SHALL load their fonts and reserve the space of every block, so neither the first paint, a font swap nor a genome streaming in shifts the position of content already shown.
7. THE Landing_Page, the Desktop and the Kit_Gallery SHALL lay out without horizontal scrolling of the page at Viewport widths from 390px to 1440px.
8. THE Validate_Script SHALL report a failure for `cursor: url(`, `cursor: none` or `cursor-none` in any file under `src/` or `public/`, so the system cursor stays on every page.
9. THE Polish_Report SHALL list each Polish_Checklist item for `/`, `/os` and `/os/kit` under each Shipped_Generation with PASS or the fix made, and hold no open item.

### Requirement 16: Strings, voice and visual rules

**User Story:** As a judge, I want the new surfaces to sound and look like the rest of ClayOS, so that the finish feels like one system.

#### Acceptance Criteria

1. THE Landing_Page, the Install_Control, the Judge_Tour_Card and the Time_Slider SHALL take every user-facing string from the I18n_Catalog and show every App_Title, Hypothesis, Survival_Sentence, Switch_Reason and generation name as plain text.
2. THE I18n_Catalog SHALL hold every string of this spec in the voice of `.kiro/steering/voice.md`: a title of a few words and at most one sentence of reason, with no streaks, no guilt and no badges.
3. THE Landing_Page, the Judge_Tour_Card and the Time_Slider SHALL draw every icon as inline stroke SVG with a 1.8px stroke and no emoji.
4. THE Landing_Page, the Judge_Tour_Card and the Time_Slider SHALL give every control an accessible name, Tab-key reachability and a visible focus indicator.
5. THE Landing_Page, the Judge_Tour_Card and the Time_Slider SHALL format dates, times and numbers with the platform's `Intl` API for the UI language, with times on a 24-hour clock without a leading zero.
6. THE Landing_Page, the Web_Manifest, the ClayOS_Icons and the Service_Worker SHALL use only assets the project has rights to: Google Fonts under the OFL and the project's own drawings.

### Requirement 17: Documentation

**User Story:** As the person who maintains ClayOS, I want the new commands and settings written down, so that the week and the QR code can be regenerated without guesswork.

#### Acceptance Criteria

1. THE `README.md` SHALL say where the Site_URL config value lives and that the Phone_QR shows the QR_Placeholder until the value is set.
2. THE `README.md` SHALL describe `npm run simulate-week`, the Seed_Flag and the Record_Flag, and state that the demo week is produced by the real engines on simulated use and never written by hand.
3. THE `README.md` SHALL give the order for refreshing the recorded demo: `npm run record-cache`, then `npm run simulate-week -- --record`, then `npm run validate`.
4. THE `README.md` SHALL say how to install ClayOS as a full-screen app on a desktop browser and on a phone.

### Requirement 18: Demo keeper and completion

**User Story:** As the ClayOS team, I want the judges' demo path checked by the demo keeper and every failure fixed before this spec is done, so that the three wow moments never fail in judging.

#### Acceptance Criteria

1. WHEN every other requirement of this spec is implemented, THE Demo_Keeper_Report SHALL hold the report of a Demo_Keeper_Run made on that code, with PASS or FAIL and the evidence for each check.
2. IF a Demo_Keeper_Run reports a FAIL, THEN THE Demo_Keeper_Report SHALL record the smallest fix applied for that FAIL, followed by the report of a new Demo_Keeper_Run made after the fix.
3. THE latest Demo_Keeper_Run in the Demo_Keeper_Report SHALL report PASS for every check before this spec is marked complete.
4. WHEN the latest Demo_Keeper_Run reports PASS for every check, THE Build_Scaffold SHALL finish `npm run build`, `npm test` and `npm run validate` each with a success status on the same code.

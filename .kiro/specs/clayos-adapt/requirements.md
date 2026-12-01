# Requirements Document

## Introduction

This feature (Spec 6) makes ClayOS adapt to the moment and gets it ready for real people. It adds Environments (Everyday, Morning, Study and Night) chosen from the clock and from a calendar the user imports as an `.ics` file, each deciding which apps come first and which visual generation is worn, with a reason and an Undo on every switch; the Memory_Window ("What I know about you"), which lists every Learned_Fact with its source and date and lets the user edit or delete it; the Focused / Free option as a system setting with a per-app override; "Start your own ClayOS", an empty Own_Profile with Pilot_Mode on; "Share my week", anonymous aggregate numbers the user copies by hand; the pilot note `docs/PILOT.md`; and deployment readiness: a working Vercel build and the deploy steps and environment variables in `README.md`.

It builds on Spec 1 (`.kiro/specs/clayos-foundation/`), Spec 2 (`.kiro/specs/clayos-desktop/`), Spec 3 (`.kiro/specs/clayos-birth/`), Spec 4 (`.kiro/specs/clayos-evolution/`) and Spec 5 (`.kiro/specs/clayos-visual-dna/`) and reuses their names instead of redefining them: the `DataStore`, Collections, Profiles, `DEMO_PROFILE_ID`, `createProfile`, `Clock`, `Random`, `parseVisualGenome`, `checkAa`, the Validation_Registry and the Validate_Script from Spec 1; the Desktop, Top_Bar, Environment_Chip, Current_Environment, Default_Environment, Dock, App_Tile, Installed_Apps, Window_Manager, App_Window, Title_Bar, Work_Area, Notification (with its undo action and its "Why this?" explanation), Notification_Center, GenomeRenderer, End_Condition, End_Message, Theme_Applier, Reduced_Motion and the I18n_Catalog from Spec 2; the Spend_Guard, Usage_Store, "Start your own" Profile ids and their daily caps, Cache_Only_Mode, the Health_Endpoint, the Internal_Collections and Unborn_Species from Spec 3; the Evolution_Engine, Evolution_State, Fitness_Recorder, Task_Record, Fitness_Summary, Fitness_Score (`fitnessScore`), Fitness_Mode, Selection, Survival_Sentence, Specimen, Cause_Of_Death, Pilot_Mode, Trial, Weekly_Time_Recovered and the Time_Recovered_Counter from Spec 4; and the LookHost, Visual_Acceptance, Visual_Candidate, Gene_Change, Locked_Gene, Visual_Lineage, Visual_Generation, Visual_Status, Restore, Look_Change, Look_Undo, Look_Signal, Look_Proposal, Look_Detector and Night_Window from Spec 5.

Scope boundaries:

- In scope: the pure Environment_Engine and Environment_Config in `src/core/environments/`; the ICS_Parser in `src/core/environments/`; calendar import and removal on the device; the Environment_Host in `src/shell/` that applies switches, posts their Notifications and wears looks through the LookHost; Featured_Apps in the Dock and the First_Up_Row; pins, holds and Undo; the Environment_Menu on the Environment_Chip; Environment_Use counts recorded by the Fitness_Recorder; the pure Memory module in `src/core/memory/` and the Memory_Window; the Settings_Window with the Focused / Free switch, the calendar import, the profile controls and the entry points to the Memory_Window and the Share_Window; the Window_Menu with the per-app Focused / Free override; the Effective_Mode passed to the Spec 4 Fitness_Score and Selection and to the GenomeRenderer's end behavior; "Start your own ClayOS" and the switch back to the demo; "Share my week"; `docs/PILOT.md`; a working `npm run build` and the deploy section of `README.md`.
- Out of scope (later specs): the time slider and `npm run simulate-week` (Spec 4 placed the time slider in Spec 6; this spec leaves it out as requested and only keeps the Environment_Engine replayable headless); the landing page, the judge tour and the installable PWA; `es.json`; hybrids; voice requests; AI-written `custom` pieces; live phone sync; a user toggle for Pilot_Mode; deleting an Own_Profile; deploying, creating a Vercel project and setting environment variables in Vercel, which are done by hand later.

Correctness properties: this spec has exactly five, at Requirements 4.7 (every Environment_Switch has a non-empty one-sentence reason and an Undo), 11.9 (deleting a Learned_Fact removes it and everything derived from it), 13.6 (a per-app override wins over the system setting for that app only), 15.9 (a new Own_Profile holds no Demo_Data) and 17.8 (Share my week holds no raw event, item title or typed text). Every other acceptance criterion is checked by a few example tests per surface or by review. Every test uses fakes (the Fake_AiProvider of Spec 3, an in-memory `DataStore`, a scripted `Clock`, a seeded `Random`) and never calls the Anthropic API.

Decisions taken where the inputs leave a gap (open to change on review):

- The four Environments are fixed: Everyday (the Spec 2 Default_Environment), Morning, Study and Night. Morning and Night come from the clock (Morning 05:00 to 10:00, Night the Spec 5 Night_Window 21:00 to 05:00); Study comes only from Study_Blocks in an imported calendar. The priority is Pin, then Hold, then a Study_Block, then Night, then Morning, then Everyday.
- A calendar event counts as a Study_Block when it is a timed event (not all-day) whose `SUMMARY` or `CATEGORIES` holds one of the Study_Words of the Environment_Config as a whole word, ignoring case. ClayOS keeps only the start and end instants of each Study_Block; titles, descriptions, places, attendees and every other event are dropped once the file is parsed, so the calendar holds no user text on the device after import.
- The ICS_Parser reads a subset of RFC 5545: `VEVENT` with `DTSTART`, `DTEND` or `DURATION`, `SUMMARY`, `CATEGORIES`, `RRULE` with `FREQ=DAILY` or `FREQ=WEEKLY` and `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` and `WKST` (which only sets the week start of a weekly rule with `BYDAY` and an `INTERVAL` greater than 1), and `EXDATE`; UTC times, `TZID` times with IANA zone names, and floating times read in the device time zone. Occurrences are expanded from the import instant to 180 days after it. Anything else is skipped and counted in the import report. ClayOS never exports a calendar, so there is no printer. The testing budget fixes the five properties above, so the ICS_Parser gets example tests only, with no round-trip property.
- Undoing an Environment_Switch returns to the previous Environment and holds it while the Environment_Engine would still decide the undone Environment. Without the Hold, the next minute tick would switch right back.
- The Environment is decided when the Desktop opens, too, so a judge who opens the demo at 22:00 lands in Night, wearing Dusk, with a Notification and an Undo. Picking a generation and asking for a look keep working as in Spec 5; the pick becomes Night's Look_Habit.
- An Environment wears a look through the LookHost and Visual_Acceptance. The LookHost builds the Wear_Candidate (the current Visual_Genome with every Gene set to the target generation's value) and runs Visual_Acceptance on it. Only when it is accepted does the LookHost Restore the target generation; a `no-change` result means the look is already worn; any other rejection keeps the current look, and the Notification's "Why this?" explanation says which Locked_Gene kept it. So a wear never changes a Locked_Gene and never ships a look that fails AA.
- An Environment_Wear sets the replaced generation aside with the Visual_Status `available` instead of `fossil`: being put away for the night is not a death. This widens Spec 5's `available` status, which meant only "a Shipped_Generation never applied".
- Everyday and Morning wear the Home_Look; Study wears `visual-library` and Night wears `visual-dusk` by default. A user Look_Change (an accepted hand edit, a picked generation, or an accepted asked mutation) while Study or Night is current teaches that Environment's Look_Habit; one made while Everyday or Morning is current sets the Home_Look. A Look_Proposal applied by the Look_Detector teaches nothing.
- Featured_Apps of an Environment are the apps the user set for it (App_Rule), then the apps learned for it from use (App_Habit: at least 3 Tasks started while that Environment was current within the last 14 days), then the apps whose genome lists it in `environments`. The Dock shows them first. While no Window is open, the Work_Area shows up to three of them in a First_Up_Row. Everyday has no Featured_Apps.
- Learned_Facts are computed from stored Evidence, not stored as separate records. Deleting a Learned_Fact deletes its Evidence and every Derived_Item, or the fact would be learned again from the same data. Deleting is final: the Memory_Window asks for confirmation, naming what goes with the fact, and offers no Undo, because an Undo would mean keeping the data.
- Editing is offered where the fact is a rule the user can correct: an App_Habit or App_Rule (which Environment the app comes first in, or none) and a Look_Habit (which generation the Environment wears). Measurements (Look_Signals, Look_Proposals and Fitness_Patterns) can only be deleted, because an edited measurement would feed the Evolution_Engine numbers that never happened.
- Deleting a Fitness_Pattern removes the species' Task_Records and turns that species' Selections into Forgotten_Selections: they keep the genome ids, the instant and the modes, so the Lineage_Graph and the Fossil record stay whole (Spec 4 never deletes fossils), and drop their Fitness_Summaries and their numbers. A running Trial of that species continues with zero Tasks counted for both versions.
- Deleting a Look_Proposal removes the `evolved` Visual_Generation it produced and every Visual_Generation born on the device that descends from it. When the current generation is among them, the nearest remaining ancestor becomes current, or `visual-arcilla-viva` when none remains.
- The calendar is something the user gave, not something ClayOS learned, so it is managed in the Settings_Window (import and remove), not in the Memory_Window.
- The Focused / Free mode of a species is resolved when it is used: the Selection of a species uses that species' Effective_Mode at the instant the Selection is decided, and the GenomeRenderer reads it each time it decides whether to draw the End_Message.
- A device holds at most one Own_Profile. "Start your own ClayOS" creates it once; afterwards the Settings_Window offers to open it. The Active_Profile id is remembered on the device in a Device_Record outside every Profile. Collection schemas are structure, not data, so an Own_Profile defines the same Collections as the demo Profile, all empty.
- "Median minutes per app" is one number: for each app with at least one Task in the Share_Week, the minutes of all its Tasks added up, and the median of those totals. Per-app numbers would need app names, which come from the user's requests.
- `.env.example` says `CLAYOS_CACHE_ONLY` is set "to 1", while the server reads only the value `true` (Spec 3). The README documents `true` and the comment in `.env.example` is corrected to match.

## Glossary

- **Environment**: one of the four contexts `everyday`, `morning`, `study` and `night`, each with a name from the I18n_Catalog and a dot color from a CSS variable.
- **Everyday_Environment**: the `everyday` Environment, which is the Spec 2 Default_Environment ("Everyday").
- **Environment_Config**: the one file in `src/core/environments/` that holds the Morning_Window (05:00 to 10:00 local time), the Night_Window reference, the Study_Words, the App_Habit thresholds (3 Tasks in 14 days), the import limits (1 048 576 bytes, 180 days, 2 000 Study_Blocks), the Default_Looks and the First_Up limit (3).
- **Morning_Window**: the local hours from 05:00 to 10:00, in the time zone given to the Environment_Engine.
- **Study_Words**: the list of words in the Environment_Config that mark a calendar event as study (such as "study", "class", "lecture", "exam", "seminar", "lesson", "homework", "revision").
- **Study_Block**: the start and end instants of one occurrence of a timed calendar event whose `SUMMARY` or `CATEGORIES` holds a Study_Word as a whole word, ignoring case. A Study_Block holds no text.
- **ICS_Parser**: the pure function in `src/core/environments/` that turns the text of an `.ics` file into Study_Blocks and an Import_Report, under the subset of RFC 5545 named in the decisions.
- **Import_Report**: what the ICS_Parser returns besides the Study_Blocks: the number of events read, the number of Study_Blocks found, and the number of events or rules skipped.
- **Calendar_Import**: reading one `.ics` file the user picks, on the device, with the ICS_Parser, and saving its Study_Blocks in place of any earlier ones.
- **Pin**: an Environment the user chose to keep current until unpinned.
- **Hold**: the Environment kept current after the user undid an Environment_Switch, together with the Environment that was undone. A Hold ends when the Environment_Engine decides an Environment other than the undone one.
- **Environment_Input**: what the Environment_Engine decides from: an instant, a time zone, the Study_Blocks, the Pin, the Hold and the previous Environment.
- **Environment_Decision**: what the Environment_Engine returns for an Environment_Input: an Environment, its Switch_Cause and the values the reason quotes (such as the end time of a Study_Block).
- **Switch_Cause**: why an Environment is decided: `pin`, `unpin`, `calendar` (a Study_Block is running), `block-ended` (a Study_Block just ended), `clock-night`, `clock-morning` or `clock-day` (none of the others applies).
- **Environment_Engine**: the pure functions in `src/core/environments/` that decide an Environment_Decision from an Environment_Input and turn a change of decision into an Environment_Switch. They import nothing from `src/shell/`, `src/kit/`, `src/ai/` or `src/pages/` and read time only from the instant they are given.
- **Environment_State**: the stored state of the Environments for one Profile: the Current_Environment and the instant it started, the Pin, the Hold, the Home_Look, the Look_Habits and the App_Rules.
- **Environment_Switch**: a change of the Current_Environment made by the Environment_Engine, by a Pin or by an unpin, with the previous Environment, the new Environment, the Switch_Cause, the values the reason quotes, the instant and an Undo action. Undoing a switch is not itself an Environment_Switch.
- **Switch_Reason**: the one sentence, built from the I18n_Catalog and the values of an Environment_Switch, that says why the switch happened ("Study block in your calendar until 18:00.").
- **Environment_Host**: the shell module in `src/shell/` that owns the Environment_State of the Active_Profile, runs the Environment_Engine, posts Environment_Switch Notifications and asks the LookHost to wear looks.
- **Environment_Menu**: the menu that opens from the Environment_Chip, with the Switch_Reason of the Current_Environment, one Pin choice per Environment and an unpin choice.
- **Environment_Use**: a record of how many Tasks of one species started while one Environment was current on one local day, saved by the Fitness_Recorder.
- **App_Habit**: an Environment learned for a species from Environment_Use: at least 3 Tasks of the species started while that Environment (other than Everyday) was current within the last 14 days.
- **App_Rule**: an Environment the user set for a species by editing a Learned_Fact, or the choice "none", which overrides every App_Habit and every `environments` entry of that species.
- **Featured_Apps**: for an Environment other than Everyday, the Installed_Apps with an App_Rule for it, then those with an App_Habit for it, then those whose genome lists it in `environments`, each group in the order of its Environment_Use count in the last 14 days and then of the Installed_Apps, leaving out every app whose App_Rule names another Environment or "none". Everyday has no Featured_Apps.
- **First_Up_Row**: the row of up to three launch tiles for the first Featured_Apps that the Work_Area shows while no Window is open.
- **Home_Look**: the Visual_Generation that Everyday and Morning wear: `visual-arcilla-viva` until a user Look_Change while Everyday or Morning is current sets it.
- **Look_Habit**: the Visual_Generation that Study or Night wears, learned from a user Look_Change while that Environment was current.
- **Default_Look**: the Visual_Generation an Environment wears with no Look_Habit, from the Environment_Config: `visual-library` for Study and `visual-dusk` for Night.
- **User_Look_Change**: a Look_Change the user made: an accepted hand edit, a picked generation, or an accepted asked mutation. A Look_Proposal, an Environment_Wear and a Look_Undo are not User_Look_Changes.
- **Environment_Wear**: a Look_Change in which the LookHost Restores the look an Environment wears, after its Wear_Candidate passes Visual_Acceptance.
- **Wear_Candidate**: the Visual_Candidate built by applying to the current Visual_Genome one Gene_Change for every Gene whose value differs in the target generation.
- **Learned_Fact**: one thing ClayOS learned about the user, of one Fact_Kind, with a sentence, a Fact_Source, a date (the instant of its newest Evidence), its Evidence and its Derived_Items.
- **Fact_Kind**: `app-habit` (an App_Habit or App_Rule), `look-habit` (a Look_Habit or a Home_Look set by the user), `look-signal` (a Spec 5 Look_Signal), `look-proposal` (a Spec 5 Look_Proposal) or `fitness-pattern` (the Fitness_Summary of one species' Task_Records).
- **Fact_Source**: the label that says where a Learned_Fact came from, from the I18n_Catalog: "Learned from use", "Set by you", "You changed the look", "I changed the look" or "From how you use {app}".
- **Evidence**: the stored records a Learned_Fact is computed from: the Environment_Use records of an App_Habit; the App_Rule itself; the Look_Habit or Home_Look entry; the Look_Signal record; the Look_Proposal record; the Task_Records of a Fitness_Pattern's species.
- **Derived_Item**: anything ClayOS made from a Learned_Fact: an app's place among the Featured_Apps of an App_Habit or App_Rule; the future wears of a Look_Habit; the Look_Proposals that counted a Look_Signal and everything derived from them; the `evolved` Visual_Generation of a Look_Proposal and every Visual_Generation born on the device that descends from it; the Fitness_Summaries, Survival_Sentences, Cause_Of_Death numbers and running-Trial Task counts computed from a Fitness_Pattern's Task_Records.
- **Forgotten_Selection**: a Spec 4 Selection record whose species' Fitness_Pattern was deleted: it keeps both genome ids, the survivor, the instant, the Trial_Mode and the Fitness_Mode, and holds no Fitness_Summary and no number; its Survival_Sentence and the matching Cause_Of_Death read the I18n_Catalog line for forgotten numbers.
- **Memory**: the pure module in `src/core/memory/` that lists the Learned_Facts of a Profile from its records and computes the records to delete or rewrite for a deletion or an edit.
- **Memory_Window**: the Window titled "What I know about you" that lists every Learned_Fact.
- **System_Mode**: the Fitness_Mode set for the whole system in the Settings_Window, `focused` by default.
- **App_Mode_Override**: a Fitness_Mode set for one species from the Window_Menu, or none.
- **Effective_Mode**: the Fitness_Mode of a species: its App_Mode_Override when set, and the System_Mode otherwise.
- **Window_Menu**: the menu that opens from a control in an App_Window's Title_Bar, holding the per-app Focused / Free choice.
- **Settings_Window**: the small Window that holds the Focused / Free switch, the calendar import and removal, the profile controls, and the buttons that open the Memory_Window and the Share_Window.
- **Settings_Tile**: the Dock button that opens the Settings_Window.
- **Own_Profile**: the "Start your own" Profile of the device, whose id comes from `createProfile` and has the `own-` form that Spec 3 gives its daily caps.
- **Own_Profile_Defaults**: the only records a new Own_Profile holds: the `settings` record with the System_Mode `focused` and no App_Mode_Override, and the Evolution_State meta record with Pilot_Mode on.
- **Device_Record**: the record kept on the device outside every Profile that holds the Active_Profile id and the Own_Profile id, if any.
- **Demo_Data**: every record of the demo Profile, every Demo_Genome of `src/demo/genomes/`, and every record copied from either, including the demo week, its Specimens, Task_Records, Selections, Look_Signals, Environment_Use and Study_Blocks.
- **Share_Week**: the Monday-to-Sunday local week that holds the Clock's current day, the same week as the Weekly_Time_Recovered.
- **Week_Summary**: the numbers of the Share_Week for the Active_Profile: apps created, Tasks finished, median minutes per app, Selections, Unborn_Species saved, and the Weekly_Time_Recovered in whole minutes, labeled as an estimate.
- **Share_Text**: the short text form of the Week_Summary.
- **Share_JSON**: the JSON form of the Week_Summary.
- **Share_Window**: the Window titled "Share my week" that shows the Share_Text and the Share_JSON with a copy button for each.
- **Pilot_Note**: the file `docs/PILOT.md`, "How to try ClayOS", for pilot testers.
- **Deploy_Guide**: the deploy section of `README.md`.
- **Active_Profile**, **App_Content**, **App_Tile**, **App_Title**, **App_Window**, **Current_Environment**, **Default_Environment**, **Demo_Genomes**, **Desktop**, **Dock**, **End_Condition**, **End_Message**, **Environment_Chip**, **Focused_Window**, **GenomeRenderer**, **I18n_Catalog**, **Installed_Apps**, **Kit_Event**, **Notification**, **Notification_Center**, **Reduced_Motion**, **Request_Bar**, **Theme_Applier**, **Title_Bar**, **Top_Bar**, **Window**, **Window_Manager**, **Work_Area**, **Viewport**: as defined in Spec 2, with the Current_Environment now chosen by the Environment_Engine and the Active_Profile now chosen by Requirement 15.
- **Build_Scaffold**, **Collection**, **Profile**, **Validate_Script**, **Validation_Registry**, **System_Source_Collection**, **DEMO_PROFILE_ID**: as defined in Spec 1.
- **AiProvider**, **Cache_Only_Mode**, **Fake_AiProvider**, **Health_Endpoint**, **Internal_Collections**, **Spend_Guard**, **Unborn_Species**, **Usage_Store**: as defined in Spec 3, with the Internal_Collections extended by Requirement 1.
- **Cause_Of_Death**, **Evolution_Engine**, **Evolution_State**, **Fitness_Mode**, **Fossil**, **Lineage_Graph**, **Population**, **Fitness_Recorder**, **Fitness_Score**, **Fitness_Summary**, **Pilot_Mode**, **Selection**, **Specimen**, **Survival_Sentence**, **Task_Record**, **Trial**, **Trial_Mode**, **Weekly_Time_Recovered**, **Time_Recovered_Counter**: as defined in Spec 4.
- **Gene**, **Gene_Change**, **Locked_Gene**, **LookHost**, **Look_Change**, **Look_Detector**, **Look_Pattern**, **Look_Proposal**, **Look_Signal**, **Look_Undo**, **Night_Window**, **Restore**, **Shipped_Generation**, **Visual_DNA_Tile**, **Visual_Evolution_Config**, **Visual_Acceptance**, **Visual_Candidate**, **Visual_Generation**, **Visual_Lineage**, **Visual_Status**, **Visual_Genome**: as defined in Spec 5, with the Visual_Status `available` widened by Requirement 7.

## Requirements

### Requirement 1: Collections of this spec

**User Story:** As a user, I want everything ClayOS learns about my moments kept on my device and out of every model prompt, so that adapting never costs me privacy.

#### Acceptance Criteria

1. WHEN the Desktop opens a Profile, THE Desktop SHALL define the Collections `environment`, `environment-use`, `study-blocks` and `settings` in that Profile.
2. THE Internal_Collections SHALL consist of `apps`, `unborn`, `specimens`, `tasks`, `selections`, `visuals`, `look-signals`, `environment`, `environment-use`, `study-blocks` and `settings`, so no genome can bind to the four new Collections and no client sends them to a model.
3. THE Desktop SHALL save the Environment_State in `environment`, each Environment_Use in `environment-use`, each Study_Block in `study-blocks`, and the System_Mode and every App_Mode_Override in `settings` of the Active_Profile.
4. THE Validate_Script SHALL report a failure WHEN a module under `src/core/environments/` or `src/core/memory/` imports React, a module from `src/shell/`, `src/kit/`, `src/ai/` or `src/pages/`, or calls `fetch`.

### Requirement 2: Calendar import

**User Story:** As a student, I want to give ClayOS my calendar without uploading it, so that it knows when I study and nobody else does.

#### Acceptance Criteria

1. THE Settings_Window SHALL offer an "Import calendar (.ics)" control that opens the device's file picker for `.ics` files.
2. WHEN the user picks a file, THE Desktop SHALL read the file on the device and pass its text to the ICS_Parser, with no network request.
3. IF the picked file is larger than 1 048 576 bytes, THEN THE Desktop SHALL keep the earlier Study_Blocks and post a Notification from the I18n_Catalog saying the file is too large, without parsing the file.
4. WHEN the ICS_Parser reads a timed `VEVENT` whose `SUMMARY` or `CATEGORIES` holds a Study_Word as a whole word, ignoring case, THE ICS_Parser SHALL return one Study_Block per occurrence that starts between the import instant and 180 days after it.
5. THE ICS_Parser SHALL read `DTSTART`, `DTEND` and `DURATION` in UTC, in a `TZID` naming an IANA time zone, and as floating local time in the time zone it is given.
6. THE ICS_Parser SHALL expand `RRULE` values with `FREQ=DAILY` or `FREQ=WEEKLY` and the parts `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` and `WKST`, leave out the occurrences named by `EXDATE`, and unfold folded lines and unescape text values before matching Study_Words.
7. IF a `VEVENT` is all-day, has an `RRULE` outside criterion 6, names an unknown `TZID`, or lacks a start or an end, THEN THE ICS_Parser SHALL skip that event or rule and count it in the Import_Report.
8. IF the text holds no `BEGIN:VCALENDAR` line, THEN THE ICS_Parser SHALL return an error, and THE Desktop SHALL keep the earlier Study_Blocks and post a Notification from the I18n_Catalog saying the file is not a calendar ClayOS can read.
9. WHEN a Calendar_Import succeeds, THE Desktop SHALL replace every earlier Study_Block of the Active_Profile with the first 2 000 new Study_Blocks in start order and post a Notification that quotes the number of Study_Blocks found and the number of events skipped.
10. IF a Calendar_Import finds no Study_Block, THEN THE Notification of criterion 9 SHALL say so and name three Study_Words from the Environment_Config.
11. THE Desktop SHALL store for each Study_Block only its start and end instants, and keep no title, description, place, attendee or other field of the file.
12. THE Settings_Window SHALL show the number of stored Study_Blocks and the date of the last Calendar_Import, and offer a "Remove calendar" control.
13. WHEN the user presses "Remove calendar", THE Desktop SHALL delete every Study_Block of the Active_Profile and run the Environment_Engine.
14. WHEN the ICS_Parser expands an `RRULE` with `FREQ=WEEKLY`, a `BYDAY` part and an `INTERVAL` greater than 1, THE ICS_Parser SHALL count each week of the `INTERVAL` from the weekday named by the `WKST` part, or from Monday when the `RRULE` has no `WKST` part, as RFC 5545 defines, and SHALL use `WKST` for nothing else.

### Requirement 3: Environment decision

**User Story:** As the future simulate-week script, I want the environment rules pure and deterministic, so that a week of simulated moments always gives the same environments.

#### Acceptance Criteria

1. THE Environment_Engine SHALL live in `src/core/environments/`, read time only from the instant in its Environment_Input, read local time only from the time zone in its Environment_Input, and run in Node with no browser globals.
2. WHILE a Pin is set, THE Environment_Engine SHALL decide the pinned Environment with the Switch_Cause `pin`.
3. WHILE no Pin is set and a Hold is set, THE Environment_Engine SHALL decide the held Environment as long as the rules of criteria 4 to 7 would decide the undone Environment of the Hold.
4. WHILE no Pin and no Hold apply and a Study_Block holds the instant, THE Environment_Engine SHALL decide `study` with the Switch_Cause `calendar` and the end instant of the latest-ending Study_Block that holds the instant.
5. WHILE no Pin, no Hold and no Study_Block apply and the local time lies in the Night_Window, THE Environment_Engine SHALL decide `night` with the Switch_Cause `clock-night`.
6. WHILE no Pin, no Hold and no Study_Block apply and the local time lies in the Morning_Window, THE Environment_Engine SHALL decide `morning` with the Switch_Cause `clock-morning`.
7. WHILE none of criteria 2 to 6 applies, THE Environment_Engine SHALL decide `everyday` with the Switch_Cause `block-ended` when the previous Environment was `study`, and `clock-day` otherwise.
8. WHEN the Environment_Engine runs twice with the same Environment_Input and previous Environment_State, THE Environment_Engine SHALL return the same Environment_Decision and the same Environment_Switch both times.
9. THE Environment_Config SHALL be the only file that holds the Morning_Window, the Study_Words, the App_Habit thresholds, the import limits, the Default_Looks and the First_Up limit, and SHALL take the Night_Window from the Spec 5 Visual_Evolution_Config.

### Requirement 4: Environment switches

**User Story:** As a user, I want ClayOS to tell me why it changed my environment and let me undo it, so that adapting never surprises me.

#### Acceptance Criteria

1. THE Environment_Host SHALL run the Environment_Engine when the Desktop opens a Profile, at each minute tick of the Clock, after each Calendar_Import or calendar removal, and after each Pin or unpin, with the Clock's current instant and the device's time zone.
2. WHEN the Environment_Decision names an Environment other than the Current_Environment, THE Environment_Host SHALL make the decided Environment current, save the Environment_State, and post a Notification for the Environment_Switch.
3. THE Environment_Switch Notification SHALL show a title from the I18n_Catalog naming the new Environment ("Switched to your Study environment"), the Switch_Reason as its reason, and an Undo.
4. THE I18n_Catalog SHALL hold one Switch_Reason per Switch_Cause and new Environment, in the voice of `.kiro/steering/voice.md`, each a single sentence that quotes the values of the switch, such as "Study block in your calendar until 18:00." for `calendar` and "It's 21:00, so the lights go down and your evening apps come first." for `clock-night`.
5. WHEN the user presses the Undo of an Environment_Switch, THE Environment_Host SHALL make the previous Environment current again, set a Hold with the previous Environment and the undone Environment, restore the Pin as it was before the switch (cleared for a `pin` switch, set again for an `unpin` switch), and undo the switch's Environment_Wear under Requirement 7.8.
6. WHEN the Desktop opens a Profile whose stored Current_Environment equals the Environment_Decision, THE Environment_Host SHALL keep the stored start instant and post no Notification.
7. FOR ALL sequences of Environment_Inputs, Study_Blocks, Pins, unpins and Undos, every Environment_Switch the Environment_Engine produces SHALL carry a Switch_Reason that renders through the I18n_Catalog as exactly one non-empty sentence with no line break, and an Undo action (property).

### Requirement 5: Environment chip and pins

**User Story:** As a user, I want to see which environment I'm in and keep one when I choose, so that the moment is mine to decide.

#### Acceptance Criteria

1. THE Environment_Chip SHALL show the dot color of the Current_Environment, its name from the I18n_Catalog, and "since" with the instant it started, in place of the fixed Default_Environment of Spec 2 Requirement 6.3.
2. WHILE a Pin is set, THE Environment_Chip SHALL show a drawn pin icon with an accessible name from the I18n_Catalog.
3. WHEN the user presses the Environment_Chip, THE Environment_Chip SHALL open the Environment_Menu with the Switch_Reason of the Current_Environment, one Pin choice per Environment and, WHILE a Pin is set, an unpin choice.
4. WHEN the user picks a Pin choice, THE Environment_Host SHALL set the Pin, clear any Hold, and run the Environment_Engine, so a change of Environment becomes an Environment_Switch with the Switch_Cause `pin` ("You pinned Study, so it stays until you unpin it.").
5. WHEN the user picks the unpin choice, THE Environment_Host SHALL clear the Pin and run the Environment_Engine, so a change of Environment becomes an Environment_Switch with the Switch_Cause `unpin` ("You unpinned Study, so the clock and your calendar decide again.").
6. THE Environment_Menu SHALL give every choice an accessible name from the I18n_Catalog, keyboard reachability with the Tab and arrow keys, and a touch target of at least 44px by 44px, and close on Escape.

### Requirement 6: Apps first in each environment

**User Story:** As a user, I want the apps I use in a moment to come first in that moment, so that I reach them without looking.

#### Acceptance Criteria

1. WHEN a Task starts, THE Fitness_Recorder SHALL add one to the Environment_Use count of the Task's species, the Current_Environment and the local day.
2. WHILE an Environment other than Everyday is current, THE Dock SHALL show the App_Tiles of its Featured_Apps first, in Featured_Apps order, followed by the other Installed_Apps in their own order.
3. WHILE the Everyday_Environment is current, THE Dock SHALL show the App_Tiles in the order of the Installed_Apps.
4. WHILE no Window is open and the Current_Environment has Featured_Apps, THE Work_Area SHALL show the First_Up_Row with a label from the I18n_Catalog and one launch tile for each of the first three Featured_Apps.
5. WHEN the user presses a First_Up_Row tile, THE Window_Manager SHALL open that app's App_Window as an App_Tile press does.
6. THE Environment_Engine SHALL compute the App_Habits and the Featured_Apps as pure functions of the Environment_Use records, the App_Rules, the genomes' `environments` lists, the Installed_Apps and an instant.

### Requirement 7: Looks worn by environments

**User Story:** As a user, I want the look to follow my moments without ever touching what I locked or breaking contrast, so that night feels like night and my choices stay mine.

#### Acceptance Criteria

1. WHEN an Environment_Switch makes an Environment current, THE Environment_Host SHALL ask the LookHost to wear that Environment's look: the Home_Look for Everyday and Morning, and the Look_Habit, else the Default_Look, for Study and Night.
2. WHEN the LookHost is asked to wear a look, THE LookHost SHALL build the Wear_Candidate from the current Visual_Genome and pass it to Visual_Acceptance.
3. WHEN Visual_Acceptance accepts the Wear_Candidate, THE LookHost SHALL Restore the target Visual_Generation as an Environment_Wear, applied with the Theme_Applier, without the Spec 5 Restore Notification, because the Environment_Switch Notification covers the change.
4. WHEN an Environment_Wear replaces a Visual_Generation, THE LookHost SHALL give the replaced Visual_Generation the Visual_Status `available` with no Cause_Of_Death, in place of the `fossil` status of Spec 5 Requirement 14.2.
5. IF Visual_Acceptance rejects the Wear_Candidate with a reason other than `no-change`, or the target Visual_Generation is no longer in the Visual_Lineage, THEN THE LookHost SHALL keep the current look.
6. WHEN the LookHost keeps the current look under criterion 5, THE Environment_Switch Notification SHALL carry a "Why this?" explanation from the I18n_Catalog naming the Locked_Genes that kept the look ("I kept your look because you locked Accent."), or saying the look is gone.
7. THE Fitness_Recorder SHALL record no Look_Signal for an Environment_Wear.
8. WHEN the user undoes an Environment_Switch whose Environment_Wear is still the latest Look_Change, THE LookHost SHALL apply the Look_Undo of that Environment_Wear.
9. IF the user undoes an Environment_Switch whose Environment_Wear is no longer the latest Look_Change, THEN THE Environment_Host SHALL keep the current look and say so with the Spec 5 line for an Undo that came too late.
10. WHEN a User_Look_Change is accepted while Study or Night is current, THE Environment_Host SHALL set that Environment's Look_Habit to the new current Visual_Generation.
11. WHEN a User_Look_Change is accepted while Everyday or Morning is current, THE Environment_Host SHALL set the Home_Look to the new current Visual_Generation.
12. WHEN the user presses the Look_Undo of a User_Look_Change that set a Look_Habit or the Home_Look, THE Environment_Host SHALL restore the Look_Habit or Home_Look it replaced.

### Requirement 8: Memory window

**User Story:** As a user, I want to see everything ClayOS has learned about me, where it came from and when, so that nothing is learned behind my back.

#### Acceptance Criteria

1. THE Settings_Window SHALL show a "What I know about you" control that opens the Memory_Window, or makes the open one the Focused_Window.
2. THE Memory_Window SHALL show the title "What I know about you" and the line "Everything I've learned about you. Edit or delete anything." from the I18n_Catalog.
3. THE Memory_Window SHALL list every Learned_Fact that the Memory computes for the Active_Profile, grouped by Fact_Kind, newest date first in each group.
4. THE Memory_Window SHALL show each Learned_Fact with its sentence from the I18n_Catalog, its Fact_Source, and its date formatted with the platform's `Intl` API for the UI language.
5. THE Memory SHALL compute one `app-habit` fact per App_Habit and App_Rule, one `look-habit` fact per Look_Habit and per Home_Look set by the user, one `look-signal` fact per Look_Signal, one `look-proposal` fact per Look_Proposal, and one `fitness-pattern` fact per species with at least one Task_Record.
6. THE Memory SHALL compute every Learned_Fact as a pure function of the Profile's records, in `src/core/memory/`, with no clock read and no randomness.
7. WHEN the Active_Profile holds no Learned_Fact, THE Memory_Window SHALL show an empty state from the I18n_Catalog saying what will appear here.
8. THE Memory_Window SHALL show every App_Title, generation name and value as plain text.

### Requirement 9: Editing a learned fact

**User Story:** As a user, I want to correct a rule ClayOS got wrong, so that it fits me instead of a guess.

#### Acceptance Criteria

1. THE Memory_Window SHALL show an Edit control on each `app-habit` and `look-habit` fact, and no Edit control on `look-signal`, `look-proposal` and `fitness-pattern` facts.
2. WHEN the user edits an `app-habit` fact, THE Memory_Window SHALL offer the Environments other than Everyday and the choice "none" for that species.
3. WHEN the user saves an edited `app-habit` fact, THE Desktop SHALL set the App_Rule of that species to the chosen Environment or "none", and delete the Environment_Use records of that species for the Environment the fact named.
4. WHEN the user edits a `look-habit` fact, THE Memory_Window SHALL offer the Visual_Generations of the Visual_Lineage that pass `checkAa`.
5. WHEN the user saves an edited `look-habit` fact, THE Desktop SHALL set that Look_Habit or the Home_Look to the chosen Visual_Generation, and the next Environment_Wear for that Environment SHALL wear the chosen Visual_Generation under Requirement 7.
6. WHEN the user saves an edit, THE Memory_Window SHALL show the edited Learned_Fact with the Fact_Source "Set by you".

### Requirement 10: Deleting a learned fact

**User Story:** As a user, I want to delete anything ClayOS learned, and everything it made from it, so that "forget" really means forget.

#### Acceptance Criteria

1. THE Memory_Window SHALL show a Delete control on every Learned_Fact.
2. WHEN the user presses Delete, THE Memory_Window SHALL ask for confirmation with a sentence from the I18n_Catalog that names every Derived_Item that goes with the fact, such as the looks that will be removed.
3. WHEN the user confirms the deletion of an `app-habit` fact, THE Desktop SHALL delete its Evidence: the App_Rule, or the Environment_Use records of that species for that Environment.
4. WHEN the user confirms the deletion of a `look-habit` fact, THE Desktop SHALL clear that Look_Habit, or reset the Home_Look to `visual-arcilla-viva`, without changing the current look.
5. WHEN the user confirms the deletion of a `look-signal` fact, THE Desktop SHALL delete the Look_Signal and every Look_Proposal that counted it, with their Derived_Items.
6. WHEN the user confirms the deletion of a `look-proposal` fact, THE Desktop SHALL delete the Look_Proposal record, its `evolved` Visual_Generation, and every Visual_Generation born on the device that descends from it.
7. WHEN a deletion removes the current Visual_Generation, THE LookHost SHALL make the nearest remaining ancestor current, or `visual-arcilla-viva` when none remains, apply it with the Theme_Applier, and post a Notification from the I18n_Catalog saying which look was removed and why.
8. WHEN the user confirms the deletion of a `fitness-pattern` fact, THE Desktop SHALL delete every Task_Record of that species, turn every Selection of that species into a Forgotten_Selection, replace the numbers in the Cause_Of_Death of that species' Fossils with the I18n_Catalog line for forgotten numbers, and count zero Tasks for both versions of a running Trial of that species.
9. THE LookHost SHALL save, with each Look_Proposal record of Spec 5, the ids of the Look_Signals the Look_Proposal counted and the id of the Visual_Generation it produced, so the Memory can find the Derived_Items of criteria 5 and 6.
10. WHEN a deletion is saved, THE Memory_Window SHALL remove the Learned_Fact from the list and show a line from the I18n_Catalog saying it is gone for good.

### Requirement 11: What deletion guarantees

**User Story:** As a user, I want a deleted fact to stay deleted, so that ClayOS doesn't learn it again from data it kept.

#### Acceptance Criteria

1. THE Memory SHALL compute, for a deletion, the full list of records to delete and records to rewrite, as a pure function of the Profile's records and the Learned_Fact.
2. THE Desktop SHALL apply the records of criterion 1 to the Active_Profile and reload the Evolution_State, the Visual_Lineage and the Environment_State from the stored records.
3. WHEN a Learned_Fact has been deleted, THE Memory SHALL compute no Learned_Fact from the deleted Evidence.
4. WHEN a `fitness-pattern` fact has been deleted, THE Time_Recovered_Counter SHALL count no Task of that species from before the deletion.
5. WHEN a `look-signal` fact has been deleted, THE Look_Detector SHALL count no deleted Look_Signal toward a Look_Pattern.
6. THE Forgotten_Selection SHALL pass the Spec 4 Selection record schema, extended so the Fitness_Summaries and the reason numbers are absent only in a Forgotten_Selection.
7. WHEN a `fitness-pattern` fact is deleted, THE Evolution_Engine SHALL keep every Specimen and every edge of the Lineage_Graph.
8. THE Memory SHALL run entirely on the device, with no model call and no network request.
9. FOR ALL Profile states and every Learned_Fact of each, after the deletion of that Learned_Fact, the Memory SHALL list neither that Learned_Fact nor any Learned_Fact computed from its Evidence, and the Profile SHALL hold none of its Evidence and none of its Derived_Items (property).

### Requirement 12: Focused / Free setting

**User Story:** As a user, I want to choose whether apps end when I'm done, for the whole system, so that ClayOS follows my goal and not its own.

#### Acceptance Criteria

1. THE Settings_Window SHALL show a Focused / Free switch set to the System_Mode, with one line per mode from the I18n_Catalog ("Focused: apps that can end, end." and "Free: apps never end on their own.").
2. WHEN the Active_Profile has no stored System_Mode, THE Desktop SHALL use `focused`.
3. WHEN the user changes the Focused / Free switch, THE Desktop SHALL save the System_Mode in `settings` of the Active_Profile.
4. WHILE the Effective_Mode of a species is `focused`, THE GenomeRenderer SHALL draw the `ended` state with the End_Message when the End_Condition is reached, as Spec 2 does.
5. WHILE the Effective_Mode of a species is `free`, THE GenomeRenderer SHALL keep the App_Window's content in the `ready` state when the End_Condition is reached, and the Kit_Events SHALL stay as Spec 2 emits them.
6. WHEN the Evolution_Engine decides a Selection, THE Evolution_Engine SHALL compute both Fitness_Scores and record the Selection with the Effective_Mode of that species at that instant.

### Requirement 13: Per-app Focused / Free override

**User Story:** As a user, I want one app to behave differently from the rest, so that a news digest can end while a sketchpad never does.

#### Acceptance Criteria

1. THE App_Window SHALL show a Window_Menu control in its Title_Bar with a drawn icon, an accessible name from the I18n_Catalog and a touch target of at least 44px by 44px.
2. THE Window_Menu SHALL offer three choices for the window's species: "Follow system", "Focused" and "Free", from the I18n_Catalog, with the current choice marked.
3. WHEN the user picks "Focused" or "Free" in the Window_Menu, THE Desktop SHALL save that Fitness_Mode as the App_Mode_Override of the window's species in `settings` of the Active_Profile.
4. WHEN the user picks "Follow system", THE Desktop SHALL remove the App_Mode_Override of the window's species.
5. THE Effective_Mode SHALL be computed by one pure function in `src/core/` from the System_Mode, the App_Mode_Overrides and a species.
6. FOR ALL System_Modes, App_Mode_Override maps and species, the Effective_Mode of a species SHALL equal its App_Mode_Override when one is set and the System_Mode otherwise, and setting or removing the App_Mode_Override of one species SHALL leave the Effective_Mode of every other species unchanged (property).

### Requirement 14: Settings window

**User Story:** As a user, I want one small place for the system's options, so that I find them without hunting.

#### Acceptance Criteria

1. THE Dock SHALL show the Settings_Tile after the Visual_DNA_Tile of Spec 5, with a drawn inline stroke SVG icon, an accessible name from the I18n_Catalog and a touch target of at least 44px by 44px.
2. WHEN the user presses the Settings_Tile, THE Window_Manager SHALL open the Settings_Window, or make the open one the Focused_Window.
3. THE Settings_Window SHALL show, in this order, the Focused / Free switch, the calendar section of Requirement 2, the profile section of Requirement 15, and the "What I know about you" and "Share my week" controls.
4. WHEN the user presses "Share my week", THE Window_Manager SHALL open the Share_Window, or make the open one the Focused_Window.

### Requirement 15: Start your own ClayOS

**User Story:** As a pilot tester, I want my own empty ClayOS with nothing from the demo, so that every app in it is one I asked for.

#### Acceptance Criteria

1. WHILE the Active_Profile is the demo Profile and the device has no Own_Profile, THE Settings_Window SHALL show a "Start your own ClayOS" control with one line from the I18n_Catalog saying it starts empty, the demo stays, and an own ClayOS can grow 10 apps and 20 mutations a day.
2. WHEN the user presses "Start your own ClayOS", THE Desktop SHALL create an Own_Profile id with `createProfile` and the injected `Random`, save it in the Device_Record, and make it the Active_Profile.
3. WHEN an Own_Profile is created, THE Desktop SHALL write the Own_Profile_Defaults to it, with Pilot_Mode on so its background Trials use the Spec 4 `pilot` Trial_Mode.
4. WHEN the Active_Profile changes, THE Desktop SHALL close every Window, load the Installed_Apps, the Evolution_State, the Visual_Lineage, the Environment_State and the settings of the new Active_Profile, apply its current Visual_Generation with the Theme_Applier, and run the Environment_Engine.
5. WHILE the Active_Profile is an Own_Profile, THE Desktop SHALL show as Installed_Apps only the apps born in that Profile, and pass that Profile's id to every client in `src/ai/`.
6. WHEN an Own_Profile becomes active for the first time, THE Desktop SHALL post a Notification from the I18n_Catalog saying the new ClayOS was born and to ask for the first app it needs, and move keyboard focus to the Request_Bar.
7. WHILE the Active_Profile is an Own_Profile, THE Settings_Window SHALL show a "Back to the demo" control, and WHILE the Active_Profile is the demo Profile and an Own_Profile exists, an "Open my ClayOS" control.
8. WHEN the Desktop starts, THE Desktop SHALL open the Active_Profile named in the Device_Record, or the demo Profile when the Device_Record names none or names a Profile id that fails the `own-` form.
9. FOR ALL demo Profile contents and `Random` seeds, the Own_Profile created by "Start your own ClayOS" SHALL hold, in every Collection that is not a System_Source_Collection, only the Own_Profile_Defaults, and no Demo_Data, and its Installed_Apps SHALL be empty (property).

### Requirement 16: Week summary

**User Story:** As the pilot organizer, I want each tester's week as a few honest numbers, so that we report real results without collecting anyone's data.

#### Acceptance Criteria

1. THE Week_Summary SHALL be computed by one pure function in `src/core/` from the Active_Profile's Specimens, Task_Records, Selections and Unborn_Species, the Weekly_Time_Recovered, an instant and a time zone.
2. THE Week_Summary SHALL count as apps created the species whose first Specimen entered the Population during the Share_Week.
3. THE Week_Summary SHALL count as Tasks finished the finished Task_Records that started during the Share_Week.
4. THE Week_Summary SHALL give as median minutes per app the median, over the species with at least one Task that started during the Share_Week, of the minutes of all those Tasks added up per species, rounded to one decimal place, or 0 when no species has such a Task.
5. THE Week_Summary SHALL count as Selections the Selections decided during the Share_Week, and as Unborn_Species the `unborn` records saved during the Share_Week.
6. THE Week_Summary SHALL give the time recovered as the Weekly_Time_Recovered in whole minutes, with a field that marks the value as an estimate.

### Requirement 17: Share my week

**User Story:** As a pilot tester, I want to copy my week as text or JSON and send it myself, so that I decide what leaves my device.

#### Acceptance Criteria

1. THE Share_Window SHALL show the Share_Text, the Share_JSON in a monospace block, a "Copy text" control and a "Copy JSON" control, with labels from the I18n_Catalog.
2. THE Share_Text SHALL be one short paragraph from the I18n_Catalog that quotes the Share_Week's first and last days formatted with `Intl` and every number of the Week_Summary, and labels the time recovered as an estimate ("~12 min given back (estimate)").
3. THE Share_JSON SHALL hold only `format` (1), `weekStart` and `weekEnd` (local dates in `YYYY-MM-DD` form), `appsCreated`, `tasksFinished`, `medianMinutesPerApp`, `selections`, `unbornSpecies`, `timeRecoveredMinutes` and `timeRecoveredIsEstimate` (`true`), and pass a strict Zod schema that rejects any other field.
4. WHEN the user presses a copy control, THE Share_Window SHALL write the Share_Text or the Share_JSON to the clipboard through the platform Clipboard API and show a line from the I18n_Catalog confirming the copy.
5. IF the Clipboard API is unavailable or refuses the write, THEN THE Share_Window SHALL select the text in a read-only field and show a line from the I18n_Catalog asking the user to copy it by hand.
6. THE Share_Window SHALL show the line "ClayOS never sends this anywhere. Copy it and share it yourself if you want." from the I18n_Catalog.
7. THE Share_Window and the Week_Summary function SHALL make no network request and write nothing outside the clipboard.
8. FOR ALL Profile contents, including genomes, requests, App_Content, store records, Unborn_Species texts and calendar files holding arbitrary text, the Share_Text and the Share_JSON SHALL contain no Kit_Event, no Task_Record, no record field value, no species, no App_Title, no item title and no text the user typed (property).

### Requirement 18: Pilot note

**User Story:** As a pilot tester, I want a short note that tells me how to try ClayOS, so that I can start in minutes without help.

#### Acceptance Criteria

1. THE Pilot_Note SHALL be the file `docs/PILOT.md` titled "How to try ClayOS".
2. THE Pilot_Note SHALL describe ClayOS honestly as the OS layer running as a web app, with the tagline from `product.md`.
3. THE Pilot_Note SHALL give the steps: open the link, press "Start your own ClayOS" in Settings, ask for one or two apps the tester needs, use them for two days, and copy "Share my week" at the end.
4. THE Pilot_Note SHALL explain that pilot mode proposes a mutation after 5 Tasks and decides after 5 Tasks per version, that every change comes with a reason and an Undo, and that the daily limits are 10 births and 20 mutations.
5. THE Pilot_Note SHALL explain that everything stays on the device, that only the request text, genomes and aggregate numbers reach the model, that "What I know about you" shows and deletes what was learned, and that ClayOS never sends "Share my week" anywhere.
6. THE Pilot_Note SHALL say what ClayOS can't build yet, in the words of `product.md`, and how to report a problem through the repository's issues.
7. THE Pilot_Note SHALL hold no API key, no personal data and no claim that ClayOS is a kernel or a full operating system.

### Requirement 19: Deployment readiness

**User Story:** As the person who deploys ClayOS by hand, I want a build that works on Vercel and written steps, so that deploying takes minutes and needs no guesswork.

#### Acceptance Criteria

1. WHEN `npm run build` runs with no environment variable set, THE Build_Scaffold SHALL finish with a success status and produce the Vercel output with the Birth, Mutation, Visual, News and Health endpoints as server functions and the `/os` and `/os/kit` pages as static files.
2. THE Deploy_Guide SHALL give the steps to deploy by hand: import the repository in Vercel, keep the Astro framework preset and `npm run build`, use the Node version of the `engines` field in `package.json`, set the environment variables, deploy, and open `/api/health` to check the models and the cache-only state.
3. THE Deploy_Guide SHALL list `ANTHROPIC_API_KEY` (no value; empty means Cache_Only_Mode), `ANTHROPIC_MODEL` (default `claude-sonnet-5-5`), `ANTHROPIC_FALLBACK_MODEL` (default `claude-haiku-5-5`) and `CLAYOS_CACHE_ONLY` (`true` to never call a model), with what each does.
4. THE Deploy_Guide SHALL tell the reader to set a hard monthly spend limit in the Anthropic Console before sharing the link, and to keep the key only in Vercel and in a local `.env`.
5. THE `.env.example` file SHALL name the same four variables with no secret value, and its comment for `CLAYOS_CACHE_ONLY` SHALL name the value `true`.
6. THE Deploy_Guide SHALL give the commands to check the production build locally: `npm run build` followed by `npm run preview`.
7. THE `README.md` SHALL link to the Pilot_Note.

### Requirement 20: Strings, voice and visual rules

**User Story:** As a user, I want every new surface to sound and look like ClayOS in every visual generation, so that the system feels like one thing.

#### Acceptance Criteria

1. THE Environment_Chip, the Environment_Menu, the First_Up_Row, the Memory_Window, the Settings_Window, the Window_Menu and the Share_Window SHALL take every user-facing string from the I18n_Catalog and show every App_Title, generation name and number as plain text.
2. THE I18n_Catalog SHALL hold every title, Switch_Reason, Fact_Source, fact sentence and confirmation of this spec in the voice of `.kiro/steering/voice.md`: a title of a few words and at most one sentence of reason, with no streaks, no guilt and no badges.
3. THE surfaces of criterion 1 SHALL take every color from a CSS variable, use font sizes only from the scale of `.kiro/steering/design-language.md`, keep spacing in multiples of 4px, and draw text only on color pairs that reach a WCAG AA contrast of at least 4.5:1 under every Shipped_Generation.
4. THE surfaces of criterion 1 SHALL keep the system cursor, draw every icon as inline stroke SVG with a 1.8px stroke, and give every control an accessible name, a visible focus indicator, Tab-key reachability and a touch target of at least 44px by 44px.
5. THE surfaces of criterion 1 SHALL fit a 390px-wide Viewport and a 1440px-wide Viewport with no horizontal scroll inside a Window.
6. THE surfaces of criterion 1 SHALL format dates, times and numbers with the platform's `Intl` API for the UI language, with times on a 24-hour clock without a leading zero, as the Top_Bar does.

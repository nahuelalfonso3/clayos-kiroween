---
inclusion: always
---

# ClayOS — product

## One line
**An operating system made of clay: it molds itself to you.**

Pitch: "Every operating system gives everyone the same apps. ClayOS grows its own for you, and keeps evolving them, and itself."

## What ClayOS is (the core idea, permanent)
An operating system fused with AI, where everything (the apps, the interface, the look and how it behaves) is born for you and evolves around you.
- You ask for what you need and the OS + AI create the app.
- Apps evolve like living beings: the version that works best for you survives.
- The system itself, including its look (Visual DNA), evolves too and can be changed completely.

ClayOS is not an app, not a news reader, not an anti-distraction tool. It is the system where any app is born and adapts to one person.

## The problem it solves
Everyone uses the same software, built for millions of people and for the goals of the company that made it. ClayOS is software made for one person that keeps adapting to that person.

Attention-capturing design (infinite feeds, autoplay) is one clear symptom of software built for someone else's goals. It is evidence for the problem, not the product's identity.

## What it is today (be honest about it)
For Kiroween, ClayOS runs as an installable web app (PWA) that plays the role of the OS layer: desktop, windows, apps, system look. Its core (`src/core/`) is framework-free so it can later boot on Linux as a real OS. Never claim it is a kernel or a full operating system; call it "the OS layer" or "an AI-native OS shell".

## Kiroween category: Frankenstein
Stitched together: a desktop OS shell + genetic algorithms + LLMs as the mutation operator + design tokens as DNA + property-based testing as the immune system.

## Core concepts (use these words in code and UI)
- **Genome**: an app's JSON recipe (which kit pieces, layout, data bindings, actions). The AI never writes code; it writes genomes.
- **Birth**: the first version of an app, created from a request in the request bar.
- **Mutation**: one small, validated, reversible change proposed by the AI, with a written hypothesis.
- **Fitness**: how well a version serves the user's goal. The default goal is doing what you came for with less time and effort, penalized when a version hides something you needed (see genome-format.md). The user can change the goal with the Focused / Free switch.
- **Selection**: candidate vs incumbent are compared on fitness; the fitter survives, the other becomes a fossil.
- **Environment**: a context (morning, night) that changes what the OS shows and how it looks, always with an explanation and Undo.
- **Fossil record**: extinct versions and apps, revivable.
- **Lineage**: the family tree of every app, generation by generation.
- **Visual DNA**: the whole system's look is a genome too (design tokens). It starts as the default species "Arcilla viva", can be edited by hand, changed by asking, or evolve on its own as ClayOS learns the user, and genes can be locked.
- **Focused / Free**: a system option. Focused (default): apps that can end do end ("You're up to date."). Free: apps never end on their own. It is a choice, not the point of ClayOS. Set for the whole system, and overridable per app.

## Demo apps (universal examples, never about the builder's life)
Three very different apps born from requests, so the demo reads as an OS, not as one app:
- **7-Minute Workout** (health: a timer that moves on by itself);
- **Spending** (money);
- **Dev News** (a short tech digest; judges are developers).

## Impact: real problem, real audience
- **Audience:** anyone who wants software that fits them instead of fitting into software made for everyone: exercising, managing money, staying informed, studying, anything. No coding needed.
- **Proof we collect, never invent:** a pilot with 3 to 5 real people. Each one asks ClayOS for 1 or 2 apps they actually need and uses them for two days. We report what they created, how their apps evolved, whether they would keep them, and one sentence from each.
- **Impact you can see in the product:**
  - a **time recovered** counter (an honest estimate, labeled as one);
  - **Start your own ClayOS**, so anyone can keep using it after the demo;
  - **Share my week**, which exports anonymous aggregate numbers for the pilot.
- **Beyond one person:** the genome format is an open standard, and the `clayos-genome` Kiro Power lets anyone write apps for ClayOS.

## The full scope (decided Nov 29: no cuts)
Everything below is built. The order matters: the core comes first so the demo path works early, and every later spec adds on top of a working system. Nothing is skipped; if time gets tight, the last items simply arrive later in the week.

**Core**
1. Desktop: windows (open, move, resize, close, focus, side by side), top bar, dock, notifications.
2. Request bar (typing) → **birth** of an app on screen in seconds, with buildable / partly buildable / "not yet" handling.
3. Kit of 8 pieces: list, cards, table, chart, calendar, timer, form, text, each with designed states, plus the kit gallery.
4. Shared data store with profiles, plus one system source: Hacker News for Dev News.
5. Evolution engine: fitness with penalties, AI mutation, selection with a one-line reason, extinction, fossils, revive, unborn species.
6. **Live mutation**: a "Mutate now" button anyone (a judge) can press. The window divides (mitosis), both versions are tried, the fitter survives on screen.
7. Evolution lab: family tree, specimen card, fossil record, unborn species.
8. Time recovered counter (an honest estimate, labeled as one).

**The system that adapts**
9. Visual DNA, complete: three generations (Arcilla viva, Dusk, Library), editing genes by hand, asking for a visual mutation, the system evolving its look on its own from usage, locked genes, contrast guard, every change with a reason and Undo.
10. Environments (morning, study, night) chosen from the clock and the calendar (.ics import), changing visible apps and the look, with a reason and Undo.
11. "What I know about you": every learned fact with its source, editable and deletable.
12. Focused / Free: system setting, overridable per app.

**For judges and real people**
13. Landing page, judge tour, installable full-screen PWA.
14. Demo time slider over the simulated week.
15. Start your own ClayOS and Share my week, for the pilot.

**Extras (built last, in this order)**
16. Reproduction: two apps have a hybrid child that inherits from both, with two parents in the family tree.
17. Bilingual UI (English and Spanish).
18. Voice requests in the request bar.
19. AI-written pieces: when no kit piece fits, Claude writes a new piece that runs sandboxed (an isolated iframe with no network and no access to the store), validated before it's shown. This is how "unborn species" can be born.
20. Live phone: the same ClayOS on the phone, synced with the desktop through an end-to-end encrypted relay, so an app born on one appears on the other.

## The three wow moments (the demo path must never fail)
1. Ask for an app → it is born in seconds. Show three very different requests in a row (health, money, news), so it reads as an OS, not as one app.
2. Press "Mutate now" → mitosis, try both, one survives with its reason. Then drag the time slider and watch a week of evolution and an extinction.
3. Pick a visual generation or ask for one → the entire OS re-themes live; locked genes stay.

## Judges must be able to try it in 30 seconds
- No account. From the landing, one click on "Open ClayOS" lands in the demo profile with a simulated week of history, and the judge tour shows what to try.
- Works on desktop and phone (installable PWA, QR on the landing).
- Free and working until the judging period ends (January 29, 2027): cached responses keep the whole demo path alive without API credit or network.

## What ClayOS can't build yet (say it, never fake it)
- The kit has 8 pieces, so some requests can't become good apps yet (messaging, music, video, anything needing an account in another service).
- Every request is classified before birth: **buildable**, **partly buildable** (born with what fits, and says what's missing) or **not yet**.
- "Not yet" is a feature, not an error: ClayOS says what it would need, offers the closest app it can build, and keeps the request as an **unborn species** in the Evolution lab (a list of seeds for future pieces).
- The request bar suggests requests that work well: trackers, logs, timers, checklists, planners, digests.

## Honesty in the demo
- The time slider's week is labeled **"Simulated week"**. It is produced by running the real evolution engine on simulated usage (`scripts/simulate-week.ts`), never written by hand.
- Live "Try both" results show their numbers and are labeled **"Early result (3 tasks each)"**.
- The pilot is reported as a small pilot, with real numbers only.

## Story rules (video, Devpost and the first screen)
- Evolution must be visible in the first 20 seconds: it is what other "AI OS" projects don't have.
- One sentence (the tagline) and three moments: birth of three apps, "Mutate now" + Evolution lab, Visual DNA. Then Kiro, then the pilot.
- Everything else (environments, memory, Focused / Free, time recovered, hybrids, voice, the phone) gets at most one quick shot each.
- **Judge tour:** the first time the app opens, a small card offers "Try these 3 things" (ask for an app, press Mutate now, change the Visual DNA). It can be dismissed and never shows again.
- **Landing page** at `/`: tagline, pitch, "Open ClayOS" (one click, no account), Install, QR for phones, GitHub link. It doubles as the project website. The OS itself lives at `/os`.

## Language
UI in English first, with Spanish available (extra 17). Code, comments and commit messages in English.

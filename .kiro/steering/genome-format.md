---
inclusion: fileMatch
fileMatchPattern: ["src/core/**", "genomes/**", "src/demo/**", "src/pages/api/**"]
---

# ClayOS — genome formats (the open standard)

These formats are public: other people should be able to write apps and kit pieces for ClayOS. Keep them small, versioned (`"format": 1`) and documented in `docs/`.

## App genome
```json
{
  "format": 1,
  "id": "spending-v2",
  "species": "spending",
  "gen": 2,
  "parents": ["spending-v1"],
  "born": "2026-11-24T09:12:00Z",
  "request": "Track what I spend",
  "purpose": "Log an expense and see the week's total",
  "environments": ["any"],
  "blocks": [
    { "id": "log", "type": "form", "props": { "fields": [{ "name": "entry", "kind": "free-text", "placeholder": "Coffee 180" }] }, "writes": "expenses" },
    { "id": "total", "type": "text", "props": { "template": "This week: {{sum expenses.amount week}}" }, "reads": "expenses" },
    { "id": "list", "type": "list", "props": { "groupBy": "day" }, "reads": "expenses" }
  ],
  "locked": ["blocks.log.props.fields"],
  "hypothesis": null
}
```
Rules:
- `type` must be one of the kit pieces: `list`, `cards`, `table`, `chart`, `calendar`, `timer`, `form`, `text`, `clock`, or `custom` for an AI-written piece (see below). The kit has nine pieces; `custom` makes ten block types.
- 1 to 12 blocks. Unknown fields are rejected, not ignored.
- `id` is `<species>-v<n>`, where `n` is the Version_Number: one more than the highest version of that species in the profile. It is not `gen` (the generation, parent's `gen` + 1); after a revert or a lost trial the two differ, and using `gen` would give two versions the same id.
- `reads`/`writes` name collections in the shared store. The store schema is sent to the AI so it can only bind to collections that exist (or propose one new collection at birth).
- Some collections are fed by **system sources** instead of the user. For the hackathon there is one: `news` (Hacker News via `/api/news`). A genome reads it like any other collection; it can never write to it.
- An app can declare an `end` condition (for example `"end": { "when": "allRead", "message": "You're up to date." }`). Reaching the end counts as `taskFinished`. Whether apps stop at their end depends on the Focused / Free option.
- **Look props** (all optional; a genome without them renders exactly as before). A wrong value is rejected at `blocks.<i>.props.<key>`:
  - any kit block: `title` (string, 1 to 80 characters), drawn as a heading above the block, in the person's own words;
  - `chart`: `kind` (`"bars"` default | `"line"` | `"progress"`) and `goal` (positive number). `goal` is a dashed target line on bars and line; with `"progress"` it is a ring of today's total against the goal (without `goal`, `"progress"` draws bars);
  - `list`: `style` (`"checklist"` | `"compact"` | `"timeline"`; no `style` is the plain list);
  - `cards`: `layout` (`"grid"` | `"stack"` default) and `accentField` (a record field shown as a tag on each card);
  - `text`: `style` (`"plain"` default | `"stat"`). `stat` shows the rendered text as a big number; when the text contains `": "`, the part before the last one becomes the label ("This week: 1,240" gives label "This week", value "1,240");
  - `form`: `submitLabel` (string, 1 to 80 characters) replaces the default "Save";
  - `clock`: the ninth kit piece. It needs no collection (`reads` and `writes` are allowed and ignored). Props, all optional: `zones` (1 to 4 IANA time zone names such as `"America/Montevideo"`; left out, it shows the device's own zone), `labels` (1 to 4 short labels, 1 to 40 characters, one per zone; when both are present their lengths must match; without labels the zone's last segment is used, "New York"), `hour12` (boolean, default `false`) and `showSeconds` (boolean, default `false`; the clock ticks each minute, or each second with it). Zone names must be spelled canonically (`America/New_York`, or `UTC`); a bad zone is rejected at `blocks.<i>.props.zones`. Example: `{ "id": "clock", "type": "clock", "props": { "title": "World clock", "zones": ["America/Montevideo", "America/New_York"], "labels": ["Montevideo", "New York"] } }`.
- **App accent**: an optional top-level `"accent"`, one of the Visual DNA palette tokens `"accent"`, `"life"` or `"muted"`, never a raw color. It colors the window header strip and the dock tile and follows the visual genome when it changes.
- Every genome must render. If validation fails: one AI repair attempt, then a fallback template for the closest kit piece.

## Mutation
Exactly one operator per mutation: `addBlock`, `removeBlock`, `moveBlock`, `changeProp`, `swapType`, `mergeBlocks`, `splitBlock`.

## Reproduction (hybrids)
- Two living genomes can have a child. The child takes blocks from both parents (one crossover), gets `parents: [a, b]`, `gen = max(gen a, gen b) + 1`, and a one-sentence reason. It must validate, and it never copies a locked block it can't keep intact.

## AI-written pieces
- When no kit piece fits, a block can be of type `custom` with a `piece` reference to a generated piece. Generated pieces run only inside a sandboxed iframe (no network, no store access; data goes in and events come out through `postMessage`), are validated before they're shown, and can be removed in one click.
- Never touches a locked path (its value or the relative order of locked blocks).
- Never drops a `reads`/`writes` binding or the `end` condition. A merged block carries the union of the pair's bindings.
- A `custom` block the genome already has is preserved; a mutation never adds a new one.
- Produces a new genome with `gen + 1`, `parents: [incumbent.id]` and a one-sentence `hypothesis` ("Showing the total first answers the question in 1 glance instead of 3 scrolls").
- The result must validate; otherwise it is discarded silently.

## Fitness and selection
- A **task** starts when the app opens with intent and ends with `taskFinished` or `abandoned`.
- Per task record: duration, steps (taps, keystroke bursts, scrolls), finished or abandoned, undos, and whether the user reopened the app within 2 minutes or searched for something the version hid.
- Faster is not always better: a mutation that hides information the user needed shows up as reopens, undos and searches. These are penalties.
- Fitness score: lower is better. `median(duration) + stepWeight × median(steps) + abandonPenalty × abandonRate + regretPenalty × (undoRate + reopenRate + searchRate)`. Constants live in one config file.
- Selection runs after a trial window. The fitter genome survives; the other becomes a fossil with the reason stored. Ties keep the incumbent. Windows by mode:
  - **real use:** 20 tasks per version or 7 days. A selection ended by the 7-day limit needs at least 5 tasks per version; otherwise the incumbent stays;
  - **pilot mode** (hackathon pilot): a mutation is proposed after 5 tasks, then 5 tasks per version, so real selections happen within two days;
  - **live mutation** ("Mutate now"): 3 tasks per version, so a judge sees a result in under a minute. The result shows both versions' numbers and is labeled "Early result (3 tasks each)";
  - **time slider:** compressed, replaying the simulated week.
- Every outcome produces a human sentence: "This version survived: 2 taps instead of 5."

## Time recovered (an estimate, always labeled as one)
- Only selections the candidate wins count (the fossil is the replaced incumbent). For each: `(median duration of the fossil − median duration of the survivor) × tasks done with the survivor since`. The credit interval ends only at the next selection of that species whose survivor differs, or at a revert or extinction of the survivor; a selection that keeps the same survivor (or a free-mode or too-few one) does not cut it. Each task counts once. Tasks inside trial windows are deliberately not counted. Never negative per selection.
- It only counts time saved by evolution inside ClayOS, never guesses about time the user would have spent in other apps.
- Shown as "ClayOS gave you back ~23 min this week (estimate)".

## Focused / Free
- A system option, Focused by default, that each app can override. It is a user choice, not the identity of ClayOS.
- Focused: apps with an `end` condition show their end message and stop; selection uses the fitness above.
- Free: apps don't end on their own; fitness ignores duration and measures effort only (steps, abandons and regret signals).

## Extinction and fossils
- An app with no tasks during its extinction window goes extinct (fossil), never deleted. Fossils keep genome, lineage and cause of death. Any fossil can be revived.

## Lineage
- A directed graph of genome ids. Hybrids have two parents. The Evolution lab renders it as a family tree.

## Visual genome
```json
{
  "format": 1,
  "id": "visual-arcilla-viva",
  "gen": 1,
  "parents": [],
  "colors": { "ground": "#F4EFE6", "surface": "#FBF8F3", "ink": "#1C1A17", "muted": "#6B655C", "accent": "#A85A33", "onAccent": "#FFFFFF", "border": "#E3DBCD", "life": "#56624A", "lifeSoft": "#E9EDE2", "fossil": "#A39E93", "field": "#FFFFFF", "accentSoft": "#F1E1D3" },
  "type": { "display": "Instrument Serif", "ui": "Geist", "mono": "Geist Mono", "scale": 1 },
  "shape": { "radius": 18, "density": "comfortable" },
  "motion": { "style": "organic", "durationMs": 240 },
  "locked": ["type", "shape.radius"],
  "reason": "The species you installed."
}
```
Rules:
- Text pairs must pass WCAG AA: `ink`/`ground`, `ink`/`surface`, `muted`/`surface`, `onAccent`/`accent` ≥ 4.5:1. A mutation that breaks this never ships.
- There is no cursor gene. The cursor is never customized.
- Locked genes never change, whatever the request. A lock pins a block's content and the relative order of the locked blocks; unlocked blocks may move around them.
- Applying a visual genome only rewrites CSS variables; components never branch on the theme.

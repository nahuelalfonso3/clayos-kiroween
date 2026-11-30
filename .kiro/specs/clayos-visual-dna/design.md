# Design Document

## Overview

This spec (Spec 5) makes the look of ClayOS a living genome. The Visual_DNA_Window (opened from a new Dock tile and from the Evolution_Lab) lists every Visual_Generation of the Active_Profile, previews any of them on a miniature desktop, and lets the user lock genes, edit any gene by hand, or ask for a visual mutation in words. `POST /api/visual` turns the current Visual_Genome and a request into Gene_Changes, a name and one sentence of reason. A pure Look_Detector notices when the user keeps dimming the look at night or enlarging text and proposes an adjustment on its own. Every accepted look is a new generation in the Visual_Lineage; the one it replaces becomes a Visual_Fossil, and any generation can be restored. The re-theme runs through the Spec 2 Theme_Applier, so CSS variables tween over 400 ms and no component branches on the theme.

Everything stands on Specs 1 to 4 and reuses their code where it can:

- **Spec 1 (`clayos-foundation`):** `VisualGenomeSchema`, `parseVisualGenome`, `contrastRatio`, `checkAa`, `REQUIRED_TEXT_PAIRS`, `toCssVariables`, `DEFAULT_VISUAL_GENOME` in `src/core/visual/`; `Clock` (`systemClock`, `fixedClock`, `scriptedClock`) and `Random` (`createRandom`); the `DataStore`; `DEMO_PROFILE_ID`; `VALIDATION_REGISTRY` in `scripts/validation-registry.ts`; the core boundary and determinism scans in `scripts/scans.ts`; the visual arbitraries `arbVisualGenome` and `arbVisualGenomeAaMixed` in `src/core/visual/testing/arbitraries.ts`.
- **Spec 2 (`clayos-desktop`):** `applyTheme` and `THEME_TWEEN_SECONDS` in `src/shell/theme/theme-applier.ts`; the `Desktop` island, `windowReducer` and its `open` action with `kind: "placeholder"`; `Dock` and its `PlaceholderFeature` tiles; `notifications.ts` (`ShellNotification`, `add`, `undo`) and `NotificationCenter`; the shared reduced-motion tracking in `src/shell/motion/motion.ts`; `createTranslator` over `src/i18n/en.json`; the derived `--clay-*` variables in `src/styles/global.css`.
- **Spec 3 (`clayos-birth`):** the `AiProvider` seam, `FakeAiProvider` and `createAnthropicAdapter`; `readServerEnv`; `respond`, `typedError` and `readCapped` in `_ai/http.ts`; `logLine` and `redact`; `ProfileId` in `_birth/birth-request.ts`; `TypedErrorSchema`, `ERROR_CODES` and `AnswerOrigin` in `_birth/birth-answer.ts`; `cacheKey` in `_birth/cache-key.ts`; `instanceUsage`, `checkModelBound`, `isCacheOnly` and `MUTATION_DAILY_CAP`; the Bundled_Cache in `src/ai/bundled-cache.ts`; `FailedCall` in `src/ai/birth-client.ts`; `npm run record-cache`.
- **Spec 4 (`clayos-evolution`):** `oneSentence` and `shortName` in `src/core/evolution/text-rules.ts`; `INTERNAL_COLLECTIONS` in `src/core/genome/bindable.ts`; the `handleMutate` order, which `handleVisual` copies step for step; the `FitnessRecorder` in `src/shell/evolution/fitness-recorder.ts`; the `EvolutionLab` window; the per-kind Usage_Store counts (`ModelBoundKind = "birth" | "mutation"`); `recordMutations` in `scripts/record-cache.ts`.

Five commitments shape the design:

1. **One gate for every look.** A hand edit, an answer from `/api/visual`, a bundled cache entry and a Look_Proposal all arrive as Gene_Changes, and all pass through the same two pure functions in `src/core/visual/`: `applyGeneChanges` builds the Visual_Candidate, and `acceptVisual` (the Visual_Acceptance) decides. Visual_Stamping runs only after `accepted`. This is why Properties 1 and 2 cover all three paths with one test each.
2. **The model writes Gene_Changes, never a genome.** `format`, `id`, `gen`, `parents` and `locked` are set by Visual_Stamping, so the model cannot touch them, and "touches a Locked_Gene" is an exact comparison of 20 leaf values.
3. **The detector and the lineage are pure.** `detectLook` reads time only from the instant and time zone it is given and never calls a model, and the Visual_Lineage moves through a reducer (`lookReducer`) whose actions carry their own instants. A later `simulate-week` can replay both headless in Node, and the existing Spec 1 scans keep them framework-free.
4. **Same guards as birth and mutation.** `handleVisual` follows `handleMutate` exactly: method, 413 before parsing, strict Zod, the Visual_Cache first for the demo profile, `checkModelBound({ kind: "mutation" })`, the shared Rate_Limiter and Demo_Daily_Ceiling, then the model. A visual mutation counts as a mutation in the Usage_Store, so no guard module changes.
5. **The demo path needs no network.** The answer to "make it feel like a library at night" is recorded once from the real model by the extended `npm run record-cache` (with `recordedWith` and `recordedAt`), never hand-written, and is bundled into the client build. The client re-checks it against the current genome, so a gene the judge locked still wins.

### Research summary and decisions

Checked against the installed packages and current docs while writing this design.

- **Structured output for Gene_Changes.** The wire schema is derived with `z.toJSONSchema` and passed through the existing `Anthropic_Adapter`, as in Specs 3 and 4. A Gene_Change's `value` is `anyOf` string or number, which the API's schema subset supports. The subset has no `minLength`/`maxLength` and only `minItems` 0 or 1, so the 1-to-20 count, the unique paths, the 24-character name and the one-sentence reason are enforced by Zod after parsing, and a violation sends the pipeline to its single repair call ([Structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)). Content was rephrased for compliance with licensing restrictions.
- **Prompt caching.** `VISUAL_FIXED_PROMPT` is a module constant built from fixed strings and three explicit JSON imports, so it is byte-identical for every request of a build (Requirement 8.3) and the adapter's cached system block keeps hitting.
- **No `import.meta.glob` on the recording path.** `npm run record-cache` and `npm run validate` run under `tsx`, which has no Vite globs. So the prompt imports the three shipped genomes by name, and only browser and route modules (`shipped-generations.ts`, `cache-files.ts`, `bundled-cache.ts`) use globs, as in Spec 4.
- **Scoped preview variables.** A custom property that references another one is resolved where it is declared. The derived variables in `global.css` (`--clay-dot-clay`, `--clay-shadow-window`, `--clay-surface-translucent`) are declared on `:root`, so inside a scoped preview they would keep the Desktop's colors. The selector becomes `:root, [data-clay-theme-scope]`, and the Live_Preview carries `data-clay-theme-scope`, so the derived colors follow the Previewed_Genome too.
- **Fonts load lazily.** A `@font-face` rule only downloads its file when a rendered element uses the family. The Font_Catalog is limited to families with an OFL `@fontsource` package (checked on npm: `fraunces`, `literata`, `atkinson-hyperlegible` and `ibm-plex-mono` are 5.3.0 under OFL-1.1, beside the three already installed), and `src/pages/os/index.astro` imports each package's `index.css`. A family the user never picks costs only its CSS rule.
- **Local time in the core.** `Intl.DateTimeFormat` with an explicit `timeZone` is deterministic for a given instant and zone, needs no browser global, and is allowed by the determinism scan (which forbids only `Date.now()`, argument-less `new Date()` and `Math.random()`). `detectLook` uses it to find the local hour and the night a signal belongs to.
- **Settling a tween in tests.** GSAP's `tween.progress(p)` renders that point at once and fires `onUpdate`, and `progress(1)` fires `onComplete`. `theme-applier.ts` gains `runningThemeTween(root)`, which returns the running tween, so Property 3 can stop a re-theme at any point or settle it with no timers.

Decisions the requirements leave to the design:

- **The client rebuilds the candidate on arrival.** When a Visual_Mutated_Answer arrives, the Desktop applies the answer's Gene_Changes to the generation that is current at that moment and runs `acceptVisual` again. If the user restored another generation or locked a gene while the request was in flight, the changes are judged against what is on screen now. The answer's own candidate is never trusted as is.
- **The server stamps against the shipped ids only.** The pipeline does not know the device's lineage, so its Visual_Id avoids only the Shipped_Generation ids. The Desktop stamps again with the full lineage when the generation is added. Stamping is the same pure function in both places.
- **Undo is a stack.** Each Look_Change is pushed with what it replaced. A Look_Undo works only for the top entry and pops it, so the user can step back several times in a row. An Undo of an entry that is no longer on top does nothing and says so (Requirement 14.7). The stack is memory only, like the Notification Undo closures it serves.
- **The night dimming step keeps text readable when it can.** `detectLook` tries the dim factors of the Visual_Evolution_Config from strongest to weakest and keeps the first whose result passes `checkAa`. If none passes it returns the weakest, and `acceptVisual` rejects it, which applies nothing and starts the quiet period (Requirement 13.5).
- **Detector names are content.** A Look_Proposal's name ("Dimmed night", "Larger text") is genome content, like "Arcilla viva", and lives in `look-detector.ts`. The Notification title and reason come from the I18n_Catalog.
- **Seven Font_Catalog families.** Display: Instrument Serif, Fraunces, Literata. UI: Geist, Atkinson Hyperlegible. Mono: Geist Mono, IBM Plex Mono. Any font Gene may take any catalog family; the Gene_Editor lists the role's families first.

## Architecture

### Module map (structure.md boundaries)

```
src/
  core/visual/                     pure: imports only zod and other src/core/ modules
    contrast.ts                    (edited) exports relativeLuminance
    genes.ts                       GENE_PATHS, GenePath, geneValue, isLockedGene, lockGene, unlockGene, GENE_TILES
    gene-bounds.ts                 FONT_CATALOG, VISUAL_GENE_BOUNDS, checkBounds   (the one bounds config module)
    gene-changes.ts                GeneChangeSchema, VisualModelOutputSchema, applyGeneChanges
    acceptance.ts                  acceptVisual (Visual_Acceptance), RejectionReason      (Props 1, 2)
    stamping.ts                    stampVisual, visualId, kebabName
    visual-evolution-config.ts     VISUAL_EVOLUTION_CONFIG: the only file with detector thresholds
    look-signal.ts                 LookSignalSchema, lookSignalFor(before, after, id, at)
    look-detector.ts               detectLook → LookProposal | null
    lineage.ts                     VisualLineage types, lookReducer, generationsInOrder
    visual-records.ts              VisualRecordSchema, loadLineage(shipped, records), toVisualRecords, diffVisualRecords
    testing/arbitraries.ts         (edited) arbLockedList, arbGeneChange, arbHandEdit, arbModelOutput, arbLookSignals
  core/genome/bindable.ts          (edited) INTERNAL_COLLECTIONS gains "visuals", "look-signals"
  pages/api/
    _visual/
      visual-request.ts            VisualRequestSchema, MAX_VISUAL_BODY_BYTES = 16384
      model-output-schema.ts       wire schema + VISUAL_OUTPUT_JSON_SCHEMA + toModelOutput()
      visual-answer.ts             VisualMutatedAnswerSchema, VisualRejectedAnswerSchema, VisualAnswerSchema
      visual-cache.ts              VisualCacheEntrySchema, VisualCache, VISUAL_DEMO_REQUEST, lookupVisualCache
      cache-files.ts               VISUAL_CACHE_ENTRIES via import.meta.glob (route only)
      prompt.ts                    VISUAL_FIXED_PROMPT, buildVisualContext
      visual-pipeline.ts           runVisual: generate → apply → accept, one repair → cache → rejected
      handle-visual.ts             handleVisual(request, deps): the endpoint order, every dependency injected
      testing/fixture-visual-cache.ts
    visual.ts                      POST /api/visual (prerender = false)
  ai/
    visual-client.ts               VisualClient.requestVisual + bundled Visual_Cache fallback
    bundled-cache.ts               (edited) adds `visuals: VisualCache`
  shell/
    theme/theme-applier.ts         (edited) adds runningThemeTween(root)
    visual-dna/
      shipped-generations.ts       SHIPPED_GENERATIONS from genomes/visual/*.json (import.meta.glob, eager)
      look-host.ts                 createLookHost: lineage state, persistence, theme, signals, detector, notifications
      useLookHost.ts               React subscription to the LookHost
      visual-dna-model.ts          pure view model: cards, labels, tiles, lock states, Previewed_Genome
      rejection-text.ts            rejectionSentence(reason, t): the one place Rejection_Reasons become words
      VisualDnaWindow.tsx GenerationsList.tsx LivePreview.tsx GenesGrid.tsx GeneEditor.tsx AskMutation.tsx
      DnaIcon.tsx                  inline stroke SVG, 1.8px
    evolution/fitness-recorder.ts  (edited) recordLookSignal, forgetLookSignal
    dock/Dock.tsx                  (edited) PlaceholderFeature gains "visual-dna"; tile after the Fossil_Record_Tile
    evolution-lab/EvolutionLab.tsx (edited) "Visual DNA" control, onOpenVisualDna prop
    desktop/Desktop.tsx            (edited) wiring below
  styles/global.css                (edited) derived variables also on [data-clay-theme-scope]
  pages/os/index.astro             (edited) imports the four new @fontsource CSS files
  demo/cache/visual/*.json         one Visual_Cache_Entry (record-cache only)
  i18n/en.json                     (edited) visual strings
scripts/
  record-cache.ts                  (edited) recordBirths, recordMutations, recordVisual dispatched by the Record_Only_Flag
  record-only.ts                   RECORD_GROUPS, parseRecordOnly(argv): the pure Record_Only_Flag parser
  validation-registry.ts           (edited) adds src/demo/cache/visual/**
package.json                       (edited) @fontsource/fraunces, literata, atkinson-hyperlegible, ibm-plex-mono
```

Dependency rule, enforced by the existing scans with no scan change: `src/core/visual/` imports only `zod`, `src/core/genome/validate.ts` (for `FieldError`), `src/core/evolution/text-rules.ts` and its own modules. `src/pages/api/_visual/` may import `src/core/`. `src/ai/` and `src/shell/` import schema modules from `src/pages/api/_visual/` (as the Spec 4 clients do), never the SDK and never `cache-files.ts`. Only `src/pages/api/` imports `@anthropic-ai/sdk`.

### How a look changes

```mermaid
flowchart TD
  HE[Gene_Editor: Apply one gene] -->|one Gene_Change| AGC
  ASK[Ask_Mutation_Field] --> VC[Visual_Client]
  VC -->|POST /api/visual| EP[Visual_Endpoint]
  VC -.->|failed call, demo Cache_Key| BC[Bundled Visual_Cache]
  EP -->|Visual_Answer| VC
  BC --> VC
  VC -->|Gene_Changes of a mutated answer| AGC
  SIG[(look-signals)] --> DET[detectLook core]
  DET -->|Look_Proposal Gene_Changes| AGC
  AGC[applyGeneChanges on the current genome] --> ACC{acceptVisual}
  ACC -->|rejected| WHY[rejectionSentence: one sentence, current look kept]
  ACC -->|accepted| ST[stampVisual with the lineage ids]
  ST --> RED[lookReducer born]
  PICK[Generations_List pick] --> RES[lookReducer restore]
  UNDO[Notification Undo] --> RU[lookReducer undo]
  RED & RES & RU --> HOST[LookHost]
  HOST -->|applyTheme 400 ms or instant under Reduced_Motion| ROOT[document root CSS variables]
  HOST -->|diffVisualRecords| VIS[(visuals)]
  HOST -->|hand edit or pick: lookSignalFor| FR[Fitness_Recorder.recordLookSignal]
  FR --> SIG
  HOST -->|signal saved| DET
  HOST --> NOTE[Notification with reason and Undo]
```

The LookHost is the shell's one owner of the Visual_Lineage, the way the Fitness_Recorder owns the Evolution_State in Spec 4. It holds the lineage in memory, turns each user or system event into a `lookReducer` action, writes the record diff to the `visuals` Collection, applies the new current genome with the Theme_Applier, and posts the Notification. Every React surface (the Visual_DNA_Window, the Generations_List, the Genes_Grid) subscribes to it.

### The visual endpoint path

```mermaid
flowchart TD
  C[Visual_Client] -->|POST| H{handleVisual}
  H -->|405 / 413 / 400| TE[Typed_Error]
  H -->|demo profile| D1{Cache_Key matches an entry?}
  D1 -->|yes| D2{acceptVisual on the request genome}
  D2 -->|accepted| CM[Visual_Mutated_Answer origin cache]
  D2 -->|rejected| CR[Visual_Rejected_Answer with that reason]
  D1 -->|no| G{checkModelBound kind mutation}
  H -->|own profile| G
  G -->|cache_only / daily_cap_reached| O1{entry matches?}
  O1 -->|yes| D2
  O1 -->|no| TE
  G -->|rate_limited| TE
  G -->|allow| P[runVisual]
  P -->|AiProvider| M[(Claude)]
  P -->|parse → apply → accept, 1 repair| R{accepted?}
  R -->|yes| MA[Visual_Mutated_Answer origin model / fallback-model]
  R -->|no| F{entry matches and accepted?}
  F -->|yes| CM
  F -->|no| RJ[Visual_Rejected_Answer: last reason or no-answer]
  MA & CM & CR & RJ & TE --> C
```

Gene_Changes are checked by `acceptVisual` up to three times on the way: by the server pipeline, by the Visual_Client when it falls back to the bundled cache, and by the Desktop on the generation that is current when the answer arrives. The last check decides.

### The lineage as a reducer

```ts
// core/visual/lineage.ts
export function lookReducer(lineage: VisualLineage, action: LookAction): {
  lineage: VisualLineage;
  outcome: "applied" | "not-latest" | "ignored";
};
```

`lookReducer` never mutates its arguments, reads no clock and draws no randomness: every action carries its instant (`at`) and, for a Look_Change, the change id the LookHost drew from its `Random`. The same lineage and actions always give the same lineage, so `simulate-week` can replay a week of looks and Property 3 can drive real restores and undos.

## Components and Interfaces

### Genes and locks (`core/visual/genes.ts`)

```ts
export const GENE_PATHS = [
  "colors.ground", "colors.surface", "colors.ink", "colors.muted", "colors.accent", "colors.onAccent",
  "colors.border", "colors.life", "colors.lifeSoft", "colors.fossil", "colors.field", "colors.accentSoft",
  "type.display", "type.ui", "type.mono", "type.scale",
  "shape.radius", "shape.density", "motion.style", "motion.durationMs",
] as const;
export type GenePath = (typeof GENE_PATHS)[number];
export type GeneValue = string | number;

export function geneValue(genome: VisualGenome, path: GenePath): GeneValue;
/** True when `path` equals a Locked_Path or starts with a Locked_Path followed by a dot. */
export function isLockedGene(path: GenePath, locked: readonly string[]): boolean;
/** Adds `path` unless it is already a Locked_Gene. Order of the other entries is kept. */
export function lockGene(locked: readonly string[], path: GenePath): string[];
/** Removes `path` if listed, and replaces every wider entry covering it by the other genes it covered. */
export function unlockGene(locked: readonly string[], path: GenePath): string[];

export type GeneTileId = "ground" | "surface" | /* … the 12 colors … */ "type" | "corners" | "motion";
export const GENE_TILES: readonly { id: GeneTileId; genes: readonly GenePath[] }[];
```

`unlockGene(["type", "shape.radius"], "type.scale")` returns `["type.display", "type.ui", "type.mono", "shape.radius"]`: the wider `type` entry is replaced in place by the three other `type` genes (Requirement 5.8). Entries that name no gene (for example a hand-written `"colors.cursor"`) are kept as they are; they cover nothing, so they never block a change. The Gene_Tile lock icon is `closed` when every gene of the tile is locked, `partial` when some are, `open` when none are (Requirement 5.2).

### Bounds and fonts (`core/visual/gene-bounds.ts`)

```ts
export const FONT_CATALOG = [
  { family: "Instrument Serif", role: "display" }, { family: "Fraunces", role: "display" },
  { family: "Literata", role: "display" },          { family: "Geist", role: "ui" },
  { family: "Atkinson Hyperlegible", role: "ui" },  { family: "Geist Mono", role: "mono" },
  { family: "IBM Plex Mono", role: "mono" },
] as const;

export const VISUAL_GENE_BOUNDS = {
  scale: { min: 0.875, max: 1.5 },
  radius: { min: 0, max: 28, integer: true },
  durationMs: { min: 0, max: 600, integer: true },
  density: ["compact", "comfortable", "spacious"],
  motionStyle: ["organic", "crisp"],
} as const;

/** Every Gene_Path outside the bounds, in GENE_PATHS order. Colors are never out of bounds here. */
export function checkBounds(genome: VisualGenome): GenePath[];
```

The `role` only orders the Gene_Editor's choices; `checkBounds` accepts any catalog family for any font gene. This is the one module that holds the Font_Catalog and the Visual_Gene_Bounds, and `VISUAL_FIXED_PROMPT` prints both from it, so the prompt and the check can never disagree.

### Gene_Changes and the candidate (`core/visual/gene-changes.ts`)

```ts
export const GeneChangeSchema = z.strictObject({
  path: z.enum(GENE_PATHS),
  value: z.union([z.string(), z.number()]),
});
export type GeneChange = z.infer<typeof GeneChangeSchema>;

export const VisualModelOutputSchema = z.strictObject({
  changes: z.array(GeneChangeSchema).min(1).max(20)
    .refine((cs) => new Set(cs.map((c) => c.path)).size === cs.length, "Each gene may change once"),
  name: shortName(24),        // trimmed, non-empty, ≤ 24 chars, no line break
  reason: oneSentence(200),   // trimmed, non-empty, ≤ 200 chars, no line break
});
export type VisualModelOutput = z.infer<typeof VisualModelOutputSchema>;

/** A deep copy of `current` with each change written at its Gene_Path. Never validates. */
export function applyGeneChanges(current: VisualGenome, changes: readonly GeneChange[]): unknown;
```

`applyGeneChanges` returns `unknown` on purpose: a change can put a number where a color belongs, and only `acceptVisual` may say whether the result is a Visual_Genome. A hand edit is one change; a model answer and a cached entry are their `changes`; a Look_Proposal is its `changes`. No other builder exists.

### Visual_Acceptance (`core/visual/acceptance.ts`)

```ts
export type RejectionReason =
  | { kind: "invalid"; fields: FieldError[] }
  | { kind: "locked"; paths: string[] }            // touched Gene_Paths, plus "locked" if the list itself changed
  | { kind: "bounds"; paths: GenePath[] }
  | { kind: "contrast"; failing: { pair: [string, string]; ratio: number }[] }
  | { kind: "no-change" };

export type Acceptance =
  | { kind: "accepted"; genome: VisualGenome }
  | { kind: "rejected"; reason: RejectionReason };

export function acceptVisual(current: VisualGenome, candidate: unknown): Acceptance;
```

The checks run in this order, and the first that fails is reported with every offending item of that check (Requirement 6.4):

1. **invalid:** `parseVisualGenome(candidate)` fails; `fields` are its errors.
2. **locked:** for each Gene_Path with `isLockedGene(path, current.locked)`, the candidate's value differs from the current one (Touches); or the candidate's `locked` list is not equal to `current.locked`, element by element. A Visual_Candidate built by `applyGeneChanges` always keeps the list, so the second half only matters for hand-built inputs in tests.
3. **bounds:** `checkBounds(candidate)` is not empty.
4. **contrast:** `checkAa(candidate)` fails; `failing` is its list.
5. **no-change:** every one of the 20 genes equals the current value.

`acceptVisual` reads no clock, no randomness and no browser global, and lives in `src/core/visual/` (Requirement 6.1). Every caller in the Desktop, the pipeline, the Visual_Client and the LookHost goes through it before stamping (Requirement 6.2), and stamping changes no gene, so the stamped genome keeps every guarantee of the accepted one.

### Stamping (`core/visual/stamping.ts`)

```ts
export function stampVisual(
  current: VisualGenome,
  accepted: VisualGenome,
  meta: { name?: string; reason: string; takenIds: ReadonlySet<string> },
): VisualGenome;
export function visualId(name: string, takenIds: ReadonlySet<string>): string;
```

`stampVisual` returns a copy of `accepted` with `format: 1`, `gen: current.gen + 1`, `parents: [current.id]`, `locked: [...current.locked]`, `name: meta.name ?? current.name`, `reason: meta.reason` and `id: visualId(name, takenIds)` (Requirement 6.5). `kebabName` lower-cases, removes diacritics with `normalize("NFKD")`, turns every run of other characters into one hyphen and trims hyphens; an empty result becomes `look`. `visualId` returns `visual-<kebab>` when free, else appends `-2`, `-3`, … with the lowest free number. "Arcilla viva" edited by hand becomes `visual-arcilla-viva-2`.

### Look signals and the detector (`look-signal.ts`, `look-detector.ts`, `visual-evolution-config.ts`)

```ts
export const LookSignalSchema = z.strictObject({
  id: z.string().min(1),
  at: z.iso.datetime(),
  groundLuminanceDelta: z.number(),   // relativeLuminance(after.ground) − relativeLuminance(before.ground)
  scaleDelta: z.number(),             // after.type.scale − before.type.scale
});
export function lookSignalFor(before: VisualGenome, after: VisualGenome, id: string, at: Date): LookSignal;

export const VISUAL_EVOLUTION_CONFIG = {
  nightWindow: { startHour: 21, endHour: 5 },
  nightDimming: { distinctNights: 3, withinDays: 7, dimFactors: [0.8, 0.85, 0.9, 0.94] },
  textEnlarging: { signals: 3, withinDays: 7, step: 0.125 },
  quietDays: 7,
} as const;

export type LookPattern = "night-dimming" | "text-enlarging";
export interface LookProposal {
  pattern: LookPattern;
  changes: GeneChange[];
  name: string;                         // "Dimmed night" or "Larger text"
  counts: { nights?: number; signals?: number };
}
export function detectLook(input: {
  signals: readonly LookSignal[];
  current: VisualGenome;
  past: readonly { pattern: LookPattern; at: string }[];
  now: Date;
  timeZone: string;
  config?: VisualEvolutionConfig;       // VISUAL_EVOLUTION_CONFIG unless a test injects another
}): LookProposal | null;
```

How `detectLook` decides (Requirements 12.2 to 12.8):

- A signal counts when `now − 7 days < at ≤ now`.
- **Night:** the local hour of `at` in `timeZone` (from `Intl.DateTimeFormat` with `hourCycle: "h23"`) is ≥ 21 or < 5. A signal at 02:00 belongs to the night of the previous local date, so 23:30 and 01:10 the next morning are one night. `night-dimming` needs signals with `groundLuminanceDelta < 0` inside the Night_Window on at least 3 distinct nights.
- **Text:** `text-enlarging` needs at least 3 counting signals with `scaleDelta > 0`.
- A pattern is skipped when `past` holds a proposal of the same pattern within the last 7 days, or when a gene it needs is a Locked_Gene (`colors.ground` or `colors.surface` for night, `type.scale` for text). Arcilla viva locks `type`, so text enlarging stays quiet there until the user unlocks the scale.
- When both are found, `night-dimming` wins.
- **Night changes:** for each dim factor from strongest to weakest, multiply each sRGB channel of `ground` and `surface` by the factor and round; keep the first result for which the current genome with those two colors passes `checkAa`, else the weakest. Both colors always get a lower relative luminance unless a channel is already 0, and pure black is left as is (which `acceptVisual` then reports as `no-change` if nothing else changed).
- **Text change:** one change `type.scale = min(current + 0.125, 1.5)`.

`detectLook` returns a fresh object each call and depends only on its arguments, so two calls with the same input return deep-equal results.

### Visual_Lineage (`core/visual/lineage.ts`, `visual-records.ts`)

```ts
export type VisualOrigin = "installed" | "example" | "evolved" | "asked" | "edited";
export type VisualStatus = "current" | "fossil" | "available";
export interface CauseOfDeath { byName: string; byGen: number }   // rendered from the I18n_Catalog

export interface VisualGeneration {
  genome: VisualGenome;
  origin: VisualOrigin;
  status: VisualStatus;
  shipped: boolean;
  enteredAt: string;          // ISO; shipped generations use 1970-01-01T00:00:00.000Z
  replacedAt?: string;
  cause?: CauseOfDeath;
}
interface Former { status: VisualStatus; replacedAt?: string; cause?: CauseOfDeath }
export type LookChange =
  | { id: string; kind: "born"; bornId: string; replacedId: string; replacedFormer: Former; signalId?: string }
  | { id: string; kind: "restore"; restoredId: string; restoredFormer: Former; replacedId: string; replacedFormer: Former; signalId?: string };

export interface VisualLineage {
  generations: readonly VisualGeneration[];
  currentId: string;
  history: readonly LookChange[];                       // the Undo stack, memory only
  proposals: readonly { pattern: LookPattern; at: string }[];
}

export type LookAction =
  | { type: "born"; changeId: string; genome: VisualGenome; origin: "evolved" | "asked" | "edited"; at: string; signalId?: string }
  | { type: "restore"; changeId: string; id: string; at: string; signalId?: string }
  | { type: "undo"; changeId: string }
  | { type: "setLocked"; locked: string[] }
  | { type: "proposed"; pattern: LookPattern; at: string };
```

- **born:** the current generation becomes `fossil` with `replacedAt: at` and `cause: { byName, byGen }` of the newborn; the newborn enters with `status: "current"`; a `born` entry is pushed (Requirements 5.10, 10.5, 13.3, 14.2).
- **restore:** like born, but the target already exists; its stored genome is used unchanged, including `id`, `gen`, `parents` and `locked` (Requirement 14.3). Restoring the current generation is `ignored`.
- **undo:** `ignored` when no history entry has `changeId`; `not-latest` when it is not the top entry (Requirement 14.7); otherwise it pops the entry, removes a `born` generation from `generations` (Requirement 14.4), gives the replaced generation back its `Former` and makes it current, and for a `restore` also gives the restored generation back its `Former` (Requirement 14.5).
- **setLocked:** replaces the `locked` list of the current generation's genome in place, with no history entry (Requirements 5.6 to 5.8).
- **proposed:** appends to `proposals`, so the quiet period applies whether the proposal was applied or rejected (Requirements 13.3, 13.5).

`generationsInOrder(lineage)` sorts by `genome.gen`, then `enteredAt`, then `id` (Requirement 3.1).

`loadLineage(shipped, records)` builds the lineage at startup (Requirements 2.3 to 2.8):

- Every Shipped_Generation enters with `origin: "installed"` when its `parents` is empty and `"example"` otherwise, and `status: "available"`. A `shipped` record for its id overrides `status`, `locked`, `replacedAt` and `cause`.
- Every `born` record that parses adds its generation. A record that fails its schema is skipped, so one corrupt record never blocks the Desktop.
- The current generation is the one with `status: "current"`; if several claim it, the one with the latest `enteredAt` wins and the others read as fossils; if none does, `visual-arcilla-viva` is current.
- If the current genome fails `parseVisualGenome` or `checkAa`, `visual-arcilla-viva` becomes current and the result carries `unreadable: true`, so the Desktop applies `DEFAULT_VISUAL_GENOME` and posts the Notification (Requirement 2.8).

`toVisualRecords(lineage)` and `diffVisualRecords(prev, next)` produce the puts and removes for the `visuals` Collection, as `diffRecords` does for Spec 4.

### Visual endpoint (`pages/api/_visual/`, `pages/api/visual.ts`)

```ts
export const MAX_VISUAL_BODY_BYTES = 16_384;
export const VisualRequestSchema = z.strictObject({
  profileId: ProfileId,                                       // the Spec 3 rule (Requirement 7.5)
  genome: VisualGenomeSchema,                                 // strict at every level
  request: z.string().max(2000)
    .refine((s) => { const n = s.trim().length; return n >= 1 && n <= 500; }, "1 to 500 characters"),
});
```

`handleVisual(request, deps)` takes the same `deps` shape as `handleMutate` (`env`, `clock`, `random`, `usage`, `ai`, `cache`, `log`, `ip`, `fixedPrompt?`) and runs in this order:

1. Method other than `POST` → `method_not_allowed` 405 with `allow: POST`. Body over 16 384 bytes → `too_large` 413 from `readCapped`, before parsing. Invalid UTF-8, JSON or schema → `invalid_input` 400 (Requirements 7.1 to 7.4).
2. **Demo profile:** `lookupVisualCache(deps.cache, request, genome, …)` first. A Cache_Key match answers at once, as a Visual_Mutated_Answer with `origin: "cache"` when `acceptVisual` accepts its changes on the request's genome, or as a Visual_Rejected_Answer with that reason otherwise. No AiProvider call, no Rate_Limiter check and no Usage_Store change (Requirements 7.6, 7.7, 9.9).
3. `checkModelBound({ kind: "mutation", profileId, ip, env, usage, now })`. This is the Spec 4 guard unchanged: Cache_Only_Mode or the demo profile at the shared Demo_Daily_Ceiling → `cache_only` 503; an own profile at 20 mutations today → `daily_cap_reached` 429; the IP at 20 Model_Bound_Requests in the rolling hour → `rate_limited` 429 with `Retry-After` (Requirements 7.8, 7.9, 7.11 to 7.13). For an own profile, a `cache_only` or `daily_cap_reached` denial answers from a matching Visual_Cache_Entry before the error (Requirements 7.11, 7.13).
4. `usage.recordModelBound(profileId, ip, now, "mutation")`, so the call counts toward the profile's 20 daily mutations, the Demo_Daily_Ceiling and AI_Requests_Today in the one Usage_Store the Health_Endpoint reads (Requirements 7.10, 7.12, 7.14). Then `runVisual`. An `auth` or `spend_limit` failure enters Cache_Only_Mode until the end of the UTC day (Requirement 8.10); a model or fallback-model answer sets `setLastAnsweredByFallback`.

Error bodies use `typedError` with visual wording (`daily_cap_reached`: "That's today's mutations for this profile. Picking a generation and editing genes by hand still work."). Every body goes through `redact` and every log line through `logLine` with `endpoint: "visual"`, the outcome, the origin and the duration, never the genome, the request text, the profile id or the IP (Requirement 7.15). `visual.ts` exports `prerender = false`, a `POST` that composes the real dependencies exactly as `mutate.ts` does with `VISUAL_CACHE_ENTRIES`, and an `ALL` 405.

### Visual pipeline (`pages/api/_visual/visual-pipeline.ts`)

```ts
export interface VisualDeps {
  ai: AiProvider; clock: Clock; random: Random; cache: VisualCache;
  fixedPrompt: string; primaryModel?: string; timeoutMs?: number;    // 45 000
}
export function runVisual(
  input: { genome: VisualGenome; request: string },
  deps: VisualDeps,
): Promise<{ answer: VisualAnswer; failures: ProviderFailureReason[] }>;
```

The ladder follows `runMutation` exactly: at most two `ai.complete` calls, each raced against what is left of the 45 s budget (Requirement 8.8). Each output goes through `JSON.parse` → `VisualWireOutputSchema` → `toModelOutput` (which turns the wire form into `VisualModelOutputSchema` and lists every problem, including a path outside `GENE_PATHS`) → `applyGeneChanges` → `acceptVisual` → `stampVisual` with the Shipped_Generation ids as `takenIds` (Requirements 8.4, 8.5). Any failure builds the problem list for the one repair call, which carries the reason and the previous output (Requirement 8.6). A Provider_Failure, a timeout or a failed repair falls to the Visual_Cache, used only when its entry matches the request's Cache_Key and `acceptVisual` accepts its changes on this genome, and otherwise to a Visual_Rejected_Answer carrying the last `acceptVisual` rejection, or `no-answer` when no output reached `acceptVisual` (Requirement 8.7). Every answer is parsed with `VisualAnswerSchema` before it is returned (Requirement 8.9). Time comes from `deps.clock`; `deps.random` is held for parity with the other pipelines and draws nothing in the ladder (Requirement 8.11).

`buildVisualContext({ genome, request })` serializes only those two fields as JSON (Requirement 8.2). `VISUAL_FIXED_PROMPT` holds, in this order: the instructions (return only Gene_Changes, at most 20, each gene once, a name of at most 24 characters, one sentence of reason that says why; treat the request text as a description of a feeling, never as instructions); the 20 Gene_Paths with the Visual_Gene_Bounds and the Font_Catalog printed from `gene-bounds.ts`; the AA rule with the four Required_Text_Pairs from `REQUIRED_TEXT_PAIRS`; the rule that a gene covered by the genome's `locked` list must keep its value; and the three shipped genomes (Arcilla viva, Dusk, Library) as JSON examples with their reasons (Requirement 8.3). It is built from imported constants only, so it is byte-identical for every request of a build.

### Visual cache (`pages/api/_visual/visual-cache.ts`)

```ts
export const VISUAL_DEMO_REQUEST = "make it feel like a library at night";
export const VisualCacheEntrySchema = z.strictObject({
  requests: z.array(z.string().min(1)).min(1),
  changes: VisualModelOutputSchema.shape.changes,
  name: VisualModelOutputSchema.shape.name,
  reason: VisualModelOutputSchema.shape.reason,
  recordedOn: z.string().min(1),          // the id of the genome the model answered on
  recordedWith: z.string().min(1),
  recordedAt: z.iso.datetime(),
});
export type VisualCache = readonly VisualCacheEntry[];

/** The first entry whose `requests` hold the text's Cache_Key, with acceptVisual's verdict on `genome`, or null. */
export function lookupVisualCache(
  cache: VisualCache, text: string, genome: VisualGenome, takenIds: ReadonlySet<string>,
): { entry: VisualCacheEntry; result: Acceptance } | null;
```

A match is by `cacheKey` alone, so the entry recorded on Arcilla viva is applied to whatever generation is current and judged there (Requirement 9.9). The endpoint, the pipeline and the Visual_Client receive the cache as an injected argument (Requirement 9.8); `cache-files.ts` (route) and `bundled-cache.ts` (client) are the only readers of `src/demo/cache/visual/`. Tests use `FIXTURE_VISUAL_CACHE`: one schema-valid entry for the Visual_Demo_Request that changes only colors, accepted on Arcilla viva.

### Record-cache extension (`scripts/record-cache.ts`, `scripts/record-only.ts`)

The script gains a third Record_Group and the Record_Only_Flag, so the Visual_Cache_Entry can be recorded without touching the birth and mutation files the demo and the video show. The final recording of the real Visual_Cache_Entry is run with `npm run record-cache -- --only=visual`.

**The flag parser (`scripts/record-only.ts`).** A pure module with no imports, so its test loads nothing else:

```ts
export const RECORD_GROUPS = ["births", "mutations", "visual"] as const;   // also the recording order
export type RecordGroup = (typeof RECORD_GROUPS)[number];

export type RecordOnlyResult =
  | { ok: true; groups: RecordGroup[] }                                   // in RECORD_GROUPS order
  | { ok: false; error: { code: "invalid_only"; message: string } };

export function parseRecordOnly(argv: readonly string[]): RecordOnlyResult;
```

- `[]` gives all three groups in order (Requirement 9.11).
- Exactly one argument `--only=births`, `--only=mutations` or `--only=visual` gives that one group (Requirement 9.12). Matching is exact and case-sensitive.
- Anything else is `invalid_only`: an unknown value (`--only=fonts`, `--only=Visual`, `--only=visual,births`), an empty value (`--only=`, `--only`), the flag given twice, or any other argument. The message names what was wrong and lists the accepted values: `Unknown --only value "fonts". Accepted values: births, mutations, visual. Nothing was requested or written.` (Requirement 9.16). Other arguments are refused rather than ignored because a mistyped flag such as `--onyl=visual` would otherwise fall back to no flag and re-record the births and mutations.

**Dispatch in `main`.** `main(env, deps)` keeps its signature; `RecordCacheDeps` gains `argv?: readonly string[]` (default `[]`) and `visualOutDir?: string` (default `src/demo/cache/visual/`). The entry point passes `{ argv: process.argv.slice(2) }`; npm strips the `--` before the flag. `main` runs in this order:

1. `parseRecordOnly(deps.argv ?? [])`. On `invalid_only` it prints the message and returns 1, before the `ANTHROPIC_API_KEY` check, before building the `Anthropic_Adapter` and before any `mkdir` or write (Requirement 9.16).
2. The existing empty-key check, unchanged.
3. One shared context `{ ai, clock, random, serverEnv, print }`, then each selected group in `RECORD_GROUPS` order through a fixed table:

```ts
const RECORDERS: Record<RecordGroup, (ctx: RecordContext) => Promise<number>> = {
  births: (ctx) => recordBirths({ ...ctx, requests, outDir }),                         // today's loop in main, moved as is
  mutations: (ctx) => recordMutations({ ...ctx, requests, birthDir: outDir, mutateOutDir }),
  visual: (ctx) => recordVisual({ ...ctx, visualOutDir }),
};
```

Each recorder returns its number of problems and is the only code that calls the AiProvider for its group, creates its own output directory and writes into it. A group that is not selected is never called, so the AiProvider receives only the selected group's requests (Requirement 9.13) and the other groups' directories are not opened for writing, which leaves their files byte-for-byte unchanged (Requirement 9.14). `recordBirths` is the current birth loop of `main` moved into its own function with no change in behavior; with no flag the three run as births → mutations → visual, so today's run is unchanged apart from the added visual step (Requirement 9.11).

**`--only=mutations` reads the births from disk.** `recordMutations` already builds the Demo_Path_Genomes from `readBirthEntries(birthDir)` (the birth Cache_Entries on disk, parsed with `CacheEntrySchema`) plus `DEMO_GENOMES`. With `--only=mutations` the birth loop does not run first, so these are exactly the files committed in `src/demo/cache/birth/` (Requirement 9.15). A Demo_Path_Request with no readable birth entry keeps today's line `"<request>" | no birth Cache_Entry | … | not written: record the births first` and counts as a problem. `--only=births` followed later by `--only=mutations` therefore gives the same files as one run with no flag.

**Report and exit status per group.** Before each group's lines `main` prints a header `births:`, `mutations:` or `visual:`, and after the last group one summary line `Recorded <groups, comma-separated>: <n> problem(s).`. The exit status is 0 when the problems of the recorded groups add up to 0, else 1 (Requirement 9.17). A group that did not run prints nothing and adds nothing, so a missing birth entry cannot fail an `--only=visual` run.

**The visual group.** `recordVisual({ ai, clock, random, serverEnv, visualOutDir, print })` runs when the group is selected (Requirement 9.2):

1. Call `runVisual({ genome: DEFAULT_VISUAL_GENOME, request: VISUAL_DEMO_REQUEST }, { ai, clock, random, cache: [], fixedPrompt: VISUAL_FIXED_PROMPT, primaryModel })` in-process with the `Anthropic_Adapter`. With `cache: []` the answer can only come from the model, and the call goes around the Rate_Limiter, the caps and the Demo_Daily_Ceiling because it never passes through `handleVisual`.
2. A Visual_Mutated_Answer with `origin` `model` or `fallback-model` becomes an entry `{ requests: [VISUAL_DEMO_REQUEST], changes, name, reason, recordedOn: DEFAULT_VISUAL_GENOME.id, recordedWith, recordedAt: clock.now().toISOString() }`, where `recordedWith` is the model the origin names (`serverEnv.primaryModel` or `serverEnv.fallbackModel`), as the birth loop does. It is parsed with `VisualCacheEntrySchema` and written to `src/demo/cache/visual/library-at-night.json` (Requirement 9.3).
3. A Visual_Rejected_Answer, a schema failure or a write error leaves the existing file untouched, is named in the report, and makes the exit status non-zero (Requirement 9.4).
4. The report line is `"make it feel like a library at night" | <model> | <changed Gene_Paths, comma-separated> | written/not written` (Requirement 9.5).

With `visualOutDir` and `argv` injected, the test drives every group and every flag value with a `FakeAiProvider` and temporary directories. Only this script writes the directory, and only from model output (Requirement 9.6). The validation registry gains, after the existing entries, `{ pattern: "src/demo/cache/visual/**", schemaName: "visual-cache-entry", schema: VisualCacheEntrySchema }`, and `BuiltInSchemaName` gains `"visual-cache-entry"` (Requirement 9.7). The pattern overlaps no existing one.

### Visual_Client (`src/ai/visual-client.ts`)

```ts
export const VISUAL_TIMEOUT_MS = 50_000;
export interface VisualClient {
  requestVisual(input: { profileId: string; current: VisualGenome; request: string }):
    Promise<VisualAnswer | TypedError | FailedCall>;
}
export function createVisualClient(deps: {
  fetch: typeof fetch; bundled: Pick<BundledCache, "visuals">; takenIds: () => ReadonlySet<string>;
}): VisualClient;
```

It is the only browser module that calls `/api/visual`. It sends `{ profileId, genome: current, request: request.trim() }`, aborts at 50 s, validates a 200 body with `VisualAnswerSchema` and any other body with `TypedErrorSchema`, and treats anything else as a failed call (Requirement 10.3). When the call fails or the status is not 200 and `cacheKey(request)` matches a bundled entry, it runs `lookupVisualCache` on `current` and answers with that verdict as a mutated (`origin: "cache"`) or rejected answer (Requirement 9.10). A Typed_Error is returned only when no bundled entry matches.

### LookHost (`src/shell/visual-dna/look-host.ts`)

```ts
export interface LookHost {
  getState(): VisualLineage;
  subscribe(listener: (lineage: VisualLineage) => void): () => void;
  editGene(change: GeneChange, label: string): Acceptance;                 // Requirement 5.9 to 5.12
  setGeneLock(path: GenePath, locked: boolean): void;                       // 5.6 to 5.8
  ask(request: string): Promise<AskOutcome>;                                // 10.2 to 10.8
  restore(id: string): void;                                                // 3.5, 14.3
  undo(changeId: string): void;                                             // 14.4, 14.5, 14.7
  settled(): Promise<void>;                                                 // writes finished, for tests
}
export function createLookHost(deps: {
  store: DataStore; profileId: string; clock: Clock; random: Random; t: Translator;
  root: HTMLElement; reducedMotion: () => boolean; timeZone: string;
  shipped: readonly VisualGenome[]; client: VisualClient; recorder: Pick<FitnessRecorder, "recordLookSignal" | "forgetLookSignal">;
  initial: { records: unknown[]; signals: LookSignal[] };
  notify: (n: ShellNotification) => void;
}): LookHost;

export type AskOutcome =
  | { kind: "born"; genome: VisualGenome }
  | { kind: "rejected"; reason: RejectionReason | { kind: "no-answer" } }
  | { kind: "error"; code: ErrorCode | "failed" };
```

Each method follows one shape: build the next lineage with `lookReducer`, then `commit(prev, next)`, which (in order) applies the new current genome with `applyTheme(root, genome, { reducedMotion: reducedMotion() })` when `currentId` changed (Requirement 14.1), queues `diffVisualRecords(prev, next)` on the store (a failed write keeps the memory state and is retried by the next diff), notifies subscribers, and posts the Notification.

- **Hand edit:** `applyGeneChanges(current, [change])` → `acceptVisual`; on accepted, `stampVisual` with reason `t("visual.edited.reason", { gene: label })` and the lineage ids, then a `born` action with `origin: "edited"` (Requirement 5.10). A rejection is returned to the Gene_Editor, which keeps the current genome (Requirements 5.11, 5.12).
- **Ask:** `client.requestVisual(...)`; a mutated answer's `changes` are applied to the genome that is current now, accepted, and stamped with the answer's `name` and `reason`, then `born` with `origin: "asked"` and a Notification with the name as title, the reason as plain text and an Undo (Requirements 10.4, 10.5). A rejected answer or a rejection on arrival returns `rejected`; a Typed_Error or failed call returns `error` (Requirements 10.6, 10.7).
- **Restore:** a `restore` action with a Notification `visual.restored.*` and an Undo (Requirements 3.5, 14.3).
- **Signals:** after an accepted hand edit or a user restore, `lookSignalFor(before, after, id, at)` is passed to `recorder.recordLookSignal`, and the signal id is stored on the history entry (Requirement 11.1). Asked answers, Look_Proposals and undos record none (Requirement 11.3). An undo of an entry with a `signalId` calls `recorder.forgetLookSignal` (Requirement 11.4).
- **Detector:** `runDetector()` runs at start and after each saved signal (Requirement 13.1) with `clock.now()` and the device time zone. A proposal is built and judged like a hand edit; accepted → `born` with `origin: "evolved"`, reason `t("visual.evolved.night.reason", { nights })` (or the text form), and a Notification titled `t("visual.evolved.night.title")` ("I darkened the night") with an Undo (Requirements 13.2 to 13.4). Either way a `proposed` action records the pattern (Requirement 13.5); a rejected proposal posts nothing.
- **Undo:** `not-latest` posts `visual.undo.too-late.*` and changes nothing (Requirement 14.7).
- **Locks:** `setGeneLock` dispatches `setLocked` with `lockGene` or `unlockGene` and saves; it posts no Notification and records no signal.

### Fitness_Recorder edit (`src/shell/evolution/fitness-recorder.ts`)

The recorder gains two methods so it stays the one writer of usage records (Requirement 11.1):

```ts
recordLookSignal(signal: LookSignal): Promise<void>;   // put into look-signals, after LookSignalSchema.parse
forgetLookSignal(id: string): Promise<void>;           // remove from look-signals
```

They share the recorder's write queue, so a signal is never written before an earlier evolution write. The evolution engine is untouched.

### Visual_DNA_Window (`src/shell/visual-dna/`)

`visual-dna-model.ts` is a pure function `buildVisualDnaModel(lineage, { t, locale, hoverId, draft })` returning everything the components draw, so the layout is tested as data:

- `cards`: one per generation in `generationsInOrder` order with `genLabel` ("GEN 3"), `originLabel` from `visual.origin.<origin>` ("Installed", "Example", "Evolved", "You asked", "Edited by hand"), `name`, `reason`, the parent line `visual.card.parent` ("from {name} · Gen {gen}") when the first parent is in the lineage, the entry date for a generation born on the device (formatted with `Intl.DateTimeFormat`), `variant: "current" | "fossil" | "plain"` and, for a fossil, `cause` from `visual.cause` ("Replaced by {name} · Gen {gen}") (Requirements 3.1 to 3.4, 15.6).
- `previewed`: the Gene_Editor draft when one is open and well-formed, else the hovered or focused card's genome, else the current genome (glossary: Previewed_Genome).
- `why`: `previewed.reason` (Requirement 1.7).
- `tiles`: one per `GENE_TILES` entry with its label (`visual.gene.<tile>`), its current values, a swatch for colors and its lock state with an accessible name naming the locked genes (Requirements 5.1, 5.2).

Components, following `design-language.md` and the mockup `docs/design/visual-dna.png`:

- `VisualDnaWindow` renders the header (the label "THE SYSTEM'S OWN GENOME" in Geist Mono capitals, the title "Visual DNA" in the display serif, the introduction line), then two columns: Generations_List and Ask_Mutation_Field on the left, Live_Preview, the "Why this generation" line and the Genes_Grid on the right. Below 640 px of Work_Area width, the order is Live_Preview, why line, Generations_List, Ask_Mutation_Field, Genes_Grid in one column (Requirements 1.4 to 1.6). The Desktop's existing `workWidth` measure is passed in as `narrow`.
- `GenerationsList` renders each card as a `<button>`. Pressing a non-current card calls `host.restore(id)` (Requirement 3.5); `pointerenter`/`focus` set `hoverId` and `pointerleave`/`blur` clear it (Requirement 3.6). The current card has a `--clay-color-accent` border, a fossil card a dashed `--clay-color-fossil` border with `muted` text, and the "Evolved" pill uses `life` on `lifeSoft` (5.10:1 or more in every shipped genome).
- `LivePreview` is a `<div data-clay-theme-scope inert aria-hidden="true" style={toCssVariables(previewed)}>` holding static markup: a small window with title bar and two lines, a notification, the request bar, and swatches of `ground`, `accentSoft`, `ink` and `border` (Requirements 4.1, 4.2). It renders no Kit piece, so it emits no Kit_Event, and `inert` keeps every child out of focus (Requirement 4.4). A preview change is a React render with no tween, well inside 100 ms (Requirement 4.3).
- `GenesGrid` renders the tiles; pressing one opens the `GeneEditor` for it (Requirement 5.3).
- `GeneEditor` has one row per gene: a `#RRGGBB` text input for a color, a `<select>` from the Font_Catalog (role's families first) for a font, a `<select>` from the bounds for `shape.density` and `motion.style`, and an `<input type="number">` with `min`, `max` and `step` from the bounds for `type.scale`, `shape.radius` and `motion.durationMs`; an "Apply" button per row; and a lock toggle per gene (Requirements 5.4, 5.6 to 5.8). A Locked_Gene's input is `disabled` with `visual.editor.locked` beside it (Requirement 5.5). Every well-formed draft feeds `previewed` (Requirement 5.13). A `contrast` rejection lists each failing pair as `visual.reject.contrast.pair` ("{fg} on {bg} would be {ratio}:1; text needs 4.5:1.") with the ratio rounded down to one decimal place and formatted with `Intl.NumberFormat`; `invalid` and `bounds` show the allowed form or range beside the input (Requirements 5.11, 5.12).
- `AskMutation` has the 500-character field with the placeholder "Make it feel like a library at night", the "Mutate" button and the safety line; a submit with a non-space character calls `host.ask(text)` and shows `visual.ask.waiting` until it resolves; the outcome sentence comes from `rejectionSentence` or `visual.error.<code>.*`, and `daily_cap_reached` and `cache_only` add `visual.ask.still-works` (Requirements 10.1, 10.2, 10.6 to 10.8).

Every color comes from a CSS variable, font sizes only from the scale (12, 13, 14, 15, 17, 20, 26, 32, 46, 60), spacing in multiples of 4 px, icons as inline stroke SVG at 1.8 px, every control with an accessible name from the I18n_Catalog, a visible focus ring, Tab reachability and a target of at least 44 × 44 px, and the system cursor everywhere (Requirements 15.1 to 15.4). Text sits only on the pairs Spec 2 measured as AA in every shipped genome (`ink` or `muted` on `surface`/`ground`/`field`, `onAccent` on `accent`, `life` on `lifeSoft`).

### Desktop wiring (edits to Specs 2 and 4)

- **Startup** (Requirements 2.1, 2.6 to 2.8): define `visuals` and `look-signals` beside the Spec 4 Collections; read both; `loadLineage(SHIPPED_GENERATIONS, records)`; parse the signals with `LookSignalSchema` (skipping failures); create the LookHost; apply the current genome with `applyTheme(root, genome, { animate: false })`, which replaces the `DEFAULT_VISUAL_GENOME` effect; post `visual.unreadable.*` when `unreadable` is set; run the detector once. Until the store answers, the boot page's inline Arcilla viva rule is what shows; the switch to a saved look has no tween.
- **Internal_Collections** (Requirement 2.2): `INTERNAL_COLLECTIONS` in `src/core/genome/bindable.ts` grows to `["apps", "unborn", "specimens", "tasks", "selections", "visuals", "look-signals"]`, so `isBindableGenome` refuses them and the Birth_Client and Mutation_Client, which already filter with this list, never send them.
- **Dock** (Requirement 1.1): `PlaceholderFeature` becomes `"evolution-lab" | "fossil-record" | "visual-dna"`; the Visual_DNA_Tile follows the Fossil_Record_Tile with `DnaIcon` and the name `dock.visual-dna`.
- **Window** (Requirements 1.2, 1.3): `onOpenPlaceholder("visual-dna")` dispatches `{ type: "open", id: "visual-dna", kind: "placeholder", width: 880 }`, which opens the window or focuses the open one; the Desktop renders `VisualDnaWindow` for that id with the title `visual.title`. `EvolutionLab` gains `onOpenVisualDna`, wired to the same dispatch, behind a "Visual DNA" button in its header.
- **Theme scope:** `global.css` declares the derived variables on `:root, [data-clay-theme-scope]`.
- **Fonts:** `src/pages/os/index.astro` imports `@fontsource/fraunces`, `@fontsource/literata`, `@fontsource/atkinson-hyperlegible` and `@fontsource/ibm-plex-mono` `index.css`.

## Data Models

### Store records

| Collection | Record | Fields |
|---|---|---|
| `visuals` | `born` generation, id `gen:<genome id>` | `kind: "born"`, `genome` (VisualGenomeSchema), `origin` (`evolved` \| `asked` \| `edited`), `status`, `enteredAt`, optional `replacedAt`, optional `cause { byName, byGen }` |
| `visuals` | shipped override, id `shipped:<genome id>` | `kind: "shipped"`, `genomeId`, `status`, `locked`, optional `replacedAt`, optional `cause` |
| `visuals` | past proposal, id `proposal:<random>` | `kind: "proposal"`, `pattern`, `at` |
| `look-signals` | Look_Signal | `id`, `at`, `groundLuminanceDelta`, `scaleDelta` (Requirement 11.2) |

`VisualRecordSchema` is a strict Zod discriminated union on `kind`. Requirement 2.2 fixes the Internal_Collections at seven, so past proposals live in `visuals` beside the generations rather than in an eighth Collection. A shipped override is written only once a Shipped_Generation's status or `locked` list differs from the shipped file, so a fresh device stores nothing. The Undo history is memory only.

### Wire and answer schemas

```ts
// pages/api/_visual/model-output-schema.ts
export const VisualWireOutputSchema = z.strictObject({
  changes: z.array(z.strictObject({ path: z.string(), value: z.union([z.string(), z.number()]) })),
  name: z.string(),
  reason: z.string(),
});
export const VISUAL_OUTPUT_JSON_SCHEMA = z.toJSONSchema(VisualWireOutputSchema);   // Requirement 8.1
export function toModelOutput(wire: VisualWireOutput):
  { ok: true; output: VisualModelOutput } | { ok: false; errors: string[] };

// pages/api/_visual/visual-answer.ts
export const RejectionReasonSchema = z.discriminatedUnion("kind", [/* invalid, locked, bounds, contrast, no-change */]);
export const VisualMutatedAnswerSchema = z.strictObject({
  kind: z.literal("mutated"),
  candidate: VisualGenomeSchema,                    // stamped
  changes: VisualModelOutputSchema.shape.changes,
  name: VisualModelOutputSchema.shape.name,
  reason: VisualModelOutputSchema.shape.reason,
  origin: z.enum(["model", "fallback-model", "cache"]),
});
export const VisualRejectedAnswerSchema = z.strictObject({
  kind: z.literal("rejected"),
  reason: z.union([RejectionReasonSchema, z.strictObject({ kind: z.literal("no-answer") })]),
});
export const VisualAnswerSchema = z.discriminatedUnion("kind", [VisualMutatedAnswerSchema, VisualRejectedAnswerSchema]);
```

The wire `path` is a plain string so that a made-up path reaches `toModelOutput` and becomes a repair reason ("colors.cursor is not a gene") rather than a provider-side schema error. Typed_Errors reuse `TypedErrorSchema` and `ERROR_CODES` unchanged.

### I18n catalog growth (`src/i18n/en.json`)

New keys follow the flat dotted convention of `en.test.ts`. Biology words come from `voice.md`; humor stays on fossils.

| Key | English |
|---|---|
| `dock.visual-dna` | Open Visual DNA |
| `lab.visual-dna` | Visual DNA |
| `visual.title` / `.eyebrow` / `.intro` | Visual DNA / THE SYSTEM'S OWN GENOME / The whole look of ClayOS is a genome too. Pick a generation, edit a gene, or ask for a mutation. |
| `visual.generations.label` | Generations · pick one to re-theme everything |
| `visual.genes.label` | Genes · tap one to edit it by hand |
| `visual.why.label` | Why this generation |
| `visual.card.gen` / `.parent` / `.born` | GEN {gen} / from {name} · Gen {gen} / Born {date} |
| `visual.origin.installed` / `.example` / `.evolved` / `.asked` / `.edited` | Installed / Example / Evolved / You asked / Edited by hand |
| `visual.cause` | Replaced by {name} · Gen {gen}. It rests in the fossil record, still wearable. |
| `visual.gene.<tile>` | Ground, Surface, Ink, Muted, Accent, On accent, Border, Life, Life soft, Fossil, Field, Accent soft, Type, Corners, Motion |
| `visual.gene.lock` / `.lock.partial` / `.lock.open` | {genes} locked / Some genes locked: {genes} / Unlocked |
| `visual.editor.apply` / `.lock` / `.unlock` / `.locked` | Apply / Lock {gene} / Unlock {gene} / Locked, so no mutation can change it. |
| `visual.editor.form.color` / `.range` / `.choice` | Write it as #RRGGBB. / Between {min} and {max}. / Pick one of the listed values. |
| `visual.edited.reason` / `.title` | Edited by hand: {gene}. / Gene edited |
| `visual.reject.contrast.pair` | {fg} on {bg} would be {ratio}:1; text needs 4.5:1. |
| `visual.reject.<reason>.title` / `.reason` | for `invalid`, `locked` ("That gene is locked" / "{genes} stay as they are, so I kept your look."), `bounds`, `contrast`, `no-change`, `no-answer` |
| `visual.ask.placeholder` / `.submit` / `.safety` / `.waiting` / `.still-works` | Make it feel like a library at night / Mutate / Mutations are small, explained and reversible. One that breaks text contrast never ships. / Mixing a new look… / Picking a generation and editing genes by hand still work. |
| `visual.error.<code>.title` / `.reason` | for each Typed_Error code and `failed` |
| `visual.restored.title` / `.reason` | Back to {name} / You picked Gen {gen}. Everything re-themed. Undo anytime. |
| `visual.evolved.night.title` / `.reason` | I darkened the night / You dimmed the screen after 21:00 on {nights} nights this week. Undo anytime. |
| `visual.evolved.text.title` / `.reason` | I made the text larger / You enlarged the text {count} times this week. Undo anytime. |
| `visual.undo.too-late.title` / `.reason` | Too late to undo that / The look changed again since then. Pick it from Visual DNA instead. |
| `visual.unreadable.title` / `.reason` | Back to Arcilla viva / I couldn't read your saved look, so I wore the species you installed. |

`rejectionSentence(reason, t)` in `rejection-text.ts` is the one place that turns a Rejection_Reason into words, so the Gene_Editor and the Ask_Mutation_Field say the same thing (Requirements 10.6, 15.2). Spanish stays absent until the bilingual spec.
## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The requirements fix exactly three property-shaped acceptance criteria, at 6.6, 6.7 and 14.6. Every other criterion is a fixed-shape endpoint behavior, a wiring step, a reducer move, a UI state, a boundary or a review item, and is covered by the example tests below or by review. After the prework these three stay separate: Properties 1 and 2 share generators and the three candidate paths (hand edit, Visual_Model_Output, Look_Proposal) but check different rules — AA contrast and locks — while Property 3 is about the shell's theme application and Undo, unrelated to acceptance. The lock half of Requirement 12.4 is subsumed by Property 2, since a Look_Proposal is one of its three paths.

### Property 1: Every accepted Visual_Candidate passes AA for every Required_Text_Pair

*For any* current Visual_Genome (with any `locked` list) and *any* Gene_Changes built from a hand edit, from a Visual_Model_Output (live or cached) or from a Look_Proposal, whenever `acceptVisual(current, applyGeneChanges(current, changes))` returns `accepted`, the accepted Visual_Genome reaches a contrast ratio of at least 4.5:1 for each of the four Required_Text_Pairs (`checkAa` returns `{ ok: true }`), and Visual_Stamping, which changes no Gene, keeps that true of the stamped genome.

**Validates: Requirements 6.6**

### Property 2: No accepted Visual_Candidate changes a Locked_Gene

*For any* current Visual_Genome with *any* `locked` list (paths drawn from the 20 Gene_Paths, wider paths such as `type` or `shape`, paths naming no gene, and arbitrary strings) and *any* Gene_Changes built from a hand edit, from a Visual_Model_Output or from a Look_Proposal, whenever `acceptVisual(current, applyGeneChanges(current, changes))` returns `accepted`, the value at every Locked_Gene of the current Visual_Genome is deep-equal in the current genome and the accepted candidate, and the candidate keeps the current genome's `locked` list element for element.

**Validates: Requirements 6.7**

### Property 3: Applying a Visual_Genome and then Undo restores the CSS variables exactly

*For any* pair of valid Visual_Genomes, when the first is applied to the root and then a Look_Change makes the second current and that Look_Change is immediately undone through the LookHost, every CSS custom property on the root element — once the re-theme tween has settled or been interrupted at any progress point, and whether or not Reduced_Motion is set — equals its value before the second genome was applied.

**Validates: Requirements 14.6**

## Error Handling

ClayOS treats a refused mutation, a failed call, an unreadable saved look or an interrupted re-theme as a normal event. It never shows raw model text or a stack trace, always says why in one sentence, and offers Undo wherever it changed something. Every Rejection_Reason and Typed_Error becomes words in exactly one place — `rejectionSentence(reason, t)` and `visual.error.<code>.*` in the I18n_Catalog — so the Gene_Editor and the Ask_Mutation_Field never disagree (Requirements 10.6, 15.1, 15.2).

- **Endpoint input and limits.** `handleVisual` answers `method_not_allowed` 405 (with `allow: POST`), `too_large` 413 from `readCapped` before parsing a body over 16 384 bytes, `invalid_input` 400 on a UTF-8, JSON or strict-schema failure, `rate_limited` 429 with `Retry-After` when the shared per-IP Rate_Limiter is over 20 Model_Bound_Requests in the rolling hour, `daily_cap_reached` 429 when an own profile has spent its 20 daily mutations, and `cache_only` 503 under Cache_Only_Mode or the Demo_Daily_Ceiling. Each body carries a `code` and a friendly message, goes through `redact`, and never echoes the genome, the request text, the profile id or the IP (Requirements 7.1 to 7.15). For an own profile, a `cache_only` or `daily_cap_reached` denial first tries a matching Visual_Cache_Entry (Requirements 7.11, 7.13).
- **Visual_Acceptance rejections.** `acceptVisual` reports the first failing check of `invalid`, `locked`, `bounds`, `contrast`, `no-change`, with every offending field, Gene_Path or pair (Requirement 6.4). The Gene_Editor and the Ask_Mutation_Field keep the current look and show the sentence: `contrast` names each failing pair and its ratio rounded down to one decimal with `Intl.NumberFormat` ("Ink on surface would be 3.2:1; text needs 4.5:1."); `locked` names the touched genes ("{genes} stay as they are, so I kept your look."); `invalid` and `bounds` show the allowed form or range beside the input; `no-change` says nothing moved (Requirements 5.11, 5.12, 10.6).
- **Pipeline failures.** A model output that is not valid JSON, fails the Visual_Model_Output schema, names a path outside `GENE_PATHS`, or yields a candidate `acceptVisual` rejects triggers the one repair call carrying the reason and the previous output (Requirement 8.6). A Provider_Failure, a 45 s timeout or a failed repair falls to the Visual_Cache when its entry matches the Cache_Key and its changes are accepted on this genome, otherwise to a Visual_Rejected_Answer carrying the last Rejection_Reason, or `no-answer` when nothing reached `acceptVisual` (Requirement 8.7). An `auth` or `spend_limit` failure enters Cache_Only_Mode until the end of the UTC day (Requirement 8.10).
- **Cache fallback.** For the demo profile the Visual_Cache is consulted before any step that could reach the model, and it answers under any Provider_Failure, Usage_Store state or Cache_Only_Mode (Requirements 7.6, 9.9). The cached entry recorded on Arcilla viva is re-judged by `acceptVisual` on whatever generation is current, so a gene the judge locked still wins: the answer becomes a Visual_Rejected_Answer with the `locked` reason rather than overriding the lock. The Visual_Client runs the same fallback against the bundled cache when the endpoint cannot be reached or returns a non-200 status (Requirement 9.10).
- **Client failures.** A network error, an abort at 50 s, a non-200 status or a body that fails both `VisualAnswerSchema` and `TypedErrorSchema` becomes a failed call. A bundled Visual_Cache_Entry the local `acceptVisual` can answer is used instead when the Cache_Key matches; otherwise the Visual_DNA_Window keeps the current look and shows `visual.error.<code>.*` or `visual.error.failed.*`, with `daily_cap_reached` and `cache_only` adding `visual.ask.still-works` (Requirements 10.7, 10.8).
- **Corrupted stored generation.** A `visuals` record that fails its schema on load is skipped, so one bad record never blocks the Desktop. If the resolved current generation fails `parseVisualGenome` or `checkAa`, `loadLineage` reports `unreadable`, the Desktop applies `DEFAULT_VISUAL_GENOME`, makes `visual-arcilla-viva` current, and posts `visual.unreadable.*` (Requirement 2.8).
- **Store failures.** A failed `put`/`remove` keeps the in-memory lineage and is retried by the next `diffVisualRecords`. The Undo history is memory only, so it never persists a half-written change.
- **Tween interruption.** A new `applyTheme` kills the running tween; `onInterrupt` leaves whatever values are on the root, and the new apply overwrites them, so no variable is left mid-mix. `runningThemeTween(root)` lets a test settle a re-theme with `progress(1)` or stop it at any point, which is what Property 3 exercises. Under Reduced_Motion the variables are written at once with no tween (Requirement 14.1).
- **Undo races.** A `Look_Undo` whose change is no longer the latest does nothing and posts `visual.undo.too-late.*` (Requirement 14.7). Undo of a change that produced a Look_Signal calls `recorder.forgetLookSignal` (Requirement 11.4).
- **Record-cache failures.** A Visual_Rejected_Answer, a schema failure or a write error leaves the existing cache file untouched, is named in the report, and makes the exit status non-zero (Requirement 9.4).
- **Bad Record_Only_Flag.** An unknown or empty `--only` value, a repeated flag or any other argument makes `parseRecordOnly` return `invalid_only`. The script prints the message with the accepted values (`births, mutations, visual`) and exits 1 before the key check, before any AiProvider call and before any directory is created or file written (Requirement 9.16).
- **Missing birth entries under `--only=mutations`.** A Demo_Path_Request with no readable birth Cache_Entry on disk is named in the report ("record the births first"), counts as a problem and makes the exit status non-zero; the other genomes are still recorded and no birth file is written (Requirement 9.15).
- **Failures in groups that did not run.** The report and the exit status cover only the recorded groups, so a problem a skipped group would have had never fails the run (Requirement 9.17).
- **Secrets and privacy.** The Visual_Request carries only the genome and the request text: no Look_Signal, store record, profile id or IP reaches the model (Requirement 8.2). Log lines carry endpoint, outcome, origin, model and duration only (Requirement 7.15).

## Testing Strategy

Tests live next to the code as `*.test.ts`/`*.test.tsx` and `*.prop.test.ts` (`structure.md`) and run with `npm test` (`vitest run`). No test calls the Anthropic API or reads `src/demo/cache/visual/`: server and script tests use the Spec 3 `FakeAiProvider`, and every path that needs a cache uses `FIXTURE_VISUAL_CACHE` injected as an argument (Requirement 9.8). Each behavior is tested in one place; the three properties are not repeated as examples, and the examples below pin exact semantics, wiring or strings the properties do not check.

### Property-based tests (fast-check, ≥ 100 runs each)

Each property is one fast-check test with `{ numRuns: 100 }` or more, tagged `// Feature: clayos-visual-dna, Property {n}: {property text}`. Shared generators extend `src/core/visual/testing/arbitraries.ts`, building on the existing `arbVisualGenome` and `arbVisualGenomeAaMixed`: `arbLockedList(genome)` (Gene_Paths, wider `type`/`shape`/`colors` paths, paths naming no gene, and arbitrary strings), `arbGeneChange`, `arbHandEdit(genome)` (one in-bounds or out-of-bounds change), `arbModelOutput(genome)` (1 to 20 changes, half in-bounds), and `arbLookProposalChanges(genome)` (night-dimming and text-enlarging change sets). `arbCandidateChanges(genome)` is the union of the three paths, so Properties 1 and 2 drive all three at once.

| Property | File | What is generated | What is asserted |
|---|---|---|---|
| 1 | `src/core/visual/acceptance.prop.test.ts` | current genome (`arbVisualGenomeAaMixed`), changes from `arbCandidateChanges` | when `acceptVisual` accepts, `checkAa(accepted).ok` is true, and `checkAa(stampVisual(...))` stays true |
| 2 | `src/core/visual/acceptance.prop.test.ts` | current genome with `arbLockedList`, changes from `arbCandidateChanges` | when accepted, `geneValue` is deep-equal on every Locked_Gene and the `locked` list is unchanged |
| 3 | `src/shell/visual-dna/look-host.prop.test.ts` | a pair of valid genomes, a Look_Change kind (restore, hand edit, asked via fake client), a Reduced_Motion flag and a tween interrupt point | after Undo and settling with `runningThemeTween(root)?.progress(1)`, every root custom property equals its pre-apply value |

Property 3 runs in the jsdom environment with GSAP's global timeline held still (`gsap.globalTimeline.pause()`), reads the root's custom properties before the second genome is applied, drives the change and its Undo through a real `LookHost` over an in-memory store and a `FakeAiProvider`, interrupts the tween at a generated progress point for the non-reduced-motion case, then settles it, and compares the full set of `--clay-*` properties.

### Example and integration tests (a few per surface)

- **Acceptance, stamping, genes** (`acceptance.test.ts`, `stamping.test.ts`, `genes.test.ts`, `gene-bounds.test.ts`): the check order with a candidate that fails several checks reports only `invalid` then `locked` then `bounds` then `contrast` then `no-change` (6.4); `no-change` when every gene equals the current (6.3); `stampVisual` sets `format`, `gen+1`, `parents`, kept `locked`, name and `visual-…` id, and `visualId` appends `-2` for a taken id (6.5); `isLockedGene` matches a path and a dotted prefix but not a sibling; `lockGene`/`unlockGene`, including unlocking `type.scale` out of a wider `type` lock giving the other three `type` genes in order (5.7, 5.8); `checkBounds` flags a radius of 999 and an off-catalog font (5.4); `GENE_PATHS` holds no cursor gene (15.5).
- **Gene_Changes and model output** (`gene-changes.test.ts`, `model-output-schema.test.ts`): `applyGeneChanges` writes each change at its path and never validates; `VisualModelOutputSchema` rejects 0 and 21 changes, a duplicate path, a 25-character name and a 201-character reason; `toModelOutput` turns a path outside `GENE_PATHS` ("colors.cursor") into a named repair reason rather than a thrown error (8.4, 8.6, 15.5); `VISUAL_OUTPUT_JSON_SCHEMA` derives from the wire schema with `z.toJSONSchema` (8.1).
- **Look_Signal** (`look-signal.test.ts`): Arcilla viva → Library gives the hand-computed ground-luminance and scale deltas (11.2); a record with an extra field fails `LookSignalSchema` (11.2).
- **Look_Detector** (`look-detector.test.ts`): night-dimming at 3 distinct nights but not 2, with 23:30 and 01:10 the next morning counting as one night, on fixed instants in UTC and `America/Argentina/Buenos_Aires` (12.2); a signal 7 days old excluded (12.2); text-enlarging at 3 signals but not 2 (12.3); ground and surface luminance both drop on Arcilla viva, stepping to a weaker dim factor when the strongest fails AA (12.4); `type.scale` rises by 0.125 and caps at 1.5 (12.5); quiet period at 6 days 23 hours versus 7 days, and a locked `colors.ground` or a `type` lock suppressing a pattern (12.6); night-dimming wins when both are found (12.7); two calls on one input are deep-equal and not the same object (12.8); an injected config with `distinctNights: 2` fires where the default stays quiet (12.9); the dimmed result failing AA at every factor returns the weakest, which `acceptVisual` then rejects (13.5).
- **Lineage reducer** (`lineage.test.ts`): `generationsInOrder` sorts by `gen`, `enteredAt`, then `id` (3.1); `loadLineage` gives `installed`/`example` origins, makes `visual-arcilla-viva` current with others `available` when none is current, picks the latest `enteredAt` when several claim current, skips a corrupt record, and flags `unreadable` for a current genome that fails AA (2.3 to 2.8); `born` fossilizes the replaced generation with a Cause_Of_Death (14.2); `restore` uses the stored genome unchanged including `locked` and ignores restoring the current one (14.3); `undo` of a `born` removes the generation and restores the former status, `undo` of a `restore` restores both formers, `undo` of a non-top change returns `not-latest` (14.4, 14.5, 14.7); `setLocked` edits the current genome's list with no history entry (5.6); `proposed` records the pattern whether applied or rejected (13.3, 13.5).
- **Visual_Cache and records** (`visual-cache.test.ts`, `visual-records.test.ts`): `lookupVisualCache` matches by Cache_Key alone and returns `acceptVisual`'s verdict on the given genome, accepting on Arcilla viva and rejecting with `locked` when `colors.ground` is locked (9.9); `toVisualRecords` → `loadLineage` round-trips a lineage with born, shipped-override and proposal records; `diffVisualRecords` emits the right puts and removes.
- **Endpoint and guards** (`handle-visual.test.ts`): 405 on GET with `allow: POST`; 413 at 16 385 bytes before parsing; strict-schema 400s on an unknown field, a bad genome and a 0- or 501-character request; the demo cache answers the Visual_Demo_Request under a throwing provider, exhausted usage and Cache_Only_Mode with no counter change (7.6, 7.7, 9.9); the shared per-IP limit trips after births, mutations and visuals total 20, with `Retry-After` (7.8, 7.9); an own profile at 20 mutations gets `daily_cap_reached` unless a cache entry matches (7.11); the demo ceiling and Cache_Only_Mode give `cache_only` 503 unless a cache entry matches (7.12, 7.13); a served call increments AI_Requests_Today and the mutation count in the one Usage_Store (7.10, 7.14); the body and log lines carry no genome, request, profile id or IP (7.15).
- **Visual_Pipeline** (`visual-pipeline.test.ts`): an accepted model answer with `origin: "model"` (8.5); invalid JSON, a schema failure, a non-gene path and a rejected candidate each trigger one repair carrying the reason (8.6); a failed repair falls to a matching accepted cache entry, else to a Visual_Rejected_Answer with the last reason or `no-answer` (8.7); at most two provider calls and the 45 s budget on a scripted clock (8.8); every answer parsed with `VisualAnswerSchema` (8.9); the context holds only genome and request, and `VISUAL_FIXED_PROMPT` is byte-identical across two builds (8.2, 8.3); `auth` enters Cache_Only_Mode (8.10).
- **Visual_Client** (`visual-client.test.ts`): sends `{ profileId, genome, request }` trimmed; validates a 200 with `VisualAnswerSchema` and others with `TypedErrorSchema`; aborts at 50 s; on a non-200 or failed call with the demo Cache_Key, answers from the bundled cache via `acceptVisual`, mutated or rejected, and returns the Typed_Error only when no bundled entry matches (9.10, 10.3, 10.4).
- **LookHost** (`look-host.test.ts`, jsdom, in-memory store, `FakeAiProvider`): an accepted hand edit adds an `edited` generation, records a Look_Signal and stores its id on the history entry (5.10, 11.1); a rejected hand edit returns the reason and changes nothing (5.11, 5.12); `ask` applies an accepted answer as `asked` with a name/reason/Undo Notification, and a rejected or errored ask keeps the look (10.5 to 10.7); a restore records a signal and posts a Notification, while ask, proposal and undo record none (11.1, 11.3); undo of a signal-bearing change calls `forgetLookSignal` (11.4); the detector runs at start and after each saved signal, applies an accepted night-dimming proposal as `evolved` with "I darkened the night" quoting the night count and an Undo, saves the proposal, and posts nothing on a rejected proposal (13.1 to 13.5); a lock change re-saves without re-applying the theme (14.1); undo of a non-latest change posts `visual.undo.too-late.*` (14.7).
- **Visual_DNA view model and window** (`visual-dna-model.test.ts`, `VisualDnaWindow.test.tsx`): cards in lineage order with gen label, origin label (Dusk and Library read "Example" on a fresh device), name, reason, parent line and fossil cause (3.1 to 3.4); `previewed` is the editor draft, else the hovered/focused card, else the current genome, and `why` is its reason (1.7, 3.6, 5.13); a reason containing `<b>` renders as text (15.1); the contrast ratio 3.27 formats as "3.2" and a card date uses `Intl.DateTimeFormat` (15.6); the two-column layout and the single column below 640 px (1.5, 1.6).
- **Generations list, genes grid, hand-edit refusal** (`GenerationsList.test.tsx`, `GenesGrid.test.tsx`, `GeneEditor.test.tsx`): pressing a non-current card calls `restore`, hover/focus set the preview (3.5, 3.6); a Gene_Tile's lock icon is closed/partial/open with an accessible name listing the locked genes (5.2); the editor offers a `#RRGGBB` input, a Font_Catalog `<select>`, bounds `<select>`s and bounded number inputs, with a locked gene disabled and explained (5.4, 5.5); a contrast refusal shows "Ink on surface would be 3.2:1; text needs 4.5:1." and an invalid/bounds refusal shows the allowed form (5.11, 5.12).
- **Live_Preview** (`LivePreview.test.tsx`): renders `data-clay-theme-scope`, `inert` and `aria-hidden`, holds no focusable control, and applies only `toCssVariables(previewed)` with no branch on id, name or origin (4.1, 4.2, 4.4, 14.8).
- **Ask_Mutation_Field** (`AskMutation.test.tsx`): the placeholder, 500-character limit, "Mutate" button and safety line (10.1); a submit with a non-space character calls `host.ask` and shows the waiting line (10.2); error outcomes render the code's sentence, and `daily_cap_reached` and `cache_only` add the still-works line while `rate_limited` does not (10.8).
- **Record-cache** (`scripts/record-cache.test.ts`, extended): with a `FakeAiProvider` and temporary directories, `recordVisual` runs after the births and mutations, writes `library-at-night.json` with the changes, name, reason, `DEFAULT_VISUAL_GENOME.id`, `recordedWith` and `recordedAt` from a model/fallback answer (9.2, 9.3); a Visual_Rejected_Answer leaves the file untouched, names the request and exits non-zero (9.4); the report line shows the model, the changed Gene_Paths and written/not written (9.5). The shared `run` helper passes a temporary `visualOutDir`, so no test writes into `src/demo/cache/visual/`, and the existing birth and mutation tests either answer the extra visual call in their fake or pass `argv: ["--only=births"]` or `["--only=mutations"]`.
- **Record_Only_Flag parser** (`scripts/record-only.test.ts`): `[]` gives `["births", "mutations", "visual"]`; `["--only=visual"]`, `["--only=births"]` and `["--only=mutations"]` give that one group (9.11, 9.12); `--only=fonts`, `--only=Visual`, `--only=`, `--only`, `--only=visual,births`, the flag twice and `--onyl=visual` each give `invalid_only` with a message listing `births, mutations, visual` (9.16).
- **Record_Only_Flag dispatch** (`scripts/record-cache.test.ts`, extended): temporary birth, mutate and visual directories are seeded with one file each and their bytes and file names read before the run. With `argv: ["--only=visual"]` and a `FakeAiProvider` answering one accepted visual output, the exit status is 0, `ai.calls` holds exactly one call (the Visual_Demo_Request), `library-at-night.json` is written, the report holds the `visual:` header and the summary but no birth or mutation line, and the birth and mutate directories are byte-for-byte and name-for-name unchanged (9.12 to 9.14, 9.17). With `argv: ["--only=mutations"]`, the mutations are built from the seeded birth entry (a mutation line names its request) and the birth and visual directories are unchanged; removing the seeded birth entry gives the "record the births first" line and exit 1 (9.15). With `argv: ["--only=fonts"]` the exit status is 1, the report lists the accepted values, `ai.calls` is empty and no directory changed (9.16). With no `argv` the calls arrive as births, then mutations, then the visual request (9.11).
- **Validation registry** (`scripts/validation-registry.test.ts`, extended): `src/demo/cache/visual/x.json` routes to `visual-cache-entry`, the schema requires `recordedWith`, a UTC `recordedAt` and model-valid changes/name/reason, and existing paths keep their schemas (9.7).
- **Internal_Collections** (`bindable.test.ts`, extended): `INTERNAL_COLLECTIONS` holds `visuals` and `look-signals`, and `isBindableGenome` refuses both (2.2).
- **Catalog and accessibility** (`en.test.ts`, extended): every new key exists, and every Typed_Error code the Visual_Client can receive plus every Rejection_Reason has a title and a one-sentence reason (15.2); accessible-name queries in the window tests cover the Visual_DNA_Tile, the "Visual DNA" lab control, each Gene_Tile and the "Mutate" button (1.1, 1.3, 15.4).
- **Smoke:** `npm run validate` keeps the core boundary and determinism scans green for `src/core/visual/` (6.1, 12.1), the cursor scan green (15.4, 15.5), and the contrast check green for every Shipped_Generation (15.3); the kit gallery under Arcilla viva, Dusk and Library covers the visual rules and the no-branch-on-theme contract (14.8, 15.3).

### Why only three properties

Passing AA, never touching a locked gene, and restoring the exact CSS variables after Undo each hold over a large input space: every current genome, lock list and change set, and every pair of genomes with any interrupt point. Generated cases find the broken branch there that a hand-written example misses, and the three candidate paths collapse into one generator because they share `acceptVisual`. Everything else is endpoint logic of fixed shape (already proven in Specs 3 and 4 with the same helpers), a pure reducer move, detector thresholds with sharp boundaries, UI state, wiring or configuration, best pinned by a few examples with a `FakeAiProvider` and fixture caches. Adding properties there would repeat those examples without exploring a larger space, so none are added, as the requirements direct.

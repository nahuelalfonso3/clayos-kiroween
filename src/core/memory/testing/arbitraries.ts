import fc from "fast-check";
import arcillaVivaJson from "../../../../genomes/visual/arcilla-viva.json";
import duskJson from "../../../../genomes/visual/dusk.json";
import libraryJson from "../../../../genomes/visual/library.json";
import { createTranslator } from "../../../i18n/translate";
import en from "../../../i18n/en.json";
import type { AppGenome } from "../../genome/schema";
import { arbAppGenome } from "../../genome/testing/arbitraries";
import type { StoreRecord } from "../../store";
import { arbPassingPairColors, arbVisualGenomeWithPairs } from "../../visual/testing/arbitraries";
import { parseVisualGenome, type VisualGenome } from "../../visual/schema";
import type { MemoryOptions, ProfileRecords } from "../types";

/** Test support for the Memory module. Nothing outside `*.test.ts` files imports it. */

/** The instant the generated profiles are read at. */
export const MEMORY_NOW = new Date("2026-11-30T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function shipped(json: unknown): VisualGenome {
  const parsed = parseVisualGenome(json);
  if (!parsed.ok) throw new Error("A shipped visual genome in genomes/visual/ is invalid.");
  return parsed.value;
}

/** The three Shipped_Generations: Arcilla viva, Dusk and Library. */
export const SHIPPED_GENERATIONS: readonly VisualGenome[] = [
  shipped(arcillaVivaJson),
  shipped(duskJson),
  shipped(libraryJson),
];

/** A fixed `MemoryOptions`: a known `now`, the Shipped_Generations and the English translator. */
export const MEMORY_OPTIONS: MemoryOptions = {
  now: MEMORY_NOW,
  timeZone: "Europe/Madrid",
  shipped: SHIPPED_GENERATIONS,
  t: createTranslator(en as Record<string, string>),
};

const SPECIES_POOL = ["spending", "workout", "news", "study"] as const;
const ENVIRONMENTS = ["morning", "study", "night", "everyday"] as const;
const RULE_ENVIRONMENTS = ["morning", "study", "night", "none"] as const;

const arbSentence = fc.stringMatching(/^[A-Za-z][A-Za-z0-9 ]{0,30}[A-Za-z0-9]$/);
const arbInstantAgo = (maxDays: number): fc.Arbitrary<string> =>
  fc
    .integer({ min: 0, max: maxDays * 24 * 60 - 1 })
    .map((minutes) => new Date(MEMORY_NOW.getTime() - minutes * 60_000).toISOString());
const dayOf = (instant: string): string => instant.slice(0, 10);

/** A visual genome that passes AA, made into a device-born generation `id` descending from `parent`. */
const arbBornGenome = (id: string, parent: string, gen: number): fc.Arbitrary<VisualGenome> =>
  arbVisualGenomeWithPairs(arbPassingPairColors).map((g) => ({
    ...g,
    id,
    name: `Born ${id}`,
    gen,
    parents: [parent],
    locked: [],
  }));

const arbSummary = fc.record({
  taskCount: fc.integer({ min: 1, max: 20 }),
  medianSeconds: fc.integer({ min: 1, max: 60 }),
  medianSteps: fc.integer({ min: 0, max: 12 }),
  abandonRate: fc.constantFrom(0, 0.25, 0.5),
  undoRate: fc.constantFrom(0, 0.25),
  reopenRate: fc.constantFrom(0, 0.25),
  searchRate: fc.constantFrom(0, 0.25),
});

function appGenomeFor(base: AppGenome, species: string, version: number, request: string): AppGenome {
  return {
    ...base,
    id: `${species}-v${version}`,
    species,
    gen: version,
    parents: version === 1 ? [] : [`${species}-v${version - 1}`],
    request,
  };
}

const arbTaskDraft = fc.record({
  version: fc.integer({ min: 1, max: 3 }),
  ago: arbInstantAgo(20),
  durationMs: fc.integer({ min: 1000, max: 60_000 }),
  steps: fc.integer({ min: 0, max: 12 }),
  abandoned: fc.boolean(),
});

const arbSpeciesDraft = (species: string) =>
  fc.record({
    species: fc.constant(species),
    versions: fc.integer({ min: 1, max: 3 }),
    genomes: fc.array(arbAppGenome, { minLength: 3, maxLength: 3 }),
    hasSelection: fc.boolean(),
    lostFossil: fc.boolean(),
    hasTrial: fc.boolean(),
    tasks: fc.array(arbTaskDraft, { maxLength: 6 }),
    summaries: fc.tuple(arbSummary, arbSummary),
    selectionAt: arbInstantAgo(20),
    causeSentence: arbSentence,
    rule: fc.option(fc.record({ environment: fc.constantFrom(...RULE_ENVIRONMENTS), setAt: arbInstantAgo(20) }), {
      nil: null,
    }),
  });

type SpeciesDraft = ReturnType<typeof arbSpeciesDraft> extends fc.Arbitrary<infer T> ? T : never;

const arbUseDraft = fc.record({
  speciesIndex: fc.nat({ max: 3 }),
  environment: fc.constantFrom(...ENVIRONMENTS),
  at: arbInstantAgo(20),
  count: fc.integer({ min: 1, max: 4 }),
});

const arbSignalDraft = fc.record({
  at: arbInstantAgo(14),
  groundLuminanceDelta: fc.constantFrom(-0.3, -0.1, 0, 0.1, 0.3),
  scaleDelta: fc.constantFrom(-0.1, 0, 0.1, 0.2),
});

const arbChoiceDraft = fc.record({
  slot: fc.constantFrom("home", "study", "night"),
  pick: fc.nat({ max: 9 }),
  setAt: arbInstantAgo(20),
  by: fc.constantFrom("look-change" as const, "edit" as const),
});

const arbProposalDraft = fc.record({
  pattern: fc.constantFrom("night-dimming" as const, "text-enlarging" as const),
  at: arbInstantAgo(14),
  signalPick: fc.array(fc.nat({ max: 7 }), { maxLength: 4 }),
  generationPick: fc.nat({ max: 9 }),
  withGeneration: fc.boolean(),
});

/**
 * A Profile for the Memory module: 0 to 4 species with Specimens, Task_Records, decided
 * Selections and `lost` Fossils; Environment_Use over 20 days; App_Rules, Look_Habits and a
 * Home_Look; 0 to 8 Look_Signals; proposal records whose `signalIds` reference subsets of those
 * signals and whose `generationId` names a generation; and a chain of 0 to 4 device-born
 * generations descending from the Shipped_Generations. Pair it with {@link MEMORY_OPTIONS}.
 */
export const arbProfileRecords: fc.Arbitrary<ProfileRecords> = fc
  .tuple(
    fc.integer({ min: 0, max: 4 }).chain((count) =>
      fc.tuple(...SPECIES_POOL.slice(0, count).map((s) => arbSpeciesDraft(s))),
    ),
    fc.array(arbUseDraft, { maxLength: 30 }),
    fc.array(arbSignalDraft, { maxLength: 8 }),
    fc.array(arbChoiceDraft, { maxLength: 3 }),
    fc.array(arbProposalDraft, { maxLength: 3 }),
    fc.integer({ min: 0, max: 4 }).chain((count) =>
      fc.tuple(
        ...Array.from({ length: count }, (_, i) =>
          arbBornGenome(`visual-born-${i + 1}`, i === 0 ? "visual-arcilla-viva" : `visual-born-${i}`, i + 2),
        ),
      ),
    ),
  )
  .map(([drafts, useDrafts, signalDrafts, choiceDrafts, proposalDrafts, born]) => {
    const speciesDrafts = drafts as SpeciesDraft[];
    const born_ = born as VisualGenome[];

    // Generations a look can name.
    const generationIds = [...SHIPPED_GENERATIONS.map((g) => g.id), ...born_.map((g) => g.id)];

    // Environment state.
    const lookHabits: Record<string, unknown> = {};
    let homeLook: unknown = null;
    for (const c of choiceDrafts) {
      const choice = { generationId: generationIds[c.pick % generationIds.length]!, setAt: c.setAt, by: c.by };
      if (c.slot === "home") homeLook = choice;
      else lookHabits[c.slot] = choice;
    }
    const appRules: Record<string, unknown> = {};
    for (const d of speciesDrafts) if (d.rule !== null) appRules[d.species] = d.rule;
    const environment: StoreRecord[] = [
      {
        id: "environment-state",
        current: "everyday",
        since: new Date(MEMORY_NOW.getTime() - DAY_MS).toISOString(),
        pin: null,
        hold: null,
        homeLook,
        lookHabits,
        appRules,
      },
    ];

    // Environment_Use, merged per (environment, day, species).
    const useMap = new Map<string, StoreRecord>();
    if (speciesDrafts.length > 0) {
      for (const u of useDrafts) {
        const species = speciesDrafts[u.speciesIndex % speciesDrafts.length]!.species;
        const day = dayOf(u.at);
        const id = `use:${u.environment}:${day}:${species}`;
        const prior = useMap.get(id);
        if (prior === undefined) {
          useMap.set(id, { id, species, environment: u.environment, day, count: u.count, lastAt: u.at });
        } else {
          useMap.set(id, {
            ...prior,
            count: (prior["count"] as number) + u.count,
            lastAt: u.at > (prior["lastAt"] as string) ? u.at : (prior["lastAt"] as string),
          });
        }
      }
    }

    // Look signals.
    const signals: StoreRecord[] = signalDrafts.map((s, i) => ({
      id: `signal-${i + 1}`,
      at: s.at,
      groundLuminanceDelta: s.groundLuminanceDelta,
      scaleDelta: s.scaleDelta,
    }));

    // Device-born generations, a chain from the default. The last one is the current look.
    const visuals: StoreRecord[] = born_.map((g, i) => ({
      id: `gen:${g.id}`,
      kind: "born",
      genome: JSON.parse(JSON.stringify(g)) as unknown,
      origin: i % 2 === 0 ? "evolved" : "asked",
      status: i === born_.length - 1 ? "current" : "fossil",
      enteredAt: new Date(MEMORY_NOW.getTime() - (born_.length - i) * DAY_MS).toISOString(),
    }));

    // Proposals, unique per (pattern, at).
    const proposalIds = new Set<string>();
    for (const p of proposalDrafts) {
      const id = `proposal:${p.pattern}@${p.at}`;
      if (proposalIds.has(id)) continue;
      proposalIds.add(id);
      const record: StoreRecord = { id, kind: "proposal", pattern: p.pattern, at: p.at };
      if (signals.length > 0) {
        record["signalIds"] = [...new Set(p.signalPick.map((n) => signals[n % signals.length]!.id))];
      }
      if (p.withGeneration && born_.length > 0) {
        record["generationId"] = born_[p.generationPick % born_.length]!.id;
      }
      visuals.push(record);
    }

    // Evolution records.
    const specimens: StoreRecord[] = [];
    const tasks: StoreRecord[] = [];
    const selections: StoreRecord[] = [];
    for (const d of speciesDrafts) {
      for (let v = 1; v <= d.versions; v++) {
        const genome = appGenomeFor(d.genomes[v - 1]!, d.species, v, `Request ${d.species}`);
        const isLast = v === d.versions;
        const fossil = !isLast && d.lostFossil && v === d.versions - 1;
        const specimen: StoreRecord = {
          id: genome.id,
          kind: "specimen",
          species: d.species,
          genome: JSON.parse(JSON.stringify(genome)) as unknown,
          status: isLast ? "alive" : "fossil",
          number: v,
          version: v,
          nickname: `${d.species} ${v}`,
          enteredAt: new Date(MEMORY_NOW.getTime() - (20 - v) * DAY_MS).toISOString(),
          incumbentSince: null,
          askFrom: null,
          askAfter: 0,
        };
        if (isLast && d.hasTrial) {
          specimen["trial"] = {
            id: `trial:${d.species}`,
            mode: "pilot",
            incumbentId: genome.id,
            candidateId: `${d.species}-v${v + 1}`,
            startedAt: new Date(MEMORY_NOW.getTime() - 2 * DAY_MS).toISOString(),
            hypothesis: "Fewer steps",
          };
        }
        if (!isLast) {
          specimen["diedAt"] = new Date(MEMORY_NOW.getTime() - (10 - v) * DAY_MS).toISOString();
          specimen["cause"] = fossil
            ? { kind: "lost", sentence: d.causeSentence }
            : { kind: "stopped", sentence: d.causeSentence };
        }
        specimens.push(specimen);
      }
      d.tasks.forEach((t, i) => {
        const version = Math.min(t.version, d.versions);
        tasks.push({
          id: `task:${d.species}:${i + 1}`,
          genomeId: `${d.species}-v${version}`,
          species: d.species,
          startedAt: t.ago,
          durationMs: t.durationMs,
          steps: t.steps,
          outcome: t.abandoned ? "abandoned" : "finished",
          undos: 0,
          reopened: false,
          searched: false,
          trialId: d.hasTrial && i % 2 === 0 ? `trial:${d.species}` : null,
        });
      });
      if (d.hasSelection && d.versions >= 2) {
        const [incumbentSummary, candidateSummary] = d.summaries;
        selections.push({
          id: `selection:${d.species}:1`,
          species: d.species,
          mode: "real-use",
          at: d.selectionAt,
          incumbentId: `${d.species}-v1`,
          candidateId: `${d.species}-v2`,
          survivorId: `${d.species}-v2`,
          fossilId: `${d.species}-v1`,
          incumbentSummary: incumbentSummary,
          candidateSummary: candidateSummary,
          fitnessMode: "focused",
          reason: { metric: "steps", survivor: 2, other: 5 },
          sentence: d.causeSentence,
        });
      }
    }
    if (speciesDrafts.length > 0) {
      specimens.push({ id: "evolution-meta", kind: "meta", pilotMode: false, nextSpecimenNumber: 20 });
    }

    return {
      environment,
      "environment-use": [...useMap.values()],
      visuals,
      "look-signals": signals,
      specimens,
      tasks,
      selections,
    } satisfies ProfileRecords;
  });

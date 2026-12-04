import { FITNESS_CONFIG, type FitnessConfig } from "../../core/evolution/fitness-config";
import { summarize } from "../../core/evolution/fitness";
import { latinName } from "../../core/evolution/latin-name";
import { joinWords } from "../../core/evolution/hybrid-text";
import { lockablePaths } from "../../core/evolution/paths";
import { incumbentOf, runningTrial, trialTasks } from "../../core/evolution/trials";
import { isForgotten, type EvolutionState, type SelectionEntry, type Specimen, type Translate } from "../../core/evolution/types";
import { appTitle } from "../desktop/app-identity";
import { toRoman } from "./roman";

const DAY_MS = 86_400_000;

export interface LabNode {
  id: string;
  /** "v2 · Quick coffee" */
  title: string;
  /** "Gen 2 · Alive · day 3/7 · 4 steps" */
  line: string;
  status: Specimen["status"];
  column: number;
  row: number;
  parents: readonly string[];
  /** A parent of another species, drawn in column 0 and linked to its Hybrid child. */
  foreign?: { species: string; title: string };
}

export interface LabEdge {
  from: string;
  to: string;
}

export interface CardRow {
  label: string;
  value: string;
}

export interface CardChange {
  label: string;
  before: string;
  after: string;
}

export interface LabCard {
  specimenId: string;
  /** "SPECIMEN · v2" */
  heading: string;
  status: Specimen["status"];
  /** "ALIVE · DOMINANT" for an Incumbent, else the status word. */
  badge: string;
  /** "Spending v2" */
  title: string;
  latinName: string;
  rows: CardRow[];
  /** The "Why it survived" block, present when the specimen survived a Selection. */
  survived: { label: string; sentence: string; fitness: string; changes: CardChange[] } | null;
  /** Fossils only. */
  cause: CardRow | null;
  genomeLabel: string;
  /** The "one of its pieces was written by the model" line; present when the genome has a `custom` block. */
  pieceWritten?: string;
  /** Indented JSON, shown as plain text. */
  genomeJson: string;
  isIncumbent: boolean;
  lockablePaths: string[];
  /** Incumbent whose parent is a Fossil: the parent to revert to. */
  revertTo: { version: number } | null;
  canRevive: boolean;
  /** "Parents: Spending v2 and Dev News v1"; Specimens with two parents only. */
  parents: string | null;
  /** "Why this hybrid: …", rendered from the `hybrids` record; Hybrids only. */
  hybridReason: string | null;
}

/** The fields of a `hybrids` record the lab reads. */
export interface HybridRecordLike {
  genomeId: string;
  reasonValues: { a?: unknown; b?: unknown; aTypes?: unknown; bTypes?: unknown };
}

export interface LabDividing {
  incumbentId: string;
  candidateId: string;
  /** "NOW DIVIDING" */
  label: string;
  /** "TRIAL DAY 3 OF 7" or "2 of 3 tasks" */
  progress: string;
  /** "v1 is dividing into v2" */
  title: string;
  hypothesis: string;
}

export interface LabFossil {
  id: string;
  title: string;
  appTitle: string;
  cause: string;
  /** ISO instant of death; the component formats it with `Intl`. */
  diedAt: string;
  diedAtLabel: string;
}

export interface LabFamily {
  species: string;
  title: string;
}

export interface LabModel {
  species: string;
  /** "PLATE IV · THE SPENDING FAMILY" */
  plate: string;
  counts: string;
  tree: { nodes: LabNode[]; edges: LabEdge[]; columns: number; rows: number };
  /** The selected version's hypothesis, shown under "I think"; null when it has none. */
  hypothesis: string | null;
  card: LabCard | null;
  dividing: LabDividing | null;
  fossils: LabFossil[];
  families: LabFamily[];
}

export interface LabModelOptions {
  species: string;
  /** Installed_Apps species, in dock order; gives the plate its Roman numeral. */
  installedOrder: readonly string[];
  t: Translate;
  /** BCP 47 locale for dates and numbers; English when absent. */
  locale?: string;
  now: Date;
  /** The node shown in the card; defaults to the Incumbent, then the newest specimen. */
  selectedId?: string;
  /** Records in the `unborn` collection, for the counts line. */
  unbornCount?: number;
  config?: FitnessConfig;
  /** Records in the `hybrids` collection, for the Hybrid_Reason line. */
  hybrids?: readonly HybridRecordLike[];
}

function statusWord(status: Specimen["status"], t: Translate): string {
  if (status === "alive") return t("lab.legend.alive");
  if (status === "on trial") return t("lab.legend.dividing");
  return t("lab.legend.fossil");
}

function nodeTitle(s: Specimen, t: Translate): string {
  return t("lab.node.title", { n: s.version, nickname: s.nickname });
}

function versionTitle(s: Specimen): string {
  return `${appTitle(s.species)} v${s.version}`;
}

function hybridReasonLine(record: HybridRecordLike | undefined, t: Translate): string | null {
  if (!record) return null;
  const v = record.reasonValues;
  const words = (types: unknown): string =>
    Array.isArray(types)
      ? joinWords(types.map((type) => t(`hybrid.type.${String(type)}`)), t)
      : String(types ?? "");
  const reason = t("hybrid.reason", {
    a: String(v.a ?? ""),
    b: String(v.b ?? ""),
    aTypes: words(v.aTypes),
    bTypes: words(v.bTypes),
  });
  return t("lab.card.hybrid-reason", { reason });
}

function formatInstant(iso: string, locale = "en"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

/** Day D of T for a day-limited Trial (more than one day), else null. */
function trialDay(s: Specimen, now: Date, config: FitnessConfig): { d: number; total: number } | null {
  if (!s.trial) return null;
  const window = config.trialWindow[s.trial.mode];
  const total = "maxDays" in window ? window.maxDays : undefined;
  if (total === undefined || total <= 1) return null;
  const elapsed = Math.max(0, now.getTime() - Date.parse(s.trial.startedAt));
  return { d: Math.min(total, Math.floor(elapsed / DAY_MS) + 1), total };
}

function latestSurvival(state: EvolutionState, id: string): SelectionEntry | undefined {
  let found: SelectionEntry | undefined;
  for (const sel of state.selections) {
    if (sel.survivorId === id && (!found || sel.at >= found.at)) found = sel;
  }
  return found;
}

function buildCard(
  state: EvolutionState,
  s: Specimen,
  family: readonly Specimen[],
  options: LabModelOptions,
): LabCard {
  const { t } = options;
  const isIncumbent = s.status === "alive";
  const isFossil = s.status === "fossil" || s.status === "extinct";
  const byId = new Map(family.map((x) => [x.id, x]));
  const rows: CardRow[] = [{ label: t("lab.card.born"), value: formatInstant(s.genome.born, options.locale) }];
  const parents = s.genome.parents.map((id) => byId.get(id)).filter((x): x is Specimen => x !== undefined);
  rows.push({
    label: t("lab.card.parent"),
    value: parents.length === 0 ? t("lab.card.first") : parents.map((p) => nodeTitle(p, t)).join(", "),
  });
  rows.push({
    label: t("lab.card.habitat"),
    value: s.genome.environments.map((e) => (e === "any" ? t("lab.card.every-environment") : e)).join(", "),
  });
  rows.push({ label: t("lab.card.you-asked"), value: `“${s.genome.request}”` });

  let survived: LabCard["survived"] = null;
  const sel = latestSurvival(state, s.id);
  if (sel && (isForgotten(sel) || sel.incumbentSummary.taskCount === 0 || sel.candidateSummary.taskCount === 0)) {
    // Forgotten, or a side with no tasks: the stored sentence only, no numbers.
    survived = { label: t("lab.card.why-survived"), sentence: sel.sentence, fitness: "", changes: [] };
  } else if (sel) {
    const mine = sel.incumbentId === s.id ? sel.incumbentSummary : sel.candidateSummary;
    const theirs = sel.incumbentId === s.id ? sel.candidateSummary : sel.incumbentSummary;
    // before = the version it replaced (or beat), after = the survivor.
    const num = new Intl.NumberFormat(options.locale ?? "en", { maximumFractionDigits: 1 });
    const secs = new Intl.NumberFormat(options.locale ?? "en", { style: "unit", unit: "second", maximumFractionDigits: 1 });
    const pct = new Intl.NumberFormat(options.locale ?? "en", { style: "percent", maximumFractionDigits: 0 });
    survived = {
      label: t("lab.card.why-survived"),
      sentence: sel.sentence,
      fitness: t("lab.card.fitness", { n: mine.taskCount }),
      changes: [
        { label: t("lab.card.steps"), before: num.format(theirs.medianSteps), after: num.format(mine.medianSteps) },
        { label: t("lab.card.time"), before: secs.format(theirs.medianSeconds), after: secs.format(mine.medianSeconds) },
        { label: t("lab.card.left-halfway"), before: pct.format(theirs.abandonRate), after: pct.format(mine.abandonRate) },
      ],
    };
  }

  const parentSpecimen = parents[0];
  const revertTo =
    isIncumbent && parentSpecimen && (parentSpecimen.status === "fossil" || parentSpecimen.status === "extinct")
      ? { version: parentSpecimen.version }
      : null;

  const found = s.genome.parents.map((id) => state.specimens.find((x) => x.id === id));
  const twoParents =
    found.length === 2 && found[0] && found[1] ? ([found[0], found[1]] as [Specimen, Specimen]) : null;

  const title = appTitle(s.species);
  return {
    specimenId: s.id,
    heading: t("lab.card.specimen", { n: s.version }),
    status: s.status,
    badge: isIncumbent ? t("lab.card.alive") : statusWord(s.status, t),
    title: `${title} v${s.version}`,
    latinName: latinName(s.species, s.version),
    rows,
    survived,
    cause: isFossil && s.cause ? { label: t("lab.card.cause"), value: s.cause.sentence } : null,
    genomeLabel: t("lab.card.genome"),
    ...(s.genome.blocks.some((b) => b.type === "custom") ? { pieceWritten: t("lab.card.piece-written") } : {}),
    genomeJson: JSON.stringify(s.genome, null, 2),
    isIncumbent,
    lockablePaths: isIncumbent ? lockablePaths(s.genome) : [],
    revertTo,
    canRevive: isFossil,
    parents: twoParents
      ? t("lab.card.parents", { a: versionTitle(twoParents[0]), b: versionTitle(twoParents[1]) })
      : null,
    hybridReason: twoParents ? hybridReasonLine(options.hybrids?.find((h) => h.genomeId === s.id), t) : null,
  };
}

/**
 * Everything the Evolution_Lab draws for one Family, as plain data: the plate
 * label, the counts line, the tree layout, the card rows, the Dividing_Panel,
 * the Fossil_Record and the family picker. Pure; `now` is injected.
 */
export function buildLabModel(state: EvolutionState, options: LabModelOptions): LabModel {
  const { species, installedOrder, t, now } = options;
  const config = options.config ?? FITNESS_CONFIG;

  const speciesWithSpecimens: string[] = [];
  for (const s of state.specimens) if (!speciesWithSpecimens.includes(s.species)) speciesWithSpecimens.push(s.species);
  const ordered = [
    ...installedOrder.filter((sp) => speciesWithSpecimens.includes(sp)),
    ...speciesWithSpecimens.filter((sp) => !installedOrder.includes(sp)),
  ];
  const families = ordered.map((sp) => ({ species: sp, title: appTitle(sp) }));

  const place = installedOrder.indexOf(species);
  const index = place >= 0 ? place : Math.max(0, ordered.indexOf(species));
  const plate = t("lab.plate", { n: toRoman(index + 1), family: appTitle(species).toUpperCase() });

  const family = state.specimens.filter((s) => s.species === species);
  const alive = family.filter((s) => s.status === "alive" || s.status === "on trial").length;
  const deadCount = family.filter((s) => s.status === "fossil" || s.status === "extinct").length;
  const counts = t("lab.counts", { alive, fossils: deadCount, unborn: options.unbornCount ?? 0 });

  // Tree: column by gen − min gen, row by Specimen_Number within the column.
  const minGen = family.reduce((m, s) => Math.min(m, s.genome.gen), Number.POSITIVE_INFINITY);
  const byNumber = [...family].sort((a, b) => a.number - b.number);
  const rowInColumn = new Map<number, number>();
  // Parents of another species (Hybrids): one node each, in column 0; the Family shifts right.
  const familyIds = new Set(family.map((s) => s.id));
  const foreignSpecimens: Specimen[] = [];
  for (const s of byNumber) {
    for (const id of s.genome.parents) {
      const other = state.specimens.find((x) => x.id === id);
      if (other && other.species !== species && !familyIds.has(id) && !foreignSpecimens.includes(other)) {
        foreignSpecimens.push(other);
      }
    }
  }
  const shift = foreignSpecimens.length > 0 ? 1 : 0;
  const nodes: LabNode[] = byNumber.map((s) => {
    const column = s.genome.gen - minGen + shift;
    const row = rowInColumn.get(column) ?? 0;
    rowInColumn.set(column, row + 1);
    const steps = summarize(state.tasks.filter((task) => task.genomeId === s.id)).medianSteps;
    const day = s.status === "on trial" ? trialDay(s, now, config) : null;
    const values = { gen: s.genome.gen, status: statusWord(s.status, t), steps, ...(day ?? {}) };
    return {
      id: s.id,
      title: nodeTitle(s, t),
      line: t(day ? "lab.node.line-day" : "lab.node.line", values),
      status: s.status,
      column,
      row,
      parents: [...new Set(s.genome.parents)],
    };
  });
  foreignSpecimens.forEach((o, row) => {
    nodes.push({
      id: o.id,
      title: versionTitle(o),
      line: t("lab.node.line", {
        gen: o.genome.gen,
        status: statusWord(o.status, t),
        steps: summarize(state.tasks.filter((task) => task.genomeId === o.id)).medianSteps,
      }),
      status: o.status,
      column: 0,
      row,
      parents: [],
      foreign: { species: o.species, title: appTitle(o.species) },
    });
  });
  const ids = new Set(nodes.map((n) => n.id));
  const edges: LabEdge[] = nodes.flatMap((n) => n.parents.filter((p) => ids.has(p)).map((p) => ({ from: p, to: n.id })));
  const columns = nodes.reduce((m, n) => Math.max(m, n.column + 1), 0);
  const rowsCount = nodes.reduce((m, n) => Math.max(m, n.row + 1), 0);

  const selected =
    family.find((s) => s.id === options.selectedId) ??
    incumbentOf(state, species) ??
    byNumber[byNumber.length - 1];
  const card = selected ? buildCard(state, selected, family, options) : null;

  let dividing: LabDividing | null = null;
  const trial = runningTrial(state, species);
  if (trial) {
    const incumbent = state.specimens.find((s) => s.id === trial.incumbentId);
    const candidate = state.specimens.find((s) => s.id === trial.candidateId);
    if (incumbent && candidate) {
      const day = trialDay(candidate, now, config);
      const each = config.trialWindow[trial.mode].tasksEach;
      const done = Math.min(
        trialTasks(state, trial, trial.incumbentId).length,
        trialTasks(state, trial, trial.candidateId).length,
      );
      dividing = {
        incumbentId: incumbent.id,
        candidateId: candidate.id,
        label: t("lab.dividing.now"),
        progress: day
          ? t("lab.dividing.day", { d: day.d, total: day.total })
          : t("lab.dividing.tasks", { a: done, b: each }),
        title: t("evolution.dividing.title", { from: incumbent.version, to: candidate.version }),
        hypothesis: trial.hypothesis,
      };
    }
  }

  // Fossil_Record: every Fossil of the profile, newest death first.
  const deathOf = (s: Specimen): string => s.diedAt ?? s.enteredAt;
  const fossils: LabFossil[] = state.specimens
    .filter((s) => s.status === "fossil" || s.status === "extinct")
    .sort((a, b) => Date.parse(deathOf(b)) - Date.parse(deathOf(a)) || b.number - a.number)
    .map((s) => ({
      id: s.id,
      title: nodeTitle(s, t),
      appTitle: appTitle(s.species),
      cause: s.cause?.sentence ?? "",
      diedAt: deathOf(s),
      diedAtLabel: formatInstant(deathOf(s), options.locale),
    }));

  return {
    species,
    plate,
    counts,
    tree: { nodes, edges, columns, rows: rowsCount },
    hypothesis: selected?.genome.hypothesis?.trim() || null,
    card,
    dividing,
    fossils,
    families,
  };
}

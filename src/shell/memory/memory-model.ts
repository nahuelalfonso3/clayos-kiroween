import type { FactKind, FactSource, LearnedFact } from "../../core/memory";
import type { Translator } from "../../i18n/translate";

/** The groups of the Memory_Window, in the order they are shown (Requirement 8.2). */
export const FACT_KIND_ORDER: readonly FactKind[] = [
  "app-habit",
  "look-habit",
  "look-signal",
  "look-proposal",
  "fitness-pattern",
];

const DEFAULT_LOOK_ID = "visual-arcilla-viva";

export interface MemoryModelContext {
  t: Translator;
  locale: string;
  /** The App_Title of a species. */
  appTitle: (species: string) => string;
  /** The name of a generation by id, or null when it is not in the lineage. */
  generationName: (id: string) => string | null;
  /** The IANA zone used to print dates and times. The device zone when omitted. */
  timeZone?: string;
}

export interface MemoryFactView {
  id: string;
  kind: FactKind;
  source: FactSource;
  sentence: string;
  sourceLabel: string;
  /** The date as text, through `Intl.DateTimeFormat`. */
  date: string;
  /** Only `app-habit` and `look-habit` facts can be edited (Requirement 9.1). */
  editable: boolean;
  /** The inline confirmation shown before a deletion (Requirement 10.2). */
  confirm: string;
  fact: LearnedFact;
}

export interface MemoryGroupView {
  kind: FactKind;
  title: string;
  facts: MemoryFactView[];
}

export interface MemoryModel {
  groups: MemoryGroupView[];
  empty: boolean;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const envName = (t: Translator, environment: string): string => t(`environment.name.${environment}`);

function lookName(fact: LearnedFact, ctx: MemoryModelContext): string {
  const s = fact.subject;
  if (s.kind === "look-habit") {
    return ctx.generationName(s.generationId) ?? s.generationName ?? ctx.t("memory.fact.look-gone");
  }
  return ctx.t("memory.fact.look-gone");
}

/** Formats with `Intl`, then drops the leading zero some locales put on the 24-hour hour ("07:05" becomes "7:05"). */
function formatNoLeadingZero(format: Intl.DateTimeFormat, date: Date): string {
  return format
    .formatToParts(date)
    .map((part) => (part.type === "hour" ? String(Number(part.value)) : part.value))
    .join("");
}
function timeText(at: string, ctx: MemoryModelContext): string {
  return formatNoLeadingZero(
    new Intl.DateTimeFormat(ctx.locale, {
      hour: "numeric",
      minute: "2-digit",
      hourCycle: "h23",
      ...(ctx.timeZone === undefined ? {} : { timeZone: ctx.timeZone }),
    }),
    new Date(at),
  );
}

/** One sentence per fact, from the catalog (Requirement 8.2). */
export function factSentence(fact: LearnedFact, ctx: MemoryModelContext): string {
  const { t } = ctx;
  const s = fact.subject;
  switch (s.kind) {
    case "app-habit": {
      const app = ctx.appTitle(s.species);
      if (!s.rule) return t("memory.fact.app-habit", { app, env: envName(t, s.environment) });
      if (s.environment === "none") return t("memory.fact.app-rule.none", { app });
      return t("memory.fact.app-rule", { app, env: envName(t, s.environment) });
    }
    case "look-habit":
      return s.slot === "home"
        ? t("memory.fact.home-look", { look: lookName(fact, ctx) })
        : t("memory.fact.look-habit", { env: envName(t, s.slot), look: lookName(fact, ctx) });
    case "look-signal":
      if (s.dimmed) return t("memory.fact.look-signal.dimmed", { time: timeText(s.at, ctx) });
      if (s.enlarged) return t("memory.fact.look-signal.enlarged");
      return t("memory.fact.look-signal.changed");
    case "look-proposal":
      return t(
        s.pattern === "night-dimming" ? "memory.fact.look-proposal.night" : "memory.fact.look-proposal.text",
        { count: s.signals },
      );
    case "fitness-pattern":
      return t("memory.fact.fitness-pattern", {
        app: ctx.appTitle(s.species),
        count: s.summary.taskCount,
        seconds: Math.round(s.summary.medianSeconds),
      });
  }
}

/** The Fact_Source label (Requirement 8.2). */
export function sourceLabel(fact: LearnedFact, ctx: MemoryModelContext): string {
  if (fact.source === "from-use-of-app") {
    const app = fact.subject.kind === "fitness-pattern" ? ctx.appTitle(fact.subject.species) : "";
    return ctx.t("memory.source.from-use-of-app", { app });
  }
  return ctx.t(`memory.source.${fact.source}`);
}

/** The names of the stored looks a deletion would take with it. */
function derivedLooks(fact: LearnedFact, ctx: MemoryModelContext): string {
  const names = fact.derived.flatMap((d) => (d.kind === "generation" ? [d.name] : []));
  return names.length === 0 ? ctx.t("memory.edit.none") : names.join(", ");
}

/**
 * The confirmation sentence of a deletion, naming each stored Derived_Item
 * (look names, the numbers of Selections) (Requirement 10.2).
 */
export function confirmSentence(fact: LearnedFact, ctx: MemoryModelContext): string {
  const { t } = ctx;
  const s = fact.subject;
  switch (s.kind) {
    case "app-habit":
      return t("memory.confirm.app-habit", { app: ctx.appTitle(s.species), env: envName(t, s.environment) });
    case "look-habit":
      return t("memory.confirm.look-habit", {
        env: s.slot === "home" ? `${envName(t, "everyday")}, ${envName(t, "morning")}` : envName(t, s.slot),
        look: ctx.generationName(DEFAULT_LOOK_ID) ?? t("memory.fact.look-gone"),
      });
    case "look-signal":
      return t("memory.confirm.look-signal", { looks: derivedLooks(fact, ctx) });
    case "look-proposal":
      return t("memory.confirm.look-proposal", { looks: derivedLooks(fact, ctx) });
    case "fitness-pattern":
      return t("memory.confirm.fitness-pattern", { app: ctx.appTitle(s.species) });
  }
}

/** The view model of the Memory_Window: groups in Fact_Kind order, facts newest first. */
export function buildMemoryModel(facts: readonly LearnedFact[], ctx: MemoryModelContext): MemoryModel {
  const format = new Intl.DateTimeFormat(ctx.locale, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
    ...(ctx.timeZone === undefined ? {} : { timeZone: ctx.timeZone }),
  });
  const groups: MemoryGroupView[] = [];
  for (const kind of FACT_KIND_ORDER) {
    const own = facts
      .filter((fact) => fact.kind === kind)
      .sort((a, b) => cmp(b.date, a.date) || cmp(a.id, b.id));
    if (own.length === 0) continue;
    groups.push({
      kind,
      title: ctx.t(`memory.group.${kind}`),
      facts: own.map((fact) => ({
        id: fact.id,
        kind: fact.kind,
        source: fact.source,
        sentence: factSentence(fact, ctx),
        sourceLabel: sourceLabel(fact, ctx),
        date: formatNoLeadingZero(format, new Date(fact.date)),
        editable: fact.kind === "app-habit" || fact.kind === "look-habit",
        confirm: confirmSentence(fact, ctx),
        fact,
      })),
    });
  }
  return { groups, empty: groups.length === 0 };
}

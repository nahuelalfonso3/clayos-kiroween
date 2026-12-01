import { z } from "zod";
import type { StoreRecord } from "../store";
import type { EnvironmentUse } from "./featured";
import { ENVIRONMENT_IDS, type EnvironmentState, type StudyBlock } from "./types";

const EnvironmentIdSchema = z.enum(ENVIRONMENT_IDS);
const Instant = z.string().min(1);

const LookChoiceSchema = z.strictObject({
  generationId: z.string().min(1),
  setAt: Instant,
  by: z.enum(["look-change", "edit"]),
});

const AppRuleSchema = z.strictObject({
  environment: z.enum(["morning", "study", "night", "none"]),
  setAt: Instant,
});

/** `environment` / `environment-state`. */
export const EnvironmentRecordSchema = z.strictObject({
  id: z.literal("environment-state"),
  current: EnvironmentIdSchema,
  since: Instant,
  pin: EnvironmentIdSchema.nullable(),
  hold: z.strictObject({ kept: EnvironmentIdSchema, undone: EnvironmentIdSchema }).nullable(),
  homeLook: LookChoiceSchema.nullable(),
  lookHabits: z.strictObject({ study: LookChoiceSchema.optional(), night: LookChoiceSchema.optional() }),
  appRules: z.record(z.string().min(1), AppRuleSchema),
});

/** `environment-use` / `use:<env>:<YYYY-MM-DD>:<species>`. */
export const EnvironmentUseRecordSchema = z.strictObject({
  id: z.string().regex(/^use:/),
  species: z.string().min(1),
  environment: EnvironmentIdSchema,
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  count: z.number().int().min(1),
  lastAt: Instant,
});

/** `study-blocks` / `block-0001` to `block-2000`. Holds no text from the calendar. */
export const StudyBlockRecordSchema = z.strictObject({
  id: z.string().regex(/^block-(?!0000$)(?:[01]\d{3}|2000)$/),
  kind: z.literal("block"),
  start: Instant,
  end: Instant,
});

/** `study-blocks` / `calendar-import`. Counts only. */
export const CalendarImportRecordSchema = z.strictObject({
  id: z.literal("calendar-import"),
  kind: z.literal("import"),
  at: Instant,
  found: z.number().int().min(0),
  skipped: z.number().int().min(0),
});

export type CalendarImport = Omit<z.infer<typeof CalendarImportRecordSchema>, "id" | "kind">;

export function loadEnvironmentState(records: readonly unknown[], now: Date): EnvironmentState {
  for (const raw of records) {
    const parsed = EnvironmentRecordSchema.safeParse(raw);
    if (!parsed.success) continue;
    const { id: _id, ...state } = parsed.data;
    return state;
  }
  return {
    current: "everyday",
    since: now.toISOString(),
    pin: null,
    hold: null,
    homeLook: null,
    lookHabits: {},
    appRules: {},
  };
}

export function toEnvironmentRecord(state: EnvironmentState): StoreRecord {
  return JSON.parse(JSON.stringify({ id: "environment-state", ...state })) as StoreRecord;
}

export function loadUses(records: readonly unknown[]): EnvironmentUse[] {
  const uses: EnvironmentUse[] = [];
  for (const raw of records) {
    const parsed = EnvironmentUseRecordSchema.safeParse(raw);
    if (!parsed.success) continue;
    const { species, environment, day, count, lastAt } = parsed.data;
    uses.push({ species, environment, day, count, lastAt });
  }
  return uses;
}

export function loadStudyBlocks(records: readonly unknown[]): {
  blocks: StudyBlock[];
  lastImport: CalendarImport | null;
} {
  const blocks: StudyBlock[] = [];
  let lastImport: CalendarImport | null = null;
  for (const raw of records) {
    const block = StudyBlockRecordSchema.safeParse(raw);
    if (block.success) {
      blocks.push({ start: block.data.start, end: block.data.end });
      continue;
    }
    const imp = CalendarImportRecordSchema.safeParse(raw);
    if (imp.success) lastImport = { at: imp.data.at, found: imp.data.found, skipped: imp.data.skipped };
  }
  blocks.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.end < b.end ? -1 : a.end > b.end ? 1 : 0));
  return { blocks, lastImport };
}

export function studyBlockRecords(
  blocks: readonly StudyBlock[],
  importedAt: string,
  report: { studyBlocks: number; skipped: number },
): StoreRecord[] {
  const sorted = [...blocks].sort((a, b) =>
    a.start < b.start ? -1 : a.start > b.start ? 1 : a.end < b.end ? -1 : a.end > b.end ? 1 : 0,
  );
  const out: StoreRecord[] = sorted.slice(0, 2000).map((b, i) => ({
    id: `block-${String(i + 1).padStart(4, "0")}`,
    kind: "block",
    start: b.start,
    end: b.end,
  }));
  out.push({
    id: "calendar-import",
    kind: "import",
    at: importedAt,
    found: report.studyBlocks,
    skipped: report.skipped,
  });
  return out;
}

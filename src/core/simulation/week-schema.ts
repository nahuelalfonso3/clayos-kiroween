import { z } from "zod";
import { EnvironmentRecordSchema, EnvironmentUseRecordSchema } from "../environments/records";
import { SelectionRecordSchema, SpecimensRecordSchema, TaskRecordSchema } from "../evolution/records";
import { LookSignalSchema } from "../visual/look-signal";
import { VisualRecordSchema } from "../visual/visual-records";

/**
 * The Simulated_Week file (Requirements 9.1, 9.5, 11.1). Every record goes through the strict
 * schema of the Spec that owns it, so every app genome (inside Specimens) passes AppGenomeSchema
 * and every Visual_Genome (inside visual records) passes VisualGenomeSchema.
 */

export const WeekEventSchema = z.strictObject({
  at: z.iso.datetime(),
  kind: z.enum(["mutation", "selection", "extinction", "visual", "environment"]),
  ids: z.array(z.string()),
  key: z.string().min(1),
  values: z.record(z.string(), z.union([z.string(), z.number()])),
});

const Instant = z.iso.datetime();

const BaseWeekSchema = z.strictObject({
  id: z.string().min(1),
  seed: z.int().min(0),
  timeZone: z.string().min(1),
  start: Instant,
  end: Instant,
  records: z.strictObject({
    specimens: z.array(SpecimensRecordSchema),
    tasks: z.array(TaskRecordSchema),
    selections: z.array(SelectionRecordSchema),
    visuals: z.array(VisualRecordSchema),
    lookSignals: z.array(LookSignalSchema),
    environment: EnvironmentRecordSchema,
    environmentUse: z.array(EnvironmentUseRecordSchema),
  }),
  events: z.array(WeekEventSchema),
});

function eventsInOrder(events: readonly { at: string }[]): boolean {
  return events.every((e, i) => i === 0 || (events[i - 1] as { at: string }).at <= e.at);
}

/** Strict schema; events must be in time order. */
export const SimulatedWeekSchema = BaseWeekSchema.refine((w) => eventsInOrder(w.events), {
  message: "events must be in time order",
  path: ["events"],
});

export type ParsedSimulatedWeek = z.infer<typeof SimulatedWeekSchema>;

/** The same schema that also requires every Week_Event `key` to be in `keys` (the keys of en.json). */
export function simulatedWeekSchemaWithKeys(keys: ReadonlySet<string>) {
  return SimulatedWeekSchema.superRefine((week, ctx) => {
    week.events.forEach((event, index) => {
      if (!keys.has(event.key)) {
        ctx.addIssue({ code: "custom", path: ["events", index, "key"], message: `unknown catalog key ${event.key}` });
      }
    });
  });
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** The Simulated_Week_Id: FNV-1a (32 bit) over the canonical JSON of everything but the id. */
export function simulatedWeekId(weekWithoutId: object): string {
  const text = canonical(weekWithoutId);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `week-${hash.toString(16).padStart(8, "0")}`;
}

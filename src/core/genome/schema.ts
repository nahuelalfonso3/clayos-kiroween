import { z } from "zod";
import { KIT_TYPES, type KitType } from "./kit-types";
import { isTimeZoneName } from "./time-zones";

/**
 * Zod schema for the app genome, format 1. The authoritative description of the
 * format is `.kiro/steering/genome-format.md`.
 *
 * Every object is strict: a key outside the format is rejected, never ignored
 * (Requirement 3.5). Every field is JSON-representable and optional keys use
 * `exactOptional()`, so an explicit `undefined` (which JSON would silently drop)
 * is rejected and a parsed genome survives `JSON.stringify` / `JSON.parse`
 * unchanged (Requirement 4.1).
 */

/** The name of a collection in the shared store (Requirement 3.8). */
const CollectionName = z.string().min(1);

/**
 * A block's props. Free-form for now: the per-piece props schemas arrive with
 * the kit. Values are restricted to JSON so the genome can be stored and sent.
 */
const Props = z.record(z.string(), z.json());

/** A short label, in the person's own words. */
const Label = z.string().trim().min(1).max(80);
/**
 * The optional look props (task 22.1), per kit piece. Only these keys are
 * checked; every other prop stays free-form, so existing genomes stay valid.
 */
const LOOK_PROPS: Partial<Record<KitType, Record<string, z.ZodType>>> = {
  list: { title: Label, style: z.enum(["checklist", "compact", "timeline"]) },
  cards: { title: Label, layout: z.enum(["grid", "stack"]), accentField: z.string().min(1).max(60) },
  table: { title: Label },
  chart: {
    title: Label,
    kind: z.enum(["bars", "line", "progress"]),
    goal: z.number().finite().positive(),
  },
  calendar: { title: Label },
  timer: { title: Label },
  form: { title: Label, submitLabel: Label },
  text: { title: Label, style: z.enum(["plain", "stat"]) },
  clock: {
    title: Label,
    zones: z.array(z.string().refine(isTimeZoneName, "Not an IANA time zone")).min(1).max(4),
    labels: z.array(z.string().trim().min(1).max(40)).min(1).max(4),
    hour12: z.boolean(),
    showSeconds: z.boolean(),
  },
};
/** Adds an issue at `props.<key>` for each look prop that has the wrong value. */
function checkLookProps(type: KitType, props: Record<string, unknown>, ctx: z.RefinementCtx): void {
  const shapes = LOOK_PROPS[type] ?? {};
  for (const [key, shape] of Object.entries(shapes)) {
    if (!(key in props)) continue;
    const result = shape.safeParse(props[key]);
    if (!result.success) {
      ctx.addIssue({ code: "custom", path: ["props", key], message: `Invalid value for ${type} prop "${key}"` });
    }
  }
  const { zones, labels } = props;
  if (type === "clock" && Array.isArray(zones) && Array.isArray(labels) && zones.length !== labels.length) {
    ctx.addIssue({ code: "custom", path: ["props", "labels"], message: "clock labels must match zones one to one" });
  }
}
/** One option of the block union for a single kit piece. It has no `piece` key (Requirement 3.11). */
function kitBlock<T extends KitType>(type: T) {
  return z
    .strictObject({
      id: z.string(),
      type: z.literal(type),
      props: Props,
      reads: CollectionName.exactOptional(),
      writes: CollectionName.exactOptional(),
    })
    .superRefine((block, ctx) => checkLookProps(type, block.props, ctx));
}
/** The app accent: a Visual DNA palette token, never a raw color. */
export const ACCENT_TOKENS = ["accent", "life", "muted"] as const;
export type AccentToken = (typeof ACCENT_TOKENS)[number];

/** An AI-written piece. It must name the generated piece it renders (Requirement 3.10). */
const CustomBlock = z.strictObject({
  id: z.string(),
  type: z.literal("custom"),
  piece: z.string(),
  props: Props,
  reads: CollectionName.exactOptional(),
  writes: CollectionName.exactOptional(),
});

/**
 * A block: one strict option per kit type plus `custom`, discriminated on `type`.
 * A `type` outside the ten allowed values fails the discriminator
 * (Requirements 3.2, 3.3). `CustomBlock` comes first only so the options form a
 * non-empty tuple for the type checker; the order does not matter at runtime.
 */
export const BlockSchema = z.discriminatedUnion("type", [
  CustomBlock,
  ...KIT_TYPES.map((type) => kitBlock(type)),
]);

/** When an app has reached its end and what it says (Requirement 3.6). */
const EndCondition = z.strictObject({
  when: z.string(),
  message: z.string(),
});

export const AppGenomeSchema = z.strictObject({
  format: z.literal(1),
  /** `<species>-v<n>`, where `n` is the Version_Number (not `gen`), for example `spending-v2`. */
  id: z.string(),
  species: z.string(),
  gen: z.int().min(1),
  /** Zero ids for a first generation, one for a mutation, two for a hybrid (Requirement 3.7). */
  parents: z.array(z.string()).max(2),
  /** ISO 8601 instant. */
  born: z.iso.datetime(),
  request: z.string(),
  purpose: z.string(),
  environments: z.array(z.string()),
  /** 1 to 12 blocks (Requirement 3.4). */
  blocks: z.array(BlockSchema).min(1).max(12),
  end: EndCondition.exactOptional(),
  /** Palette token for the window header strip and the dock tile (task 22.1). */
  accent: z.enum(ACCENT_TOKENS).exactOptional(),
  /** Locked gene paths, for example `blocks.log.props.fields`. */
  locked: z.array(z.string()),
  /** One sentence on why this version was proposed, or `null` (Requirement 3.12). */
  hypothesis: z.string().nullable(),
});

export type Block = z.infer<typeof BlockSchema>;
export type AppGenome = z.infer<typeof AppGenomeSchema>;

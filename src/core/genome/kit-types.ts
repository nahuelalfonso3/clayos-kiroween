/**
 * The block types an app genome may use. Single source of truth: the schema, the
 * fallback templates and the tests all derive from these lists.
 *
 * `KIT_TYPES` are the nine pieces of the kit. `custom` is the tenth block type:
 * an AI-written piece that runs sandboxed and is referenced by `piece`.
 */
export const KIT_TYPES = [
  "list",
  "cards",
  "table",
  "chart",
  "calendar",
  "timer",
  "form",
  "text",
  "clock",
] as const;

/** The ten allowed block types: the nine kit pieces plus `custom`. */
export const BLOCK_TYPES = [...KIT_TYPES, "custom"] as const;

export type KitType = (typeof KIT_TYPES)[number];
export type BlockType = (typeof BLOCK_TYPES)[number];

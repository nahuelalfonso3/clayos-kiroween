import { KIT_TYPES, type KitType } from "./kit-types";
import { AppGenomeSchema, type AppGenome } from "./schema";

/**
 * One minimal, valid app genome per kit piece (Requirements 5.1, 5.2).
 *
 * When a produced genome fails validation and its one repair attempt fails too,
 * callers fall back to the template for the closest kit piece, so this path must
 * never fail itself. Each template is therefore built through
 * `AppGenomeSchema.parse` when the module loads: an invalid template throws at
 * import time, not in front of the user.
 *
 * The templates are deterministic data. `born` is a fixed constant (the core
 * never reads the wall clock outside `src/core/time/`), and nothing here is
 * display copy: `request` and `purpose` are empty because a fallback answers no
 * request of its own, and `props` is empty because the per-piece props schemas
 * arrive with the kit. Callers that adopt a template set what they need.
 */

/** The instant every fallback template was "born". Fixed so templates are deterministic. */
const FALLBACK_BORN = "2026-01-01T00:00:00.000Z";

/** The id of the single block in every fallback template. */
const FALLBACK_BLOCK_ID = "main";

function buildTemplate(type: KitType): AppGenome {
  return AppGenomeSchema.parse({
    format: 1,
    id: `fallback-${type}-v1`,
    species: `fallback-${type}`,
    gen: 1,
    parents: [],
    born: FALLBACK_BORN,
    request: "",
    purpose: "",
    environments: ["any"],
    blocks: [{ id: FALLBACK_BLOCK_ID, type, props: {} }],
    locked: [],
    hypothesis: null,
  });
}

/**
 * The fallback templates, keyed by kit type. These are shared constants: read
 * them freely, but use {@link fallbackTemplate} when you need a genome you may
 * change.
 */
export const FALLBACK_TEMPLATES: Record<KitType, AppGenome> = Object.fromEntries(
  KIT_TYPES.map((type) => [type, buildTemplate(type)]),
) as Record<KitType, AppGenome>;

/**
 * Returns a fresh copy of the fallback template for a kit piece, so a caller can
 * edit it without touching the shared {@link FALLBACK_TEMPLATES}.
 */
export function fallbackTemplate(type: KitType): AppGenome {
  return structuredClone(FALLBACK_TEMPLATES[type]);
}

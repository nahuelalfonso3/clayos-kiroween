import { z } from "zod";
import type { StoreRecord } from "../store";
import { checkAa } from "./contrast";
import { DEFAULT_VISUAL_GENOME } from "./default";
import type {
  CauseOfDeath,
  LookProposalEntry,
  VisualGeneration,
  VisualLineage,
  VisualOrigin,
  VisualStatus,
} from "./lineage";
import type { LookPattern } from "./look-detector";
import { VisualGenomeSchema, parseVisualGenome, type VisualGenome } from "./schema";

/**
 * Store records of the Visual_Lineage, all in the `visuals` Collection
 * (design, "Data Models"). The Undo history is memory only and never written.
 */

export const DEFAULT_VISUAL_ID = "visual-arcilla-viva";
/** Shipped generations have no birth instant; they use the epoch. */
export const SHIPPED_ENTERED_AT = "1970-01-01T00:00:00.000Z";

const Iso = z.string().min(1);
const StatusSchema = z.enum(["current", "fossil", "available"]);
const CauseSchema = z.strictObject({ byName: z.string(), byGen: z.number().finite() });

const BornRecordSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.literal("born"),
  genome: VisualGenomeSchema,
  origin: z.enum(["evolved", "asked", "edited"]),
  status: StatusSchema,
  enteredAt: Iso,
  replacedAt: Iso.exactOptional(),
  cause: CauseSchema.exactOptional(),
});

const ShippedRecordSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.literal("shipped"),
  genomeId: z.string().min(1),
  status: StatusSchema,
  locked: z.array(z.string()),
  replacedAt: Iso.exactOptional(),
  cause: CauseSchema.exactOptional(),
});

const ProposalRecordSchema = z.strictObject({
  id: z.string().min(1),
  kind: z.literal("proposal"),
  pattern: z.enum(["night-dimming", "text-enlarging"]),
  at: Iso,
  signalIds: z.array(z.string()).exactOptional(),
  generationId: z.string().exactOptional(),
});

export const VisualRecordSchema = z.discriminatedUnion("kind", [
  BornRecordSchema,
  ShippedRecordSchema,
  ProposalRecordSchema,
]);
export type VisualRecord = z.infer<typeof VisualRecordSchema>;

export interface LoadedLineage extends VisualLineage {
  /** True when the saved current look could not be read; the Desktop then applies the default look. */
  unreadable: boolean;
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function baselineStatus(id: string): VisualStatus {
  return id === DEFAULT_VISUAL_ID ? "current" : "available";
}

function shippedGeneration(genome: VisualGenome): VisualGeneration {
  return {
    genome: structuredClone(genome),
    origin: genome.parents.length === 0 ? "installed" : "example",
    status: "available",
    shipped: true,
    enteredAt: SHIPPED_ENTERED_AT,
  };
}

function asCurrent(g: VisualGeneration): VisualGeneration {
  const { replacedAt: _r, cause: _c, ...rest } = g;
  return { ...rest, status: "current" };
}

function readable(genome: VisualGenome): boolean {
  return parseVisualGenome(genome).ok && checkAa(genome).pass;
}

export function loadLineage(shipped: readonly VisualGenome[], records: readonly unknown[]): LoadedLineage {
  const parsed: VisualRecord[] = [];
  for (const raw of records) {
    const result = VisualRecordSchema.safeParse(raw);
    if (result.success) parsed.push(result.data);
  }

  let generations: VisualGeneration[] = shipped.map(shippedGeneration);
  const overrides = new Map<string, z.infer<typeof ShippedRecordSchema>>();
  for (const r of parsed) {
    if (r.kind === "shipped" && r.id === `shipped:${r.genomeId}`) overrides.set(r.genomeId, r);
  }
  generations = generations.map((g) => {
    const o = overrides.get(g.genome.id);
    if (!o) return g;
    const next: VisualGeneration = {
      ...g,
      status: o.status,
      genome: { ...g.genome, locked: [...o.locked] },
    };
    if (o.replacedAt !== undefined) next.replacedAt = o.replacedAt;
    if (o.cause !== undefined) next.cause = { ...o.cause };
    return next;
  });

  const seen = new Set(generations.map((g) => g.genome.id));
  const born = parsed
    .filter((r): r is z.infer<typeof BornRecordSchema> => r.kind === "born")
    .filter((r) => r.id === `gen:${r.genome.id}`)
    .sort((a, b) => cmp(a.enteredAt, b.enteredAt) || cmp(a.genome.id, b.genome.id));
  for (const r of born) {
    if (seen.has(r.genome.id)) continue;
    seen.add(r.genome.id);
    const g: VisualGeneration = {
      genome: r.genome,
      origin: r.origin as VisualOrigin,
      status: r.status,
      shipped: false,
      enteredAt: r.enteredAt,
    };
    if (r.replacedAt !== undefined) g.replacedAt = r.replacedAt;
    if (r.cause !== undefined) g.cause = { ...r.cause } as CauseOfDeath;
    generations.push(g);
  }

  const proposals = parsed
    .filter((r): r is z.infer<typeof ProposalRecordSchema> => r.kind === "proposal")
    .map((r) => {
      const entry: LookProposalEntry = { pattern: r.pattern as LookPattern, at: r.at };
      if (r.signalIds !== undefined) entry.signalIds = [...r.signalIds];
      if (r.generationId !== undefined) entry.generationId = r.generationId;
      return entry;
    })
    .sort((a, b) => cmp(a.at, b.at) || cmp(a.pattern, b.pattern));

  // The latest `current` wins; the others read as fossils.
  const claimants = generations.filter((g) => g.status === "current");
  let currentId = DEFAULT_VISUAL_ID;
  if (claimants.length > 0) {
    const winner = claimants.reduce((best, g) =>
      (cmp(g.enteredAt, best.enteredAt) || cmp(g.genome.id, best.genome.id)) > 0 ? g : best,
    );
    currentId = winner.genome.id;
    generations = generations.map((g) =>
      g.status === "current" && g !== winner ? { ...g, status: "fossil" } : g,
    );
  }

  const ensureDefault = (): void => {
    if (!generations.some((g) => g.genome.id === DEFAULT_VISUAL_ID)) {
      generations.push(shippedGeneration(DEFAULT_VISUAL_GENOME));
    }
  };

  let unreadable = false;
  const resolved = generations.find((g) => g.genome.id === currentId);
  if (resolved !== undefined && !readable(resolved.genome)) {
    unreadable = true;
    if (currentId === DEFAULT_VISUAL_ID) {
      generations = generations.map((g) =>
        g === resolved ? { ...shippedGeneration(DEFAULT_VISUAL_GENOME) } : g,
      );
    } else {
      generations = generations.map((g) => (g === resolved ? { ...g, status: "fossil" } : g));
    }
    currentId = DEFAULT_VISUAL_ID;
  } else if (resolved === undefined) {
    ensureDefault();
  }
  ensureDefault();

  generations = generations.map((g) => {
    if (g.genome.id !== currentId) return g;
    return g.status === "current" ? g : asCurrent(g);
  });

  return { generations, currentId, history: [], proposals, unreadable };
}

function proposalId(p: { pattern: string; at: string }): string {
  return `proposal:${p.pattern}@${p.at}`;
}

/**
 * The records of a lineage. A Shipped_Generation gets an override record only when its
 * status or `locked` list differs from the shipped file, so a fresh device stores nothing.
 */
export function toVisualRecords(lineage: VisualLineage, shipped: readonly VisualGenome[]): StoreRecord[] {
  const shippedById = new Map(shipped.map((g) => [g.id, g]));
  const out: StoreRecord[] = [];
  for (const g of lineage.generations) {
    const file = g.shipped ? shippedById.get(g.genome.id) : undefined;
    if (g.shipped) {
      if (!file) continue;
      const sameLocked =
        file.locked.length === g.genome.locked.length && file.locked.every((p, i) => p === g.genome.locked[i]);
      if (g.status === baselineStatus(g.genome.id) && sameLocked) continue;
      const rec: StoreRecord = {
        id: `shipped:${g.genome.id}`,
        kind: "shipped",
        genomeId: g.genome.id,
        status: g.status,
        locked: [...g.genome.locked],
      };
      if (g.replacedAt !== undefined) rec.replacedAt = g.replacedAt;
      if (g.cause !== undefined) rec.cause = { ...g.cause };
      out.push(rec);
    } else {
      const rec: StoreRecord = {
        id: `gen:${g.genome.id}`,
        kind: "born",
        genome: structuredClone(g.genome),
        origin: g.origin,
        status: g.status,
        enteredAt: g.enteredAt,
      };
      if (g.replacedAt !== undefined) rec.replacedAt = g.replacedAt;
      if (g.cause !== undefined) rec.cause = { ...g.cause };
      out.push(rec);
    }
  }
  for (const p of lineage.proposals) {
    const rec: StoreRecord = { id: proposalId(p), kind: "proposal", pattern: p.pattern, at: p.at };
    if (p.signalIds !== undefined) rec.signalIds = [...p.signalIds];
    if (p.generationId !== undefined) rec.generationId = p.generationId;
    out.push(rec);
  }
  return out;
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => k in b && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Records to write and ids to remove to go from `prev` to `next`. */
export function diffVisualRecords(
  prev: readonly StoreRecord[],
  next: readonly StoreRecord[],
): { puts: StoreRecord[]; removes: string[] } {
  const old = new Map(prev.map((r) => [r.id, r]));
  const current = new Set<string>();
  const puts: StoreRecord[] = [];
  for (const rec of next) {
    current.add(rec.id);
    const before = old.get(rec.id);
    if (before === undefined || !sameJson(before, rec)) puts.push(rec);
  }
  const removes = [...old.keys()].filter((id) => !current.has(id));
  return { puts, removes };
}

import type { LookPattern } from "./look-detector";
import type { VisualGenome } from "./schema";

export type VisualOrigin = "installed" | "example" | "evolved" | "asked" | "edited";
export type VisualStatus = "current" | "fossil" | "available";
/** Who replaced a generation. Rendered from the I18n_Catalog. */
export interface CauseOfDeath {
  byName: string;
  byGen: number;
}

export interface VisualGeneration {
  genome: VisualGenome;
  origin: VisualOrigin;
  status: VisualStatus;
  shipped: boolean;
  /** ISO instant; shipped generations use 1970-01-01T00:00:00.000Z. */
  enteredAt: string;
  replacedAt?: string;
  cause?: CauseOfDeath;
}

/** What a generation looked like before a change, so Undo can give it back. */
export interface Former {
  status: VisualStatus;
  replacedAt?: string;
  cause?: CauseOfDeath;
}

export type LookChange =
  | { id: string; kind: "born"; bornId: string; replacedId: string; replacedFormer: Former; signalId?: string }
  | {
      id: string;
      kind: "restore";
      restoredId: string;
      restoredFormer: Former;
      replacedId: string;
      replacedFormer: Former;
      signalId?: string;
    };

export interface VisualLineage {
  generations: readonly VisualGeneration[];
  currentId: string;
  /** The Undo stack, memory only. The last entry is the top. */
  history: readonly LookChange[];
  proposals: readonly { pattern: LookPattern; at: string }[];
}

export type LookAction =
  | {
      type: "born";
      changeId: string;
      genome: VisualGenome;
      origin: "evolved" | "asked" | "edited";
      at: string;
      signalId?: string;
    }
  | { type: "restore"; changeId: string; id: string; at: string; signalId?: string }
  | { type: "undo"; changeId: string }
  | { type: "setLocked"; locked: string[] }
  | { type: "proposed"; pattern: LookPattern; at: string };

export type LookOutcome = "applied" | "not-latest" | "ignored";

function formerOf(g: VisualGeneration): Former {
  const former: Former = { status: g.status };
  if (g.replacedAt !== undefined) former.replacedAt = g.replacedAt;
  if (g.cause !== undefined) former.cause = { ...g.cause };
  return former;
}

function withFormer(g: VisualGeneration, former: Former): VisualGeneration {
  const { replacedAt: _r, cause: _c, ...rest } = g;
  const next: VisualGeneration = { ...rest, status: former.status };
  if (former.replacedAt !== undefined) next.replacedAt = former.replacedAt;
  if (former.cause !== undefined) next.cause = { ...former.cause };
  return next;
}

function fossilized(g: VisualGeneration, at: string, by: VisualGenome): VisualGeneration {
  return {
    ...g,
    status: "fossil",
    replacedAt: at,
    cause: { byName: by.name ?? by.id, byGen: by.gen },
  };
}

function current(lineage: VisualLineage): VisualGeneration | undefined {
  return lineage.generations.find((g) => g.genome.id === lineage.currentId);
}

function ignored(lineage: VisualLineage): { lineage: VisualLineage; outcome: LookOutcome } {
  return { lineage, outcome: "ignored" };
}

export function lookReducer(
  lineage: VisualLineage,
  action: LookAction,
): { lineage: VisualLineage; outcome: LookOutcome } {
  switch (action.type) {
    case "born": {
      const old = current(lineage);
      if (!old || lineage.generations.some((g) => g.genome.id === action.genome.id)) {
        return ignored(lineage);
      }
      const genome = structuredClone(action.genome);
      const born: VisualGeneration = {
        genome,
        origin: action.origin,
        status: "current",
        shipped: false,
        enteredAt: action.at,
      };
      const change: LookChange = {
        id: action.changeId,
        kind: "born",
        bornId: genome.id,
        replacedId: old.genome.id,
        replacedFormer: formerOf(old),
      };
      if (action.signalId !== undefined) change.signalId = action.signalId;
      return {
        outcome: "applied",
        lineage: {
          ...lineage,
          generations: [
            ...lineage.generations.map((g) => (g === old ? fossilized(g, action.at, genome) : g)),
            born,
          ],
          currentId: genome.id,
          history: [...lineage.history, change],
        },
      };
    }
    case "restore": {
      const old = current(lineage);
      const target = lineage.generations.find((g) => g.genome.id === action.id);
      if (!old || !target || target === old) return ignored(lineage);
      const restored = withFormer(target, { status: "current" });
      const change: LookChange = {
        id: action.changeId,
        kind: "restore",
        restoredId: target.genome.id,
        restoredFormer: formerOf(target),
        replacedId: old.genome.id,
        replacedFormer: formerOf(old),
      };
      if (action.signalId !== undefined) change.signalId = action.signalId;
      return {
        outcome: "applied",
        lineage: {
          ...lineage,
          generations: lineage.generations.map((g) =>
            g === old ? fossilized(g, action.at, target.genome) : g === target ? restored : g,
          ),
          currentId: target.genome.id,
          history: [...lineage.history, change],
        },
      };
    }
    case "undo": {
      const index = lineage.history.findIndex((c) => c.id === action.changeId);
      if (index < 0) return ignored(lineage);
      if (index !== lineage.history.length - 1) return { lineage, outcome: "not-latest" };
      const change = lineage.history[index] as LookChange;
      const history = lineage.history.slice(0, index);
      const generations: VisualGeneration[] = [];
      for (const g of lineage.generations) {
        const id = g.genome.id;
        if (change.kind === "born" && id === change.bornId) continue;
        if (id === change.replacedId) generations.push(withFormer(g, change.replacedFormer));
        else if (change.kind === "restore" && id === change.restoredId) {
          generations.push(withFormer(g, change.restoredFormer));
        } else generations.push(g);
      }
      return { outcome: "applied", lineage: { ...lineage, generations, currentId: change.replacedId, history } };
    }
    case "setLocked": {
      const old = current(lineage);
      if (!old) return ignored(lineage);
      const replaced: VisualGeneration = {
        ...old,
        genome: { ...old.genome, locked: [...action.locked] },
      };
      return {
        outcome: "applied",
        lineage: { ...lineage, generations: lineage.generations.map((g) => (g === old ? replaced : g)) },
      };
    }
    case "proposed":
      return {
        outcome: "applied",
        lineage: { ...lineage, proposals: [...lineage.proposals, { pattern: action.pattern, at: action.at }] },
      };
  }
}

/** Sorted by `gen`, then `enteredAt`, then `id`. Returns a new array. */
export function generationsInOrder(lineage: VisualLineage): VisualGeneration[] {
  const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...lineage.generations].sort(
    (a, b) => a.genome.gen - b.genome.gen || cmp(a.enteredAt, b.enteredAt) || cmp(a.genome.id, b.genome.id),
  );
}

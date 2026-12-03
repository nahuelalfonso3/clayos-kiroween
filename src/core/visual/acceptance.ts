import type { FieldError } from "../genome/validate";
import { checkAa } from "./contrast";
import { checkBounds } from "./gene-bounds";
import { GENE_PATHS, geneValue, isLockedGene, type GenePath } from "./genes";
import { parseVisualGenome, type VisualGenome } from "./schema";
import { wallpaperLegibility } from "./wallpaper";

export type RejectionReason =
  | { kind: "invalid"; fields: FieldError[] }
  | { kind: "locked"; paths: string[] }
  | { kind: "bounds"; paths: GenePath[] }
  | { kind: "contrast"; failing: { pair: [string, string]; ratio: number }[] }
  | { kind: "no-change" };

export type Acceptance =
  | { kind: "accepted"; genome: VisualGenome }
  | { kind: "rejected"; reason: RejectionReason };

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index]);
}

/**
 * The one gate for every look. Checks run in order (invalid, locked, bounds,
 * contrast, no-change); the first that fails is reported with every offending item.
 */
export function acceptVisual(current: VisualGenome, candidate: unknown): Acceptance {
  const parsed = parseVisualGenome(candidate);
  if (!parsed.ok) return { kind: "rejected", reason: { kind: "invalid", fields: parsed.errors } };
  const genome = parsed.value;

  const touched: string[] = GENE_PATHS.filter(
    (path) => isLockedGene(path, current.locked) && geneValue(genome, path) !== geneValue(current, path),
  );
  if (!sameList(genome.locked, current.locked)) touched.push("locked");
  if (touched.length > 0) return { kind: "rejected", reason: { kind: "locked", paths: touched } };

  const outOfBounds = checkBounds(genome);
  if (outOfBounds.length > 0) return { kind: "rejected", reason: { kind: "bounds", paths: outOfBounds } };

  const aa = checkAa(genome);
  if (!aa.pass) return { kind: "rejected", reason: { kind: "contrast", failing: aa.failing } };

  const legibility = wallpaperLegibility(genome);
  if (legibility.kind === "fail") {
    return {
      kind: "rejected",
      reason: { kind: "contrast", failing: [{ pair: ["ink", "wallpaper"], ratio: legibility.ratio }] },
    };
  }

  if (GENE_PATHS.every((path) => geneValue(genome, path) === geneValue(current, path))) {
    return { kind: "rejected", reason: { kind: "no-change" } };
  }

  return { kind: "accepted", genome };
}

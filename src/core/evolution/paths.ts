import type { AppGenome } from "../genome/schema";

/** Key-order-independent deep equality for JSON values. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const ka = Object.keys(ra).filter((k) => ra[k] !== undefined);
  const kb = Object.keys(rb).filter((k) => rb[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(rb, k) && deepEqual(ra[k], rb[k]));
}

/**
 * Resolve a Locked_Path such as `blocks.log.props.fields`, segment by segment.
 * After `blocks`, the next segment names a block by its `id`. Returns `undefined`
 * when a segment is missing.
 */
export function valueAt(genome: AppGenome, path: string): unknown {
  const segments = path.split(".");
  let current: unknown = genome;
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i] as string;
    if (current === null || typeof current !== "object") return undefined;
    if (i === 1 && segments[0] === "blocks" && Array.isArray(current)) {
      current = current.find((b) => (b as { id?: unknown }).id === segment);
    } else if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment)) return undefined;
      current = current[Number(segment)];
    } else {
      if (!Object.hasOwn(current, segment)) return undefined;
      current = (current as Record<string, unknown>)[segment];
    }
    if (current === undefined) return undefined;
  }
  return current;
}

/** True when the values at `path` are not deep-equal (changed, or present on one side only). */
export function touches(a: AppGenome, b: AppGenome, path: string): boolean {
  return !deepEqual(valueAt(a, path), valueAt(b, path));
}

/** Block id named by a `blocks.<id>…` path, or `undefined` for any other path. */
function lockedBlockId(path: string): string | undefined {
  const segments = path.split(".");
  return segments[0] === "blocks" && segments.length >= 2 ? segments[1] : undefined;
}

/**
 * True when the blocks named by `a`'s locked paths do not keep their relative
 * order in `b`. Ids missing from `b` are skipped: their absence already Touches the lock.
 */
export function lockedOrderChanged(a: AppGenome, b: AppGenome): boolean {
  const named = new Set<string>();
  for (const path of a.locked) {
    const id = lockedBlockId(path);
    if (id !== undefined) named.add(id);
  }
  const inA = a.blocks.map((x) => x.id).filter((id) => named.has(id));
  const inB = b.blocks.map((x) => x.id).filter((id) => named.has(id));
  const inBSet = new Set(inB);
  const expected = inA.filter((id) => inBSet.has(id));
  return expected.length !== inB.length || expected.some((id, i) => id !== inB[i]);
}

/** Paths the "Lock a gene" control offers: `blocks.<id>` and `blocks.<id>.props.<key>`. */
export function lockablePaths(genome: AppGenome): string[] {
  const paths: string[] = [];
  for (const block of genome.blocks) {
    paths.push(`blocks.${block.id}`);
    for (const key of Object.keys(block.props)) paths.push(`blocks.${block.id}.props.${key}`);
  }
  return paths;
}

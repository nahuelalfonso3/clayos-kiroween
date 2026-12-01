import type { VisualGenome } from "./schema";

/** Lower case, diacritics removed, runs of other characters become one hyphen. Empty becomes `look`. */
export function kebabName(name: string): string {
  const kebab = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return kebab === "" ? "look" : kebab;
}

/** `visual-<kebab>` when free, else the lowest free `-2`, `-3`, ... suffix. */
export function visualId(name: string, takenIds: ReadonlySet<string>): string {
  const base = `visual-${kebabName(name)}`;
  if (!takenIds.has(base)) return base;
  let n = 2;
  while (takenIds.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/** Adds the bookkeeping of a new generation. Changes no gene. */
export function stampVisual(
  current: VisualGenome,
  accepted: VisualGenome,
  meta: { name?: string; reason: string; takenIds: ReadonlySet<string> },
): VisualGenome {
  const name = meta.name ?? current.name ?? "";
  const stamped: VisualGenome = {
    ...structuredClone(accepted),
    format: 1,
    id: visualId(name, meta.takenIds),
    gen: current.gen + 1,
    parents: [current.id],
    locked: [...current.locked],
    reason: meta.reason,
  };
  if (meta.name !== undefined || current.name !== undefined) stamped.name = name;
  else delete stamped.name;
  return stamped;
}

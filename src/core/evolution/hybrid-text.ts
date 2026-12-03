import { appTitle } from "../genome/app-title";
import type { AppGenome, Block } from "../genome/schema";
import type { Translate } from "./types";

export const HYBRID_KEYS = {
  title: "hybrid.title",
  reason: "hybrid.reason",
  request: "hybrid.request",
} as const;

/**
 * `<a>-<b>`, or `<a>-<b>-2`, `-3`, … until no Specimen of the Population
 * (Fossils and extinct ones included) has that species.
 */
export function hybridSpecies(a: string, b: string, population: readonly { species: string }[]): string {
  const taken = new Set(population.map((s) => s.species));
  const base = `${a}-${b}`;
  let name = base;
  for (let n = 2; taken.has(name); n += 1) name = `${base}-${n}`;
  return name;
}

export interface HybridReasonValues {
  a: string;
  b: string;
  aTypes: string;
  bTypes: string;
}

/** Titles of the parents and the block types taken from each, as words in the current language. */
export function hybridReasonValues(
  a: AppGenome,
  b: AppGenome,
  origins: readonly ("a" | "b")[],
  blocks: readonly Block[],
  t: Translate,
): HybridReasonValues {
  const separator = `${t("hybrid.list-separator")} `;
  const words = (from: "a" | "b"): string => {
    const types: string[] = [];
    blocks.forEach((block, i) => {
      if (origins[i] === from && !types.includes(block.type)) types.push(block.type);
    });
    return types.map((type) => t(`hybrid.type.${type}`)).join(separator);
  };
  return { a: appTitle(a.species), b: appTitle(b.species), aTypes: words("a"), bTypes: words("b") };
}

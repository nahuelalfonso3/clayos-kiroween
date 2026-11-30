/**
 * Latin_Name of a version, e.g. `spending` v2 → "Pecunia celeris".
 * Pure: depends only on its two arguments (Requirement 17.15).
 */

const KNOWN_GENERA: Readonly<Record<string, string>> = {
  spending: "Pecunia",
  workout: "Exercitium",
  news: "Nuntius",
  water: "Aqua",
  stretch: "Tensio",
};

/** 32 genus names for species without a known stem. */
export const GENERA = [
  "Lumen", "Folium", "Silva", "Lapis", "Ventus", "Rivus", "Umbra", "Stella",
  "Flora", "Ignis", "Terra", "Nubes", "Radix", "Semen", "Pluma", "Corvus",
  "Vulpes", "Ursus", "Apis", "Formica", "Piscis", "Avis", "Lupus", "Cervus",
  "Mons", "Mare", "Campus", "Lacus", "Pons", "Domus", "Via", "Hortus",
] as const;

export const EPITHETS = [
  "prima", "celeris", "parva", "nova", "lucida", "fortis", "levis", "clara",
  "vivax", "mitis", "acuta", "solida",
] as const;

/** 32-bit FNV-1a of a string's UTF-16 code units. */
export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function latinName(species: string, version: number): string {
  const genus = KNOWN_GENERA[species] ?? GENERA[fnv1a(species) % GENERA.length];
  const n = Number.isFinite(version) ? Math.trunc(version) : 1;
  const index = (((n - 1) % EPITHETS.length) + EPITHETS.length) % EPITHETS.length;
  return `${genus} ${EPITHETS[index]}`;
}

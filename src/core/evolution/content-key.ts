import type { AppGenome } from "../genome/schema";

/** JSON with object keys sorted at every level, so key order never changes the result. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(record).sort()) {
    if (record[key] === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  }
  return `{${parts.join(",")}}`;
}

const FNV_OFFSET = BigInt("0xcbf29ce484222325");
const FNV_PRIME = BigInt("0x100000001b3");

/** FNV-1a, 64 bits, over the UTF-16 code units of `text`. */
function fnv1a64(text: string): bigint {
  let hash = FNV_OFFSET;
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    hash = BigInt.asUintN(64, (hash ^ BigInt(unit & 0xff)) * FNV_PRIME);
    hash = BigInt.asUintN(64, (hash ^ BigInt(unit >>> 8)) * FNV_PRIME);
  }
  return hash;
}

/**
 * Genome_Content_Key: `gck-<16 hex>` over the genome's `blocks` and `end` only,
 * so `id`, `born`, `request` and key order do not matter.
 */
export function genomeContentKey(genome: Pick<AppGenome, "blocks" | "end">): string {
  const canonical = canonicalJson({ blocks: genome.blocks, end: genome.end });
  return `gck-${fnv1a64(canonical).toString(16).padStart(16, "0")}`;
}

import { parseVisualGenome, type VisualGenome } from "../../core/visual";

const FILES = import.meta.glob("/genomes/visual/*.json", { eager: true, import: "default" }) as Record<
  string,
  unknown
>;

/**
 * Every visual genome shipped in `genomes/visual/`, in file-name order.
 * A new file adds a generation with no code change; a file that does not
 * validate is left out.
 */
export const SHIPPED_GENERATIONS: readonly VisualGenome[] = Object.keys(FILES)
  .sort()
  .flatMap((path) => {
    const parsed = parseVisualGenome(FILES[path]);
    return parsed.ok ? [parsed.value] : [];
  });

import {
  GENE_TILES,
  generationsInOrder,
  geneValue,
  isLockedGene,
  parseVisualGenome,
  toCssVariables,
  toWallpaperVariables,
  type GeneTileId,
  type VisualGenome,
  type VisualLineage,
  type VisualOrigin,
} from "../../core/visual";
import en from "../../i18n/en.json";
import type { Translator } from "../../i18n/translate";
import { geneLabel } from "./rejection-text";

export interface VisualDnaModelInput {
  t: Translator;
  locale: string;
  /** The generation under the pointer or keyboard focus in the Generations_List. */
  hoverId: string | null;
  /** The Gene_Editor's open draft, as typed. Used only when it is a well-formed Visual_Genome. */
  draft: unknown;
}

export interface GenerationCard {
  id: string;
  /** "GEN 3". */
  genLabel: string;
  originLabel: string;
  origin: VisualOrigin;
  name: string;
  reason: string;
  /** "from Arcilla viva · Gen 1", when the first parent is in the lineage. */
  parentLine?: string;
  /** "Born Nov 24, 2026", for generations born on this device. */
  dateLabel?: string;
  variant: "current" | "fossil" | "plain";
  /** "Replaced by Dusk · Gen 2. …", for a fossil. */
  cause?: string;
}

export type LockState = "closed" | "partial" | "open";

export interface GeneTileModel {
  id: GeneTileId;
  label: string;
  /** The current values, one per Gene of the tile, as text for the mono typeface. */
  values: string[];
  /** A color for a color tile, else null. */
  swatch: string | null;
  /** For the Wallpaper tile: the genome's color variables and `--clay-wallpaper`, to scope the swatch. */
  wallpaperVars?: Record<string, string>;
  lock: LockState;
  /** The accessible name of the lock icon; it names the locked genes. */
  lockName: string;
}

export interface VisualDnaModel {
  cards: GenerationCard[];
  previewed: VisualGenome;
  why: string;
  tiles: GeneTileModel[];
}

const SHIPPED_LOOKS = ["arcilla-viva", "dusk", "library"];

/**
 * The shipped looks carry English text in their JSON; show the catalog's wording instead,
 * while the genome still holds that shipped text (an edited name or reason is shown as written).
 */
function shippedText(t: Translator, genome: VisualGenome, field: "name" | "reason"): string | undefined {
  const id = genome.id.replace(/^visual-/, "");
  if (!SHIPPED_LOOKS.includes(id)) return undefined;
  const key = `visual.shipped.${id}.${field}`;
  const own = field === "name" ? genome.name : genome.reason;
  return own === (en as Record<string, string>)[key] ? t(key) : undefined;
}

function lookName(t: Translator, genome: VisualGenome): string {
  return shippedText(t, genome, "name") ?? genome.name ?? genome.id;
}

function wellFormed(draft: unknown): VisualGenome | null {
  if (draft === null || draft === undefined) return null;
  const parsed = parseVisualGenome(draft);
  return parsed.ok ? parsed.value : null;
}

export function buildVisualDnaModel(lineage: VisualLineage, input: VisualDnaModelInput): VisualDnaModel {
  const { t, locale, hoverId, draft } = input;
  const ordered = generationsInOrder(lineage);
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  const cards = ordered.map((g): GenerationCard => {
    const genome = g.genome;
    const card: GenerationCard = {
      id: genome.id,
      genLabel: t("visual.card.gen", { gen: genome.gen }),
      originLabel: t(`visual.origin.${g.origin}`),
      origin: g.origin,
      name: lookName(t, genome),
      reason: shippedText(t, genome, "reason") ?? genome.reason,
      variant: g.status === "current" ? "current" : g.status === "fossil" ? "fossil" : "plain",
    };
    const parent = lineage.generations.find((p) => p.genome.id === genome.parents[0]);
    if (parent) {
      card.parentLine = t("visual.card.parent", {
        name: lookName(t, parent.genome),
        gen: parent.genome.gen,
      });
    }
    if (!g.shipped) {
      const entered = new Date(g.enteredAt);
      if (!Number.isNaN(entered.getTime())) card.dateLabel = t("visual.card.born", { date: dateFormat.format(entered) });
    }
    if (g.status === "fossil" && g.cause) {
      card.cause = t("visual.cause", { name: g.cause.byName, gen: g.cause.byGen });
    }
    return card;
  });

  const current = lineage.generations.find((g) => g.genome.id === lineage.currentId)?.genome;
  const hovered =
    hoverId === null ? undefined : lineage.generations.find((g) => g.genome.id === hoverId)?.genome;
  const fallback = current ?? ordered[ordered.length - 1]?.genome;
  const previewed = wellFormed(draft) ?? hovered ?? fallback;
  if (!previewed) throw new Error("A visual lineage always holds at least one generation.");

  const locked = current?.locked ?? [];
  const tiles = GENE_TILES.map((tile): GeneTileModel => {
    const source = current ?? previewed;
    const lockedGenes = tile.genes.filter((gene) => isLockedGene(gene, locked));
    const lock: LockState =
      lockedGenes.length === 0 ? "open" : lockedGenes.length === tile.genes.length ? "closed" : "partial";
    const names = [...new Set(lockedGenes.map((gene) => geneLabel(gene, t)))].join(", ");
    const lockName =
      lock === "open"
        ? t("visual.gene.lock.open")
        : lock === "closed"
          ? t("visual.gene.lock", { genes: names })
          : t("visual.gene.lock.partial", { genes: names });
    const values = tile.genes.map((gene) => String(geneValue(source, gene)));
    const first = tile.genes[0];
    const isColor = first !== undefined && first.startsWith("colors.");
    const model: GeneTileModel = {
      id: tile.id,
      label: t(`visual.gene.${tile.id.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`),
      values,
      swatch: isColor ? (values[0] ?? null) : null,
      lock,
      lockName,
    };
    if (tile.id === "wallpaper") {
      const colorVars = Object.fromEntries(
        Object.entries(toCssVariables(source)).filter(([name]) => name.startsWith("--clay-color-")),
      );
      model.wallpaperVars = { ...colorVars, ...toWallpaperVariables(source) };
    }
    return model;
  });

  return { cards, previewed, why: shippedText(t, previewed, "reason") ?? previewed.reason, tiles };
}

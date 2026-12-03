import type { RejectionReason } from "../../core/visual";
import type { Translator } from "../../i18n/translate";

/** What a rejected ask can carry: an acceptance reason, or no output at all. */
export type RejectionLike = RejectionReason | { kind: "no-answer" };

function kebab(word: string): string {
  return word.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

/** The Gene_Tile label of a Gene_Path or a bare color name ("colors.onAccent", "ink"). */
export function geneLabel(path: string, t: Translator): string {
  if (path === "wallpaper" || path.startsWith("wallpaper.")) return t("visual.gene.wallpaper");
  const [group, name] = path.includes(".") ? path.split(".") : ["colors", path];
  if (group === "colors" && name) return t(`visual.gene.${kebab(name)}`);
  if (group === "type") return t("visual.gene.type");
  if (group === "shape") return t("visual.gene.corners");
  if (group === "motion") return t("visual.gene.motion");
  return path;
}

/** A ratio rounded down to one decimal place, formatted for the locale. */
export function formatRatio(ratio: number, locale: string): string {
  const floored = Math.floor(ratio * 10 + 1e-9) / 10;
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(floored);
}

/** The title of a rejection, from `visual.reject.<kind>.title`. */
export function rejectionTitle(reason: RejectionLike, t: Translator): string {
  return t(`visual.reject.${reason.kind}.title`);
}

/**
 * The one place a Rejection_Reason (or `no-answer`) becomes words. Contrast lists each
 * failing pair with its ratio rounded down to one decimal; locked names the touched genes.
 */
export function rejectionSentence(reason: RejectionLike, t: Translator, locale: string): string {
  const base = `visual.reject.${reason.kind}.reason`;
  switch (reason.kind) {
    case "locked": {
      const genes = reason.paths.filter((p) => p !== "locked").map((p) => geneLabel(p, t));
      const names = genes.length > 0 ? genes : [t("visual.gene.lock")];
      return t(base, { genes: [...new Set(names)].join(", ") });
    }
    case "contrast": {
      const pairs = reason.failing.map(({ pair, ratio }) =>
        t("visual.reject.contrast.pair", {
          fg: geneLabel(pair[0], t),
          bg: geneLabel(pair[1], t).toLowerCase(),
          ratio: formatRatio(ratio, locale),
        }),
      );
      return [t(base), ...pairs].join(" ");
    }
    default:
      return t(base);
  }
}

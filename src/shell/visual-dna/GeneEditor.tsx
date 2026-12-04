import { useEffect, useState } from "react";
import {
  FONT_CATALOG,
  GENE_TILES,
  VISUAL_GENE_BOUNDS,
  applyGeneChanges,
  geneValue,
  isLockedGene,
  type GeneChange,
  type GenePath,
  type GeneTileId,
  type VisualGenome,
} from "../../core/visual";
import type { Translator } from "../../i18n/translate";
import { LockIcon } from "./GenesGrid";
import type { LookHost } from "./look-host";
import { rejectionSentence } from "./rejection-text";

export interface GeneEditorProps {
  t: Translator;
  locale: string;
  /** The current genome of the lineage. */
  genome: VisualGenome;
  tile: GeneTileId;
  host: Pick<LookHost, "editGene" | "setGeneLock">;
  /** The draft of every well-formed input, or null when nothing differs. Feeds the Live_Preview. */
  onDraft: (draft: unknown) => void;
  onClose: () => void;
}

type Kind =
  | { type: "color" }
  | { type: "font"; role: "display" | "ui" | "mono" }
  | { type: "choice"; options: readonly string[]; labelPrefix?: string }
  | { type: "wallpaperColor" }
  | { type: "number"; min: number; max: number; step: number; integer: boolean };

/** The 12 palette tokens a wallpaper color may name. */
const PALETTE_TOKENS = [
  "ground",
  "surface",
  "ink",
  "muted",
  "accent",
  "onAccent",
  "border",
  "life",
  "lifeSoft",
  "fossil",
  "field",
  "accentSoft",
] as const;
const CUSTOM = "__custom__";

function kebabCase(word: string): string {
  return word.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function kindOf(path: GenePath): Kind {
  switch (path) {
    case "type.display":
      return { type: "font", role: "display" };
    case "type.ui":
      return { type: "font", role: "ui" };
    case "type.mono":
      return { type: "font", role: "mono" };
    case "type.scale":
      return { type: "number", ...VISUAL_GENE_BOUNDS.scale, step: 0.025, integer: false };
    case "shape.radius":
      return { type: "number", ...VISUAL_GENE_BOUNDS.radius, step: 1, integer: true };
    case "motion.durationMs":
      return { type: "number", ...VISUAL_GENE_BOUNDS.durationMs, step: 1, integer: true };
    case "shape.density":
      return { type: "choice", options: VISUAL_GENE_BOUNDS.density };
    case "motion.style":
      return { type: "choice", options: VISUAL_GENE_BOUNDS.motionStyle };
    case "wallpaper.kind":
      return { type: "choice", options: VISUAL_GENE_BOUNDS.wallpaper.kind, labelPrefix: "visual.wallpaper.kind." };
    case "wallpaper.pattern":
      return {
        type: "choice",
        options: VISUAL_GENE_BOUNDS.wallpaper.pattern,
        labelPrefix: "visual.wallpaper.pattern.",
      };
    case "wallpaper.angle":
      return { type: "number", ...VISUAL_GENE_BOUNDS.wallpaper.angle, step: 1 };
    case "wallpaper.from":
    case "wallpaper.to":
      return { type: "wallpaperColor" };
    default:
      return { type: "color" };
  }
}

const GENE_LABEL_KEYS: Partial<Record<GenePath, string>> = {
  "type.display": "visual.gene.display",
  "type.ui": "visual.gene.ui",
  "type.mono": "visual.gene.mono",
  "type.scale": "visual.gene.scale",
  "shape.radius": "visual.gene.radius",
  "shape.density": "visual.gene.density",
  "motion.style": "visual.gene.style",
  "motion.durationMs": "visual.gene.duration",
  "wallpaper.kind": "visual.gene.wallpaper-kind",
  "wallpaper.from": "visual.gene.wallpaper-from",
  "wallpaper.to": "visual.gene.wallpaper-to",
  "wallpaper.angle": "visual.gene.wallpaper-angle",
  "wallpaper.pattern": "visual.gene.wallpaper-pattern",
};

function labelOf(path: GenePath, t: Translator): string {
  const key = GENE_LABEL_KEYS[path];
  if (key) return t(key);
  const name = path.split(".")[1] ?? path;
  return t(`visual.gene.${name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`);
}

function fontOptions(role: "display" | "ui" | "mono"): string[] {
  const own = FONT_CATALOG.filter((f) => f.role === role).map((f) => f.family);
  const rest = FONT_CATALOG.filter((f) => f.role !== role).map((f) => f.family);
  return [...own, ...rest];
}

/** The allowed form or range, as one sentence. */
function allowedForm(kind: Kind, t: Translator, locale: string): string {
  if (kind.type === "color" || kind.type === "wallpaperColor") return t("visual.editor.form.color");
  if (kind.type === "number") {
    const format = new Intl.NumberFormat(locale);
    return t("visual.editor.form.range", { min: format.format(kind.min), max: format.format(kind.max) });
  }
  return t("visual.editor.form.choice");
}

/** The value of an input if it is well-formed for its gene, else undefined. */
function wellFormedValue(kind: Kind, text: string): string | number | undefined {
  if (kind.type === "color") return /^#[0-9A-Fa-f]{6}$/.test(text) ? text : undefined;
  if (kind.type === "wallpaperColor") {
    return (PALETTE_TOKENS as readonly string[]).includes(text) || /^#[0-9A-Fa-f]{6}$/.test(text)
      ? text
      : undefined;
  }
  if (kind.type === "number") {
    if (text.trim() === "") return undefined;
    const n = Number(text);
    const ok =
      Number.isFinite(n) && n >= kind.min && n <= kind.max && (!kind.integer || Number.isInteger(n));
    return ok ? n : undefined;
  }
  return text;
}

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const INPUT =
  "min-h-(--clay-target) min-w-0 flex-1 rounded-control border border-border bg-field px-3 font-mono text-[0.875rem] text-ink disabled:text-muted";

function initialValues(genome: VisualGenome, genes: readonly GenePath[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const gene of genes) values[gene] = String(geneValue(genome, gene));
  return values;
}

/** The Gene_Editor: one row per gene of a tile, with Apply and a lock toggle each. */
export function GeneEditor({ t, locale, genome, tile, host, onDraft, onClose }: GeneEditorProps) {
  const genes = GENE_TILES.find((entry) => entry.id === tile)?.genes ?? [];
  const [values, setValues] = useState(() => initialValues(genome, genes));
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Wallpaper color genes where "Custom color" was picked and no hex has been applied yet. */
  const [customGenes, setCustomGenes] = useState<Record<string, boolean>>({});

  // A new tile or a changed look starts the inputs again from the current genes.
  useEffect(() => {
    setValues(initialValues(genome, genes));
    setErrors({});
    setCustomGenes({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genome.id, tile]);

  useEffect(() => {
    const changes: GeneChange[] = [];
    for (const gene of genes) {
      if (isLockedGene(gene, genome.locked)) continue;
      const text = values[gene];
      if (text === undefined || text === String(geneValue(genome, gene))) continue;
      const value = wellFormedValue(kindOf(gene), text);
      if (value !== undefined) changes.push({ path: gene, value });
    }
    onDraft(changes.length > 0 ? applyGeneChanges(genome, changes) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, genome, tile]);

  useEffect(() => () => onDraft(null), [onDraft]);

  function apply(gene: GenePath): void {
    const kind = kindOf(gene);
    const text = values[gene] ?? "";
    // A number that does not parse goes on as text, so the gate refuses it as `invalid`.
    const value = kind.type === "number" && text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : text;
    const result = host.editGene({ path: gene, value }, labelOf(gene, t));
    setErrors((prev) => {
      const next = { ...prev };
      if (result.kind === "accepted") delete next[gene];
      else if (result.reason.kind === "invalid" || result.reason.kind === "bounds") {
        next[gene] = allowedForm(kind, t, locale);
      } else next[gene] = rejectionSentence(result.reason, t, locale);
      return next;
    });
  }

  const title = t("visual.editor.title", {
    tile: t(`visual.gene.${tile.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()}`),
  });

  return (
    <section
      aria-label={title}
      data-testid="gene-editor"
      className="flex flex-col gap-3 rounded-control border border-border bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-ui text-[0.9375rem] font-semibold text-ink">
          {title}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className={`min-h-(--clay-target) cursor-pointer rounded-control border border-border bg-surface px-4 font-ui text-[0.875rem] text-ink ${FOCUS}`}
        >
          {t("visual.editor.close")}
        </button>
      </div>
      {genes.map((gene) => {
        const kind = kindOf(gene);
        const label = labelOf(gene, t);
        const locked = isLockedGene(gene, genome.locked);
        const id = `gene-${gene.replace(".", "-")}`;
        const error = errors[gene];
        const text = values[gene] ?? "";
        const set = (next: string): void => setValues((prev) => ({ ...prev, [gene]: next }));
        return (
          <div key={gene} data-testid={`gene-row-${gene}`} className="flex flex-col gap-1">
            <label htmlFor={id} className="font-ui text-[0.8125rem] text-muted">
              {label}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {kind.type === "color" ? (
                <input
                  id={id}
                  type="text"
                  value={text}
                  disabled={locked}
                  spellCheck={false}
                  maxLength={7}
                  aria-label={t("visual.editor.input", { gene: label })}
                  aria-invalid={error ? true : undefined}
                  onChange={(e) => set(e.target.value)}
                  className={`${INPUT} ${FOCUS}`}
                />
              ) : null}
              {kind.type === "wallpaperColor" ? (
                <>
                  <select
                    id={id}
                    value={customGenes[gene] || !(PALETTE_TOKENS as readonly string[]).includes(text) ? CUSTOM : text}
                    disabled={locked}
                    aria-label={t("visual.editor.input", { gene: label })}
                    onChange={(e) => {
                      const next = e.target.value;
                      if (next === CUSTOM) {
                        setCustomGenes((prev) => ({ ...prev, [gene]: true }));
                        const token = (PALETTE_TOKENS as readonly string[]).includes(text) ? text : null;
                        if (token) set(genome.colors[token as keyof VisualGenome["colors"]]);
                      } else {
                        setCustomGenes((prev) => ({ ...prev, [gene]: false }));
                        set(next);
                      }
                    }}
                    className={`${INPUT} ${FOCUS}`}
                  >
                    {PALETTE_TOKENS.map((token) => (
                      <option key={token} value={token}>
                        {t(`visual.gene.${kebabCase(token)}`)}
                      </option>
                    ))}
                    <option value={CUSTOM}>{t("visual.wallpaper.color.custom")}</option>
                  </select>
                  {customGenes[gene] || !(PALETTE_TOKENS as readonly string[]).includes(text) ? (
                    <input
                      type="text"
                      value={text}
                      disabled={locked}
                      spellCheck={false}
                      maxLength={7}
                      aria-label={t("visual.editor.input", { gene: label })}
                      aria-invalid={error ? true : undefined}
                      onChange={(e) => set(e.target.value)}
                      className={`${INPUT} ${FOCUS}`}
                    />
                  ) : null}
                </>
              ) : null}
              {kind.type === "font" || kind.type === "choice" ? (
                <select
                  id={id}
                  value={text}
                  disabled={locked}
                  aria-label={t("visual.editor.input", { gene: label })}
                  onChange={(e) => set(e.target.value)}
                  className={`${INPUT} ${FOCUS}`}
                >
                  {(kind.type === "font" ? fontOptions(kind.role) : kind.options).map((option) => (
                    <option key={option} value={option}>
                      {kind.type === "choice" && kind.labelPrefix ? t(`${kind.labelPrefix}${option}`) : option}
                    </option>
                  ))}
                </select>
              ) : null}
              {kind.type === "number" ? (
                <input
                  id={id}
                  type="number"
                  value={text}
                  min={kind.min}
                  max={kind.max}
                  step={kind.step}
                  disabled={locked}
                  aria-label={t("visual.editor.input", { gene: label })}
                  aria-invalid={error ? true : undefined}
                  onChange={(e) => set(e.target.value)}
                  className={`${INPUT} ${FOCUS}`}
                />
              ) : null}
              <button
                type="button"
                disabled={locked}
                aria-label={t("visual.editor.apply-gene", { gene: label })}
                onClick={() => apply(gene)}
                className={`min-h-(--clay-target) cursor-pointer rounded-control bg-accent px-4 font-ui text-[0.875rem] text-on-accent disabled:cursor-default disabled:bg-field disabled:text-muted ${FOCUS}`}
              >
                {t("visual.editor.apply")}
              </button>
              <button
                type="button"
                aria-pressed={locked}
                aria-label={t(locked ? "visual.editor.unlock" : "visual.editor.lock", { gene: label })}
                onClick={() => host.setGeneLock(gene, !locked)}
                className={`flex size-11 cursor-pointer items-center justify-center rounded-control border border-border bg-surface text-ink ${FOCUS}`}
              >
                <LockIcon state={locked ? "closed" : "open"} name={t(locked ? "visual.editor.unlock" : "visual.editor.lock", { gene: label })} />
              </button>
            </div>
            {locked ? <p className="font-ui text-[0.8125rem] text-muted">{t("visual.editor.locked")}</p> : null}
            {error ? (
              <p role="alert" className="font-ui text-[0.8125rem] text-ink">
                {error}
              </p>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

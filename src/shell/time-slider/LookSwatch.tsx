import type { CSSProperties } from "react";
import { toCssVariables, type VisualGenome } from "../../core/visual";

export interface LookSwatchProps {
  genome: VisualGenome;
  /** Accessible name, for example "Dusk". */
  label: string;
}

/**
 * The Look_Swatch: a small preview of one Visual_Generation (Requirement 13.8). Its CSS
 * variables are set on the swatch element only (the Live_Preview technique), so `:root`
 * and the live theme are never touched. It holds no control, so `inert` keeps it out of focus.
 */
export function LookSwatch({ genome, label }: LookSwatchProps) {
  const style = toCssVariables(genome) as CSSProperties;
  return (
    <div
      data-clay-theme-scope=""
      data-testid="look-swatch"
      role="img"
      aria-label={label}
      inert
      style={style}
      className="flex h-11 w-20 shrink-0 items-center gap-2 overflow-hidden rounded-control border border-border bg-ground px-2 text-ink"
    >
      <span className="flex h-7 flex-1 items-center justify-center rounded-control border border-border bg-surface font-display text-[1.0625rem] leading-none">
        Aa
      </span>
      <span className="size-3 rounded-full bg-accent" />
    </div>
  );
}

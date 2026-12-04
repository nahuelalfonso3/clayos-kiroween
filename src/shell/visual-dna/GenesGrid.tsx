import type { CSSProperties } from "react";
import type { GeneTileId } from "../../core/visual";
import type { Translator } from "../../i18n/translate";
import type { GeneTileModel, LockState } from "./visual-dna-model";

export interface GenesGridProps {
  t: Translator;
  tiles: readonly GeneTileModel[];
  openTile: GeneTileId | null;
  onOpen: (id: GeneTileId) => void;
}

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** A padlock, closed, half open or open, in 1.8px strokes. */
export function LockIcon({ state, name }: { state: LockState; name: string }) {
  return (
    <svg
      role="img"
      aria-label={name}
      data-lock={state}
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      <rect x="5" y="11" width="14" height="9" rx="2" />
      {state === "closed" ? <path d="M8 11V8a4 4 0 0 1 8 0v3" /> : null}
      {state === "partial" ? <path d="M8 11V8a4 4 0 0 1 7.5-2" /> : null}
      {state === "open" ? <path d="M8 11V8a4 4 0 0 1 7-2.6" /> : null}
    </svg>
  );
}

/** The Genes_Grid: one tile per color gene, then Type, Corners and Motion. */
export function GenesGrid({ t, tiles, openTile, onOpen }: GenesGridProps) {
  return (
    <section aria-labelledby="visual-genes-label" className="flex flex-col gap-3">
      <h2 id="visual-genes-label" className="font-mono text-[0.8125rem] tracking-widest text-muted uppercase">
        {t("visual.genes.label")}
      </h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-3">
        {tiles.map((tile) => (
          <li key={tile.id}>
            <button
              type="button"
              data-testid={`gene-tile-${tile.id}`}
              aria-expanded={openTile === tile.id}
              onClick={() => onOpen(tile.id)}
              className={`flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-control border bg-surface p-3 text-left text-ink ${
                openTile === tile.id ? "border-accent" : "border-border"
              } ${FOCUS}`}
            >
              {tile.wallpaperVars ? (
                <span
                  aria-hidden="true"
                  data-testid="wallpaper-swatch"
                  className="size-10 shrink-0 rounded-control border border-border"
                  style={{ ...tile.wallpaperVars, background: "var(--clay-wallpaper)" } as CSSProperties}
                />
              ) : tile.swatch ? (
                <span
                  aria-hidden="true"
                  className="size-10 shrink-0 rounded-control border border-border bg-(--swatch)"
                  style={{ "--swatch": tile.swatch } as CSSProperties}
                />
              ) : null}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-ui text-[0.9375rem] font-semibold">{tile.label}</span>
                <span className="font-mono text-[0.75rem] break-words text-muted">
                  {tile.values.join(" · ")}
                </span>
              </span>
              <span className="shrink-0 text-ink">
                <LockIcon state={tile.lock} name={tile.lockName} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

import type { ReactNode } from "react";
import { ENVIRONMENT_CONFIG } from "../../core/environments";
import type { Translator } from "../../i18n/translate";
import { appMonogram, appTitle } from "../desktop/app-identity";

export interface FirstUpTile {
  readonly id: string;
  readonly species: string;
}

export interface FirstUpRowProps {
  /** Tiles of the Featured_Apps, already in Featured_Apps order. */
  featured: readonly FirstUpTile[];
  /** Number of open Windows; the row shows only when it is 0. */
  windowCount: number;
  t: Translator;
  /** The same handler the Dock uses. */
  onOpenApp: (appId: string) => void;
}

const TILE =
  "flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-(--radius-control) border border-(--clay-color-border) bg-(--clay-color-accent-soft) text-[20px] leading-none text-(--clay-color-ink) font-(family-name:--clay-type-display) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--clay-color-accent)";

/** Up to three launch tiles in the empty Work_Area. */
export function FirstUpRow({ featured, windowCount, t, onOpenApp }: FirstUpRowProps): ReactNode {
  if (windowCount > 0 || featured.length === 0) return null;
  const tiles = featured.slice(0, ENVIRONMENT_CONFIG.firstUpLimit);
  return (
    <section
      aria-label={t("environment.first-up")}
      className="flex flex-col items-center gap-3 pt-10"
    >
      <p className="font-(family-name:--clay-type-mono) text-[12px] uppercase tracking-wider text-(--clay-color-muted)">
        {t("environment.first-up")}
      </p>
      <div className="flex flex-wrap justify-center gap-4">
        {tiles.map((tile) => {
          const title = appTitle(tile.species);
          return (
            <div key={tile.id} className="flex flex-col items-center gap-1">
              <button
                type="button"
                aria-label={t("dock.open-app", { title })}
                onClick={() => onOpenApp(tile.id)}
                className={TILE}
              >
                <span aria-hidden="true">{appMonogram(title)}</span>
              </button>
              <span className="max-w-24 truncate text-[13px] text-(--clay-color-ink)">{title}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

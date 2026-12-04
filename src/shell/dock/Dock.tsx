import type { ReactNode } from "react";
import type { Translator } from "../../i18n/translate";
import type { AccentToken } from "../../core/genome";
import { appMonogram, appTitle } from "../desktop/app-identity";
import { SettingsIcon } from "../settings/SettingsIcon";
import { DnaIcon } from "../visual-dna/DnaIcon";
import { AppTile } from "./AppTile";

export type PlaceholderFeature = "evolution-lab" | "fossil-record" | "visual-dna" | "settings";

export interface DockApp {
  id: string;
  species: string;
  /** The app genome's accent token, if it has one. */
  accent?: AccentToken;
}

export interface DockProps {
  apps: readonly DockApp[];
  openAppIds: ReadonlySet<string>;
  /** Apps whose window is minimized (a subset of `openAppIds`). */
  minimizedAppIds?: ReadonlySet<string>;
  t: Translator;
  onOpenApp: (appId: string) => void;
  onNewApp: () => void;
  onOpenPlaceholder: (feature: PlaceholderFeature) => void;
}

const SVG_PROPS = {
  width: 22,
  height: 22,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  focusable: false,
} as const;

function PlusIcon(): ReactNode {
  return (
    <svg {...SVG_PROPS}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/** A branching tree: the family tree of the Evolution lab. */
function EvolutionIcon(): ReactNode {
  return (
    <svg {...SVG_PROPS}>
      <circle cx="12" cy="5" r="2" />
      <circle cx="6" cy="19" r="2" />
      <circle cx="18" cy="19" r="2" />
      <path d="M12 7v4M12 11c0 2-6 2-6 6M12 11c0 2 6 2 6 6" />
    </svg>
  );
}

/** A spiral shell: the Fossil record. */
function FossilIcon(): ReactNode {
  return (
    <svg {...SVG_PROPS}>
      <path d="M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0M12 11a2.5 2.5 0 0 1 2.5 2.5A4.5 4.5 0 0 1 10 18a6.5 6.5 0 0 1-6.5-6.5A8 8 0 0 1 11.5 3.5 8.5 8.5 0 0 1 20.5 12c0 3-1.5 5.5-3.5 7" />
    </svg>
  );
}

const TILE =
  "flex h-11 w-11 min-h-(--clay-target) min-w-(--clay-target) shrink-0 cursor-pointer items-center justify-center rounded-(--radius-control) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--clay-color-accent)";

/** The Dock: App_Tiles, then New_App_Tile, Evolution_Lab_Tile and Fossil_Record_Tile. */
export function Dock({
  apps,
  openAppIds,
  minimizedAppIds,
  t,
  onOpenApp,
  onNewApp,
  onOpenPlaceholder,
}: DockProps): ReactNode {
  return (
    <nav
      aria-label={t("dock.label")}
      className="pointer-events-none fixed bottom-4 left-0 z-[1000] flex w-full justify-center px-3"
    >
      <div
        className="pointer-events-auto flex max-w-full items-start gap-3 overflow-x-auto rounded-3xl border border-(--clay-color-border) bg-(--clay-surface-translucent) px-3 max-[479px]:gap-[6px] max-[479px]:px-2 pt-2 pb-1 shadow-(--clay-shadow-window) backdrop-blur-md"
      >
        {apps.map((app) => {
          const title = appTitle(app.species);
          const minimized = minimizedAppIds?.has(app.id) ?? false;
          return (
            <AppTile
              key={app.id}
              appId={app.id}
              label={t(minimized ? "dock.open-app.minimized" : "dock.open-app", { title })}
              monogram={appMonogram(title)}
              open={openAppIds.has(app.id)}
              minimized={minimized}
              accent={app.accent}
              onPress={() => onOpenApp(app.id)}
            />
          );
        })}
        <div className="flex shrink-0 flex-col items-center gap-1">
          <button
            type="button"
            aria-label={t("dock.new-app")}
            onClick={onNewApp}
            className={`${TILE} border border-dashed border-(--clay-color-muted) bg-transparent text-(--clay-color-muted)`}
          >
            <PlusIcon />
          </button>
          <span className="h-1 w-1" aria-hidden="true" />
        </div>
        <div className="flex shrink-0 flex-col items-center gap-1">
          <button
            type="button"
            aria-label={t("dock.evolution-lab")}
            onClick={() => onOpenPlaceholder("evolution-lab")}
            className={`${TILE} bg-(--clay-color-ink) text-(--clay-color-surface)`}
          >
            <EvolutionIcon />
          </button>
          <span className="h-1 w-1" aria-hidden="true" />
        </div>
        <div className="flex shrink-0 flex-col items-center gap-1">
          <button
            type="button"
            aria-label={t("dock.fossil-record")}
            data-fossil-record-tile=""
            onClick={() => onOpenPlaceholder("fossil-record")}
            className={`${TILE} bg-(--clay-color-ink) text-(--clay-color-surface)`}
          >
            <FossilIcon />
          </button>
          <span className="h-1 w-1" aria-hidden="true" />
        </div>
        <div className="flex shrink-0 flex-col items-center gap-1">
          <button
            type="button"
            aria-label={t("dock.visual-dna")}
            data-visual-dna-tile=""
            onClick={() => onOpenPlaceholder("visual-dna")}
            className={`${TILE} bg-(--clay-color-ink) text-(--clay-color-surface)`}
          >
            <DnaIcon />
          </button>
          <span className="h-1 w-1" aria-hidden="true" />
        </div>
        <div className="flex shrink-0 flex-col items-center gap-1">
          <button
            type="button"
            aria-label={t("dock.settings")}
            data-settings-tile=""
            onClick={() => onOpenPlaceholder("settings")}
            className={`${TILE} bg-(--clay-color-ink) text-(--clay-color-surface)`}
          >
            <SettingsIcon />
          </button>
          <span className="h-1 w-1" aria-hidden="true" />
        </div>
      </div>
    </nav>
  );
}

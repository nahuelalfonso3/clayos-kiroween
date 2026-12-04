import type { ReactNode } from "react";
import { accentVars, type AccentToken } from "../../core/genome";

export interface AppTileProps {
  /** App_Title, used by the caller to build the accessible name. */
  label: string;
  monogram: string;
  open: boolean;
  accent?: AccentToken;
  /** The app id; equals the id of its window. */
  appId?: string;
  /** The app has a window that is minimized: the dot becomes a ring. */
  minimized?: boolean;
  onPress: () => void;
}

const TILE =
  "flex h-11 w-11 min-h-(--clay-target) min-w-(--clay-target) shrink-0 cursor-pointer items-center justify-center rounded-(--radius-control) text-[20px] leading-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--clay-color-accent)";

/** One App_Tile: serif monogram, with an accent dot under it while the app has an open window. */
export function AppTile({
  label,
  monogram,
  open,
  accent,
  appId,
  minimized = false,
  onPress,
}: AppTileProps): ReactNode {
  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <button
        type="button"
        aria-label={label}
        onClick={onPress}
        data-accent={accent}
        data-app-tile-id={appId}
        data-minimized={minimized ? "true" : undefined}
        style={accent ? { background: accentVars(accent).soft, borderColor: accentVars(accent).strong } : undefined}
        className={`${TILE} border border-(--clay-color-border) bg-(--clay-color-accent-soft) text-(--clay-color-ink) font-(family-name:--clay-type-display)`}
      >
        <span aria-hidden="true">{monogram}</span>
      </button>
      <span
        data-testid="open-dot"
        aria-hidden="true"
        className={`h-1 w-1 rounded-full ${
          minimized
            ? "border border-(--clay-color-accent) bg-transparent"
            : open
              ? "bg-(--clay-color-accent)"
              : "bg-transparent"
        }`}
        data-ring={minimized ? "true" : undefined}
        data-open={open ? "true" : "false"}
      />
    </div>
  );
}

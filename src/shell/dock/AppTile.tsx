import type { ReactNode } from "react";
import { accentVars, type AccentToken } from "../../core/genome";

export interface AppTileProps {
  /** App_Title, used by the caller to build the accessible name. */
  label: string;
  monogram: string;
  open: boolean;
  accent?: AccentToken;
  onPress: () => void;
}

const TILE =
  "flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-(--radius-control) text-[20px] leading-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--clay-color-accent)";

/** One App_Tile: serif monogram, with an accent dot under it while the app has an open window. */
export function AppTile({ label, monogram, open, accent, onPress }: AppTileProps): ReactNode {
  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <button
        type="button"
        aria-label={label}
        onClick={onPress}
        data-accent={accent}
        style={accent ? { background: accentVars(accent).soft, borderColor: accentVars(accent).strong } : undefined}
        className={`${TILE} border border-(--clay-color-border) bg-(--clay-color-accent-soft) text-(--clay-color-ink) font-(family-name:--clay-type-display)`}
      >
        <span aria-hidden="true">{monogram}</span>
      </button>
      <span
        data-testid="open-dot"
        aria-hidden="true"
        className={`h-1 w-1 rounded-full ${open ? "bg-(--clay-color-accent)" : "bg-transparent"}`}
        data-open={open ? "true" : "false"}
      />
    </div>
  );
}

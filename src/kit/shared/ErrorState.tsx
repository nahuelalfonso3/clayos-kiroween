import type { ReactElement } from "react";
import type { KitPieceProps } from "../types";
import { Icon } from "./Icon";

export interface ErrorStateProps {
  readonly t: KitPieceProps["t"];
  readonly retry: () => void;
  readonly minHeight?: number;
}

/** One catalog sentence and a retry button. */
export function ErrorState({ t, retry, minHeight }: ErrorStateProps): ReactElement {
  return (
    <div
      role="alert"
      className="flex flex-col items-start justify-center gap-3 rounded-control bg-field p-4"
      style={minHeight === undefined ? undefined : { minHeight }}
    >
      <p className="text-sm text-ink">{t("kit.error.generic")}</p>
      <button
        type="button"
        onClick={retry}
        className="inline-flex items-center gap-2 rounded-control border border-border bg-surface px-3 text-sm text-ink min-h-(--clay-target)"
      >
        <Icon name="refresh" size={16} />
        {t("kit.retry")}
      </button>
    </div>
  );
}

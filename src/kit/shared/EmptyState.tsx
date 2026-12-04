import type { ReactElement } from "react";

export interface EmptyStateProps {
  /** One line on what will appear here. */
  readonly message: string;
  /** The one action; omitted when the piece has none to offer. */
  readonly action?: { readonly label: string; readonly onPress: () => void };
  readonly minHeight?: number;
}

export function EmptyState({ message, action, minHeight }: EmptyStateProps): ReactElement {
  return (
    <div
      className="flex flex-col items-start justify-center gap-3 rounded-control bg-field p-4"
      style={minHeight === undefined ? undefined : { minHeight }}
    >
      <p className="text-sm text-muted">{message}</p>
      {action ? (
        <button
          type="button"
          onClick={action.onPress}
          className="rounded-control border border-border bg-surface px-3 text-sm text-ink min-h-(--clay-target)"
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

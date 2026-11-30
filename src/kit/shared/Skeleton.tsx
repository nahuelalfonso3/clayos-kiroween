import type { ReactElement } from "react";

export interface SkeletonProps {
  /** The piece's minimum ready height in px, so the layout does not jump. */
  readonly minHeight: number;
  /** Number of placeholder rows drawn inside. */
  readonly rows?: number;
  readonly label: string;
}

/** A skeleton in the piece's shape: soft bars, never a spinner alone. */
export function Skeleton({ minHeight, rows = 3, label }: SkeletonProps): ReactElement {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="flex flex-col justify-center gap-3 rounded-control bg-field p-4"
      style={{ minHeight }}
    >
      {Array.from({ length: rows }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="block h-3 animate-pulse rounded-control bg-border"
          style={{ width: `${100 - (i % 3) * 15}%` }}
        />
      ))}
    </div>
  );
}

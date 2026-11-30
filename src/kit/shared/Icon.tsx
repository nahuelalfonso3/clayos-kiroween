import type { ReactElement } from "react";

export type IconName = "search" | "x" | "undo" | "check" | "play" | "pause" | "skip" | "plus" | "refresh";

/** Path data on a 24x24 grid. Stroke only, no fills. */
const PATHS: Readonly<Record<IconName, readonly string[]>> = {
  search: ["M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14Z", "M20 20l-4-4"],
  x: ["M6 6l12 12", "M18 6L6 18"],
  undo: ["M9 14L4 9l5-5", "M4 9h10a6 6 0 0 1 0 12h-3"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  play: ["M8 5l11 7-11 7Z"],
  pause: ["M8 5v14", "M16 5v14"],
  skip: ["M5 5l9 7-9 7Z", "M19 5v14"],
  plus: ["M12 5v14", "M5 12h14"],
  refresh: ["M20 11a8 8 0 0 0-14.5-4", "M4 4v4h4", "M4 13a8 8 0 0 0 14.5 4", "M20 20v-4h-4"],
};

export interface IconProps {
  readonly name: IconName;
  readonly size?: number;
}

/** Inline stroke SVG at 1.8px, colored by the surrounding text color. */
export function Icon({ name, size = 18 }: IconProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

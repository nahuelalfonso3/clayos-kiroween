export interface DnaIconProps {
  size?: number;
}

/** A double helix in 1.8px strokes; it takes its color from the surrounding text. */
export function DnaIcon({ size = 22 }: DnaIconProps) {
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
      <path d="M7 3c0 6 10 6 10 12s-10 6-10 6" />
      <path d="M17 3c0 6-10 6-10 12s10 6 10 6" />
      <path d="M8.5 7.5h7M8.5 16.5h7" />
    </svg>
  );
}

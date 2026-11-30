import { forwardRef } from "react";
import { MITOSIS_CELL_RADIUS, MITOSIS_VIEWBOX } from "../motion/motion";

/**
 * The absolutely positioned SVG over the App_Window outline that `animateMitosis` drives
 * (Requirements 12.5, 12.6). Two rounded rects start overlapped and a waist narrows between them.
 */
export const MitosisOverlay = forwardRef<SVGSVGElement>(function MitosisOverlay(_props, ref) {
  const { width, height } = MITOSIS_VIEWBOX;
  return (
    <svg
      ref={ref}
      data-testid="mitosis-overlay"
      aria-hidden="true"
      focusable="false"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
    >
      <rect
        data-cell="incumbent"
        x={0}
        y={1}
        width={width}
        height={height - 2}
        rx={MITOSIS_CELL_RADIUS}
        fill="none"
        stroke="var(--clay-color-border)"
        strokeWidth={1.8}
        vectorEffect="non-scaling-stroke"
      />
      <rect
        data-cell="candidate"
        x={0}
        y={1}
        width={width}
        height={height - 2}
        rx={MITOSIS_CELL_RADIUS}
        fill="none"
        stroke="var(--clay-color-accent)"
        strokeWidth={1.8}
        vectorEffect="non-scaling-stroke"
      />
      <rect
        data-waist=""
        x={(width - 60) / 2}
        y={height / 2 - 2}
        width={60}
        height={4}
        fill="var(--clay-color-accent)"
      />
    </svg>
  );
});

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { accentVars, type AccentToken } from "../../core/genome";
import type { Translator } from "../../i18n/translate";
import { animateIconAppear, currentMotionDurationMs } from "../motion/motion";
import { isDoublePress, type PressSample } from "./double-press";
import { appMonogram } from "./app-identity";
import { cellAt, cellOrigin, ICON_CELL, type IconCell, type IconGrid } from "./icon-layout";

/** Pointer travel (px) before a press becomes a drag. */
export const DRAG_THRESHOLD_PX = 6;

export interface DesktopIconProps {
  species: string;
  /** App_Title shown under the tile. */
  title: string;
  cell: IconCell;
  grid: IconGrid;
  accent?: AccentToken;
  featured?: boolean;
  selected: boolean;
  /** Only one icon is in the Tab order. */
  tabbable: boolean;
  /** Plays the appear animation on mount (an icon born after the desktop was shown). */
  appear?: boolean;
  t: Translator;
  onSelect: (species: string) => void;
  onOpen: (species: string) => void;
  /** `point` is in icon-layer coordinates. */
  onDrop: (species: string, point: { x: number; y: number }) => void;
  /** The cell the drag would drop on, or `null` when no drag is running. */
  onDragTarget: (cell: IconCell | null) => void;
}

interface Press {
  pointerId: number;
  pointerType: string;
  x: number;
  y: number;
  dragging: boolean;
}

/** One Desktop_Icon: a button the size of its cell, with a 56px tile and a title pill. */
export function DesktopIcon({
  species,
  title,
  cell,
  grid,
  accent,
  featured,
  selected,
  tabbable,
  appear,
  t,
  onSelect,
  onOpen,
  onDrop,
  onDragTarget,
}: DesktopIconProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const press = useRef<Press | null>(null);
  const lastUp = useRef<PressSample | null>(null);
  const [offset, setOffset] = useState<{ x: number; y: number } | null>(null);
  const origin = cellOrigin(cell);

  useLayoutEffect(() => {
    if (appear && ref.current) animateIconAppear(ref.current, currentMotionDurationMs());
    // Plays once, when the icon mounts.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const end = (): void => {
    press.current = null;
    setOffset(null);
    onDragTarget(null);
  };

  const pointOf = (dx: number, dy: number): { x: number; y: number } => ({
    x: origin.left + ICON_CELL.width / 2 + dx,
    y: origin.top + ICON_CELL.height / 2 + dy,
  });

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    press.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      x: event.clientX,
      y: event.clientY,
      dragging: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const p = press.current;
    if (!p || p.pointerId !== event.pointerId) return;
    const dx = event.clientX - p.x;
    const dy = event.clientY - p.y;
    if (!p.dragging && Math.hypot(dx, dy) <= DRAG_THRESHOLD_PX) return;
    p.dragging = true;
    setOffset({ x: dx, y: dy });
    onDragTarget(cellAt(pointOf(dx, dy), grid));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const p = press.current;
    if (!p || p.pointerId !== event.pointerId) return;
    const dx = event.clientX - p.x;
    const dy = event.clientY - p.y;
    const wasDrag = p.dragging;
    end();
    if (wasDrag) {
      onDrop(species, pointOf(dx, dy));
      lastUp.current = null;
      return;
    }
    if (p.pointerType === "touch") {
      onSelect(species);
      onOpen(species);
      lastUp.current = null;
      return;
    }
    onSelect(species);
    const sample: PressSample = {
      target: event.currentTarget,
      clientX: event.clientX,
      clientY: event.clientY,
      timeStamp: event.timeStamp,
    };
    if (isDoublePress(lastUp.current, sample)) {
      lastUp.current = null;
      onOpen(species);
    } else {
      lastUp.current = sample;
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      onSelect(species);
      onOpen(species);
    }
  };

  const colors = accent ? accentVars(accent) : null;
  return (
    <button
      ref={ref}
      type="button"
      data-icon-species={species}
      aria-pressed={selected}
      aria-label={t(featured ? "desktop.icon.featured" : "desktop.icon", { title })}
      tabIndex={tabbable ? 0 : -1}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={onKeyDown}
      onClick={(event) => event.preventDefault()}
      style={{
        left: origin.left,
        top: origin.top,
        width: ICON_CELL.width,
        height: ICON_CELL.height,
        touchAction: "none",
        transform: offset ? `translate(${offset.x}px, ${offset.y}px)` : undefined,
        zIndex: offset ? 1 : undefined,
      }}
      className="absolute flex cursor-pointer flex-col items-center gap-1 rounded-control p-1 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span
        aria-hidden="true"
        data-accent={accent}
        style={{
          background: colors ? colors.soft : "var(--clay-color-accent-soft)",
          borderColor: colors ? colors.strong : "var(--clay-color-border)",
          boxShadow: selected ? "0 0 0 3px var(--clay-color-accent-soft), 0 0 0 4px var(--clay-color-accent)" : undefined,
        }}
        className="relative flex size-14 min-h-(--clay-target) min-w-(--clay-target) shrink-0 items-center justify-center rounded-window border font-display text-[22px] leading-none text-ink"
      >
        {appMonogram(title)}
        {featured ? (
          <span
            data-testid="featured-dot"
            className="absolute -top-1 -right-1 size-2.5 rounded-full border border-surface bg-life"
          />
        ) : null}
      </span>
      <span
        aria-hidden="true"
        style={{ background: "var(--clay-wallpaper-plate, var(--clay-surface-translucent))" }}
        className="line-clamp-2 max-w-full rounded-full px-2 py-0.5 text-center font-ui text-[0.8125rem] leading-4 text-ink"
      >
        {title}
      </span>
    </button>
  );
}

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { AccentToken } from "../../core/genome";
import type { Translator } from "../../i18n/translate";
import { DesktopIcon } from "./DesktopIcon";
import { cellOrigin, iconInDirection, ICON_CELL, ICON_PAD, type IconCell, type IconGrid } from "./icon-layout";

export interface DesktopIconInfo {
  species: string;
  title: string;
  accent?: AccentToken;
  featured?: boolean;
}

export interface DesktopIconsProps {
  icons: readonly DesktopIconInfo[];
  displayed: ReadonlyMap<string, IconCell>;
  grid: IconGrid;
  selected: string | null;
  t: Translator;
  onSelect: (species: string | null) => void;
  onOpen: (species: string) => void;
  onDrop: (species: string, point: { x: number; y: number }) => void;
}

const ARROWS: Record<string, "up" | "down" | "left" | "right"> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

/** The icon layer: drawn before the windows, scrolls when the grid has more rows than fit. */
export function DesktopIcons({ icons, displayed, grid, selected, t, onSelect, onOpen, onDrop }: DesktopIconsProps) {
  const layer = useRef<HTMLDivElement>(null);
  const [dragTarget, setDragTarget] = useState<IconCell | null>(null);
  // Icons present at first render do not animate; later arrivals do.
  const initial = useRef<Set<string> | null>(null);
  if (initial.current === null) initial.current = new Set(icons.map((i) => i.species));
  const first = icons.find((i) => displayed.has(i.species));
  const tabStop = selected !== null && displayed.has(selected) ? selected : first?.species;

  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  useEffect(() => {
    if (pendingFocus === null) return;
    layer.current?.querySelector<HTMLElement>(`[data-icon-species="${CSS.escape(pendingFocus)}"]`)?.focus();
    setPendingFocus(null);
  }, [pendingFocus]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      onSelect(null);
      return;
    }
    const dir = ARROWS[event.key];
    const current = (event.target as HTMLElement).closest<HTMLElement>("[data-icon-species]")?.dataset.iconSpecies;
    if (!dir || !current) return;
    event.preventDefault();
    const next = iconInDirection(displayed, current, dir);
    onSelect(next);
    setPendingFocus(next);
  };

  const height = ICON_PAD * 2 + grid.rows * ICON_CELL.height;
  const target = dragTarget ? cellOrigin(dragTarget) : null;
  return (
    <div
      ref={layer}
      role="group"
      aria-label={t("desktop.icons")}
      data-desktop-icons=""
      onKeyDown={onKeyDown}
      className="absolute inset-0 overflow-x-hidden overflow-y-auto"
    >
      <div className="relative w-full" style={{ height }}>
        {target ? (
          <div
            aria-hidden="true"
            data-drop-target=""
            style={{ left: target.left, top: target.top, width: ICON_CELL.width, height: ICON_CELL.height }}
            className="pointer-events-none absolute rounded-control border-2 border-accent"
          />
        ) : null}
        {icons.map((icon) => {
          const cell = displayed.get(icon.species);
          if (!cell) return null;
          return (
            <DesktopIcon
              key={icon.species}
              species={icon.species}
              title={icon.title}
              cell={cell}
              grid={grid}
              accent={icon.accent}
              featured={icon.featured}
              selected={selected === icon.species}
              tabbable={tabStop === icon.species}
              appear={!initial.current!.has(icon.species)}
              t={t}
              onSelect={onSelect}
              onOpen={onOpen}
              onDrop={onDrop}
              onDragTarget={setDragTarget}
            />
          );
        })}
      </div>
    </div>
  );
}

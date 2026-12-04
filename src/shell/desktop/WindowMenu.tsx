import { useEffect, useId, useRef, useState } from "react";
import type { FitnessMode } from "../../core/evolution/types";
import type { Translator } from "../../i18n/translate";

export interface WindowMenuProps {
  /** App_Title, used in the accessible name. */
  title: string;
  /** The window's species. The Focused / Free items are drawn only when it is given. */
  species?: string;
  /** The App_Mode_Override of the species, or null when it follows the system. */
  override?: FitnessMode | null;
  t: Translator;
  /** Requirements 13.3, 13.4. `null` removes the override. */
  onPick?: (species: string, mode: FitnessMode | null) => void;
  /** Drawn as the first item when `onToggleMaximize` is given. */
  windowState?: "normal" | "maximized" | "minimized";
  onToggleMaximize?: () => void;
}

const CHOICES: { mode: FitnessMode | null; key: string }[] = [
  { mode: null, key: "window.mode.follow" },
  { mode: "focused", key: "window.mode.focused" },
  { mode: "free", key: "window.mode.free" },
];

/** Title_Bar action that holds the per-app Focused / Free choice (Requirement 13). */
export function WindowMenu({
  title,
  species,
  override = null,
  t,
  onPick,
  windowState = "normal",
  onToggleMaximize,
}: WindowMenuProps) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const maximized = windowState === "maximized";
  const hasModes = species !== undefined;
  const itemCount = (onToggleMaximize ? 1 : 0) + (hasModes ? CHOICES.length : 0);
  const modeOffset = onToggleMaximize ? 1 : 0;

  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const current = hasModes ? CHOICES.findIndex((c) => c.mode === override) : -1;
    itemRefs.current[current < 0 ? 0 : current + modeOffset]?.focus();
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target)) return;
      if (itemRefs.current.some((el) => el?.contains(target))) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, override, hasModes, modeOffset]);

  const move = (from: number, delta: number) => {
    const next = (from + delta + itemCount) % itemCount;
    itemRefs.current[next]?.focus();
  };

  return (
    <span className="relative flex shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-label={t("window.menu", { title })}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-control text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="currentColor">
          <circle cx="3" cy="8" r="1.4" />
          <circle cx="8" cy="8" r="1.4" />
          <circle cx="13" cy="8" r="1.4" />
        </svg>
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={t("window.menu", { title })}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close(true);
            }
          }}
          className="absolute right-0 top-full z-50 mt-1 flex min-w-44 flex-col rounded-control border border-border bg-surface p-1 shadow-(--clay-shadow-window)"
        >
          {onToggleMaximize ? (
            <button
              ref={(el) => {
                itemRefs.current[0] = el;
              }}
              type="button"
              role="menuitem"
              tabIndex={hasModes ? -1 : 0}
              onClick={() => {
                onToggleMaximize();
                close(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  move(0, 1);
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  move(0, -1);
                }
              }}
              className="flex min-h-11 min-h-(--clay-target) cursor-pointer items-center gap-2 rounded-control px-3 text-left text-[0.875rem] text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
            >
              <span className="size-4 shrink-0" aria-hidden="true" />
              <span>{t(maximized ? "window.restore-size" : "window.maximize")}</span>
            </button>
          ) : null}
          {(hasModes ? CHOICES : []).map((choice, choiceIndex) => {
            const index = choiceIndex + modeOffset;
            const checked = choice.mode === override;
            return (
              <button
                key={choice.key}
                ref={(el) => {
                  itemRefs.current[index] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                onClick={() => {
                  if (species !== undefined) onPick?.(species, choice.mode);
                  close(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    move(index, 1);
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    move(index, -1);
                  }
                }}
                className="flex min-h-11 min-h-(--clay-target) cursor-pointer items-center gap-2 rounded-control px-3 text-left text-[0.875rem] text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  className={`size-4 shrink-0 text-accent ${checked ? "" : "invisible"}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 8.5l3.2 3L13 4.5" />
                </svg>
                <span>{t(choice.key)}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </span>
  );
}

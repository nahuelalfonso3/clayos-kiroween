import { useEffect, useRef, type KeyboardEvent } from "react";
import { ENVIRONMENT_IDS, type EnvironmentId } from "../../core/environments";
import type { Translator } from "../../i18n/translate";

/**
 * Environment_Menu (Requirements 5.3 to 5.6, 20.1, 20.3, 20.4, 20.6): the
 * current Switch_Reason as plain text, one radio item per Environment to pin
 * it and, while pinned, an item to unpin.
 */
export interface EnvironmentMenuProps {
  readonly t: Translator;
  readonly reason: string | null;
  /** The pinned Environment; null while the clock decides. */
  readonly pin: EnvironmentId | null;
  readonly onPin: (env: EnvironmentId) => void;
  readonly onUnpin: () => void;
  /** `returnFocus` is true when focus should go back to the chip (Escape, a pick). */
  readonly onClose: (returnFocus: boolean) => void;
}

export function EnvironmentMenu({ t, reason, pin, onPin, onUnpin, onClose }: EnvironmentMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  const items = (): HTMLButtonElement[] =>
    Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? []);

  useEffect(() => {
    const list = items();
    (list.find((el) => el.getAttribute("aria-checked") === "true") ?? list[0])?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      list[(at + step + list.length) % list.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      list[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      list[list.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose(true);
    } else if (event.key === "Tab") {
      onClose(false);
    }
  };

  const itemClass =
    "flex min-h-(--clay-target) min-w-11 w-full items-center gap-2 rounded-[10px] px-3 text-left font-ui text-[0.875rem] text-ink hover:bg-ground focus-visible:bg-ground";

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={t("environment.menu.label")}
      onKeyDown={onKeyDown}
      className="absolute left-0 top-full z-50 mt-2 w-72 rounded-[14px] border border-border bg-surface p-2 shadow-(--clay-shadow-window)"
    >
      {reason ? <p className="px-3 py-2 font-ui text-[0.8125rem] text-muted">{reason}</p> : null}
      {ENVIRONMENT_IDS.map((id) => (
        <button
          key={id}
          type="button"
          role="menuitemradio"
          aria-checked={pin === id}
          tabIndex={-1}
          className={itemClass}
          onClick={() => {
            onPin(id);
            onClose(true);
          }}
        >
          {t("environment.menu.pin", { name: t(`environment.name.${id}`) })}
        </button>
      ))}
      {pin !== null ? (
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          className={itemClass}
          onClick={() => {
            onUnpin();
            onClose(true);
          }}
        >
          {t("environment.menu.unpin")}
        </button>
      ) : null}
    </div>
  );
}

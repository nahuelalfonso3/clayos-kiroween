import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { Clock } from "../../core/time/clock";
import { useI18n } from "../i18n/I18nProvider";
import { RequestBar } from "../request-bar/RequestBar";
import type { RequestEvent } from "../request-bar/RequestBar";
import type { SpeechAdapter } from "../request-bar/voice-session";
import { askOutcomeText, type Outcome } from "../visual-dna/ask-outcome";
import type { LookHost } from "../visual-dna/look-host";
import {
  launcherResults,
  routeRequest,
  type LauncherApp,
  type LauncherItem,
  type LauncherUnborn,
} from "./launcher-model";

export interface LauncherProps {
  readonly clock: Clock;
  /** Apps in Dock_Order. */
  readonly apps: readonly LauncherApp[];
  /** Unborn species as stored, oldest first (the Evolution lab lists them in this order too). */
  readonly unborn: readonly LauncherUnborn[];
  /** Opens an app window, same as a Dock tile. */
  readonly openApp: (id: string) => void;
  /** Opens the Evolution lab scrolled to the unborn species. */
  readonly openUnborn: () => void;
  /** The existing birth handler. */
  readonly onRequest: (event: RequestEvent) => void;
  readonly lookHost: Pick<LookHost, "ask">;
  readonly onClose: () => void;
  readonly speech?: SpeechAdapter | null;
}

const OPTION_CLASS =
  "flex min-h-11 w-full cursor-pointer items-center rounded-[10px] px-4 text-left font-ui text-[15px] text-ink";

function itemKey(item: LauncherItem): string {
  if (item.kind === "app") return `app-${item.app.id}`;
  if (item.kind === "unborn") return `unborn-${item.unborn.id}`;
  return "grow";
}

/**
 * The Launcher (Requirements 4.2 to 4.5, 4.7, 5.6): a modal overlay around the Request_Bar
 * with matching apps, unborn species and one action under it.
 */
export function Launcher({ clock, apps, unborn, openApp, openUnborn, onRequest, lookHost, onClose, speech }: LauncherProps) {
  const { t, lang, locale } = useI18n();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const [looking, setLooking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [opener] = useState<Element | null>(() =>
    typeof document === "undefined" ? null : document.activeElement,
  );
  const openerRef = useRef(opener);
  const closedRef = useRef(false);

  const items = useMemo(() => launcherResults(query, apps, unborn, lang), [query, apps, unborn, lang]);

  const close = useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    onClose();
    const el = openerRef.current;
    if (el instanceof HTMLElement && el.isConnected) el.focus();
  }, [onClose]);

  // A closing parent may unmount us without calling close(); still give focus back.
  useEffect(
    () => () => {
      if (closedRef.current) return;
      const el = openerRef.current;
      if (el instanceof HTMLElement && el.isConnected) el.focus();
    },
    [],
  );

  const choose = useCallback(
    (item: LauncherItem) => {
      if (item.kind === "app") {
        openApp(item.app.id);
        close();
      } else if (item.kind === "unborn") {
        openUnborn();
        close();
      }
    },
    [openApp, openUnborn, close],
  );

  const handleQuery = useCallback((text: string) => {
    setQuery(text);
    setActive(-1);
    setOutcome(null);
  }, []);

  const handleKeyNav = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (items.length === 0) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + items.length + (i === -1 && step === -1 ? 1 : 0)) % items.length);
      return;
    }
    const item = active >= 0 ? items[active] : undefined;
    // Enter on an app or unborn species opens it; on the action (or nothing) the form submits.
    if (event.key === "Enter" && item && item.kind !== "grow") {
      event.preventDefault();
      choose(item);
    }
  };

  const handleRequest = (event: RequestEvent) => {
    if (routeRequest(event, lang) === "birth") {
      onRequest(event);
      close();
      return;
    }
    setLooking(true);
    setOutcome(null);
    lookHost
      .ask(event.text)
      .then((result) => {
        setLooking(false);
        if (result.kind === "born") close();
        else setOutcome(askOutcomeText(result, t, locale()));
      })
      .catch(() => {
        setLooking(false);
        setOutcome(askOutcomeText({ kind: "error", code: "failed" }, t, locale()));
      });
  };

  const hasList = items.length > 0;
  const firstUnborn = items.findIndex((i) => i.kind === "unborn");
  const firstApp = items.findIndex((i) => i.kind === "app");

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-[color-mix(in_srgb,var(--clay-color-ink)_24%,transparent)] pt-[20vh] max-[639px]:items-end max-[639px]:pt-0"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("launcher.label")}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
        }}
        className="flex w-[min(640px,100vw)] flex-col gap-2 font-ui text-ink max-[639px]:w-full max-[639px]:rounded-t-[18px] max-[639px]:border-t max-[639px]:border-border max-[639px]:bg-ground max-[639px]:px-4 max-[639px]:pt-4 max-[639px]:pb-[calc(16px+env(safe-area-inset-bottom))]"
      >
        <RequestBar
          clock={clock}
          onRequest={handleRequest}
          autoFocus
          onQueryChange={handleQuery}
          onKeyNav={handleKeyNav}
          {...(speech !== undefined ? { speech } : {})}
        />
        {looking ? (
          <p role="status" className="rounded-[14px] bg-surface px-4 py-3 text-[14px] text-muted">
            {t("launcher.looking")}
          </p>
        ) : null}
        {outcome ? (
          <div role="alert" className="flex flex-col gap-1 rounded-[14px] border border-border bg-surface px-4 py-3">
            <p className="text-[15px] text-ink">{outcome.title}</p>
            <p className="text-[14px] text-muted">{outcome.reason}</p>
          </div>
        ) : null}
        {hasList ? (
          <ul
            role="listbox"
            id="launcher-results"
            aria-label={t("launcher.results")}
            aria-activedescendant={active >= 0 && items[active] ? `launcher-opt-${itemKey(items[active])}` : undefined}
            className="flex flex-col gap-1 rounded-[14px] border border-border bg-surface p-2 shadow-(--clay-shadow-window)"
          >
            {items.map((item, index) => {
              const key = itemKey(item);
              const selected = index === active;
              const label =
                item.kind === "app"
                  ? item.app.title
                  : item.kind === "unborn"
                    ? t("launcher.unborn", { request: item.unborn.request })
                    : t(item.route === "look" ? "launcher.look" : "launcher.grow", { text: item.text });
              return (
                <li key={key} role="presentation" className="flex flex-col">
                  {index === firstUnborn && firstApp !== -1 ? (
                    <div role="separator" className="mx-2 my-1 h-px bg-border" />
                  ) : null}
                  <div
                    id={`launcher-opt-${key}`}
                    role="option"
                    aria-selected={selected}
                    tabIndex={-1}
                    onPointerEnter={() => setActive(index)}
                    onClick={() => {
                      if (item.kind === "grow") {
                        handleRequest({ text: item.text, source: "typed", at: clock.now() });
                      } else {
                        choose(item);
                      }
                    }}
                    className={`${OPTION_CLASS} ${selected ? "bg-accent-soft" : ""} ${item.kind === "unborn" ? "text-muted italic" : ""}`}
                  >
                    <span className="min-w-0 truncate">{label}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

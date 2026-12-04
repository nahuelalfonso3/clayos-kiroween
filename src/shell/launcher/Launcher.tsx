import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { Clock } from "../../core/time/clock";
import { useI18n } from "../i18n/I18nProvider";
import { RequestBar, suggestionKeys, suggestionRequestText } from "../request-bar/RequestBar";
import { appMonogram } from "../desktop/app-identity";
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
  "flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-control px-3 text-left font-ui text-[15px] text-ink";
const SECTION_CLASS =
  "px-3 pt-2 pb-1 font-mono text-[12px] uppercase tracking-[0.06em] text-muted";
const BADGE_CLASS = "grid size-7 shrink-0 place-items-center rounded-control text-[13px]";
const MAX_EMPTY_APPS = 6;

type Row =
  | { readonly kind: "suggestion"; readonly key: string; readonly label: string; readonly text: string }
  | LauncherItem;

type Section = "suggestions" | "apps" | "unborn" | null;

function rowKey(row: Row): string {
  return row.kind === "suggestion" ? `suggestion-${row.key}` : itemKey(row);
}

function rowSection(row: Row): Section {
  if (row.kind === "suggestion") return "suggestions";
  if (row.kind === "app") return "apps";
  if (row.kind === "unborn") return "unborn";
  return null;
}

function Icon({ children }: { readonly children: React.ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

const SeedIcon = () => (
  <Icon>
    <path d="M12 21c-4-3-6-6-6-10a6 6 0 0 1 12 0c0 4-2 7-6 10Z" />
    <path d="M12 8v6" />
  </Icon>
);
const PaletteIcon = () => (
  <Icon>
    <path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.8-.4-1.2-.3-.4-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H17a4 4 0 0 0 4-4c0-4.4-4-8.4-9-8.4Z" />
    <circle cx="7.5" cy="11" r="1" />
    <circle cx="10" cy="7" r="1" />
    <circle cx="15" cy="7" r="1" />
  </Icon>
);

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
  const [pending, setPending] = useState<{ text: string; route: "birth" | "look" } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [shown, setShown] = useState(false);
  const [opener] = useState<Element | null>(() =>
    typeof document === "undefined" ? null : document.activeElement,
  );
  const openerRef = useRef(opener);
  const closedRef = useRef(false);

  const items = useMemo(() => launcherResults(query, apps, unborn, lang), [query, apps, unborn, lang]);

  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const rows = useMemo<Row[]>(() => {
    if (query.trim() !== "") return items;
    const suggestions: Row[] = suggestionKeys().map((key) => {
      const label = t(key as Parameters<typeof t>[0]);
      return { kind: "suggestion", key, label, text: suggestionRequestText(key, label) };
    });
    const appRows: Row[] = apps.slice(0, MAX_EMPTY_APPS).map((app) => ({ kind: "app", app }));
    return [...suggestions, ...appRows];
  }, [query, items, apps, t]);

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

  const activate = (row: Row) => {
    if (row.kind === "suggestion") handleRequest({ text: row.text, source: "suggestion", at: clock.now() });
    else if (row.kind === "grow") handleRequest({ text: row.text, source: "typed", at: clock.now() });
    else choose(row);
  };

  const handleKeyNav = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (rows.length === 0) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + rows.length + (i === -1 && step === -1 ? 1 : 0)) % rows.length);
      return;
    }
    const row = active >= 0 ? rows[active] : undefined;
    // Enter on a row activates it; on the action (or nothing) the form submits.
    if (event.key === "Enter" && row && row.kind !== "grow") {
      event.preventDefault();
      activate(row);
    }
  };

  const handleRequest = (event: RequestEvent) => {
    if (routeRequest(event, lang) === "birth") {
      setPending({ text: event.text, route: "birth" });
      onRequest(event);
      close();
      return;
    }
    setPending({ text: event.text, route: "look" });
    setLooking(true);
    setOutcome(null);
    lookHost
      .ask(event.text)
      .then((result) => {
        setLooking(false);
        setPending(null);
        if (result.kind === "born") close();
        else setOutcome(askOutcomeText(result, t, locale()));
      })
      .catch(() => {
        setLooking(false);
        setPending(null);
        setOutcome(askOutcomeText({ kind: "error", code: "failed" }, t, locale()));
      });
  };

  const hasList = rows.length > 0 && pending === null;
  const kbd = "rounded-[4px] border border-border px-1";

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className={`fixed inset-0 z-[20000] flex items-start justify-center bg-[color-mix(in_srgb,var(--clay-color-ink)_32%,transparent)] pt-[18vh] backdrop-blur-sm transition-opacity duration-[160ms] max-[639px]:items-end max-[639px]:pt-0 ${shown ? "opacity-100" : "opacity-0"}`}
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
        className={`flex w-[min(640px,calc(100vw-32px))] flex-col overflow-hidden rounded-window border border-border bg-surface font-ui text-ink shadow-(--clay-shadow-window) transition-[opacity,transform] duration-[160ms] motion-reduce:scale-100 max-[639px]:w-full max-[639px]:rounded-b-none max-[639px]:pb-[env(safe-area-inset-bottom)] ${shown ? "scale-100 opacity-100" : "scale-[0.98] opacity-0"}`}
      >
        <RequestBar
          variant="launcher"
          clock={clock}
          onRequest={handleRequest}
          autoFocus
          onQueryChange={handleQuery}
          onKeyNav={handleKeyNav}
          {...(speech !== undefined ? { speech } : {})}
        />
        {pending || looking || outcome || hasList ? (
          <div className="flex max-h-[min(60vh,480px)] flex-col gap-1 overflow-y-auto p-2">
            {pending ? (
              <div role="status" className="flex min-h-11 flex-col justify-center rounded-control px-3 py-2">
                <p className="truncate text-[15px] text-ink">{pending.text}</p>
                <p className="text-[14px] text-muted">
                  {pending.route === "look" ? t("launcher.looking") : t("launcher.growing")}
                </p>
              </div>
            ) : null}
            {outcome ? (
              <div role="alert" className="flex min-h-11 flex-col justify-center rounded-control px-3 py-2">
                <p className="text-[15px] text-ink">{outcome.title}</p>
                <p className="text-[14px] text-muted">{outcome.reason}</p>
              </div>
            ) : null}
            {hasList ? (
              <ul
                role="listbox"
                id="launcher-results"
                aria-label={t("launcher.results")}
                aria-activedescendant={active >= 0 && rows[active] ? `launcher-opt-${rowKey(rows[active])}` : undefined}
                className="flex flex-col gap-1"
              >
                {rows.map((row, index) => {
                  const key = rowKey(row);
                  const selected = index === active;
                  const section = rowSection(row);
                  const prev = index > 0 ? rowSection(rows[index - 1]!) : undefined;
                  const label =
                    row.kind === "suggestion"
                      ? row.label
                      : row.kind === "app"
                        ? row.app.title
                        : row.kind === "unborn"
                          ? t("launcher.unborn", { request: row.unborn.request })
                          : t(row.route === "look" ? "launcher.look" : "launcher.grow", { text: row.text });
                  return (
                    <li key={key} role="presentation" className="flex flex-col">
                      {section && section !== prev ? (
                        <div role="presentation" className={SECTION_CLASS}>
                          {t(`launcher.section.${section}`)}
                        </div>
                      ) : null}
                      <div
                        id={`launcher-opt-${key}`}
                        role="option"
                        aria-selected={selected}
                        tabIndex={-1}
                        onPointerEnter={() => setActive(index)}
                        onClick={() => activate(row)}
                        className={`${OPTION_CLASS} ${selected ? "bg-accent-soft" : ""} ${row.kind === "unborn" ? "text-muted italic" : ""}`}
                      >
                        {row.kind === "app" ? (
                          <span aria-hidden="true" className={`${BADGE_CLASS} border border-border bg-accent-soft font-display text-ink`}>
                            {appMonogram(row.app.title)}
                          </span>
                        ) : row.kind === "unborn" ? (
                          <span aria-hidden="true" className={`${BADGE_CLASS} border border-dashed border-fossil`} />
                        ) : (
                          <span aria-hidden="true" className={`${BADGE_CLASS} bg-accent-soft text-accent`}>
                            {row.kind === "grow" && row.route === "look" ? <PaletteIcon /> : <SeedIcon />}
                          </span>
                        )}
                        <span className="min-w-0 truncate">{label}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        ) : null}
        <div
          aria-hidden="true"
          className="flex h-9 items-center justify-end gap-3 border-t border-border px-4 font-mono text-[12px] text-muted max-[639px]:hidden [@media(pointer:coarse)]:hidden"
        >
          <span><kbd className={kbd}>↑↓</kbd> {t("launcher.hint.move")}</span>
          <span><kbd className={kbd}>↵</kbd> {t("launcher.hint.open")}</span>
          <span><kbd className={kbd}>esc</kbd> {t("launcher.hint.close")}</span>
        </div>
      </div>
    </div>
  );
}

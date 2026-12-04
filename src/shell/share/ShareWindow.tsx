import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { timeRecovered } from "../../core/evolution/time-recovered";
import type { EvolutionState } from "../../core/evolution/types";
import { shareJson, shareText, weekSummary } from "../../core/evolution/week-summary";
import type { DataStore, StoreRecord } from "../../core/store";
import { localDateKey, mondayOf, zonedToInstant } from "../../core/time/local-time";
import type { Translator } from "../../i18n/translate";
import { useDemoWeek } from "../week/demo-week-context";
import { copyText } from "./clipboard";

/** Work_Area width below which the window is one column and the JSON wraps (Requirement 20.5). */
export const SHARE_ONE_COLUMN_BELOW = 640;
const UNBORN_COLLECTION = "unborn";

export interface ShareWindowProps {
  t: Translator;
  locale: string;
  state: EvolutionState;
  store: DataStore;
  profileId: string;
  now: () => Date;
  timeZone: string;
}

type Which = "text" | "json";

function useUnborn(store: DataStore, profileId: string): readonly StoreRecord[] {
  const [records, setRecords] = useState<readonly StoreRecord[]>([]);
  useEffect(() => {
    let live = true;
    const load = (): void => {
      store
        .read(profileId, UNBORN_COLLECTION)
        .then((next) => {
          if (live) setRecords(next);
        })
        .catch(() => {});
    };
    load();
    const off = store.subscribe(profileId, UNBORN_COLLECTION, load);
    return () => {
      live = false;
      off();
    };
  }, [store, profileId]);
  return records;
}

const buttonClass =
  "flex min-h-(--clay-target) cursor-pointer items-center justify-center rounded-[4px] border border-border bg-surface px-4 font-ui text-[0.875rem] text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** The Share_Window: the Share_Text and Share_JSON with a copy control each. It reads only and writes only to the clipboard (Requirement 17). */
export function ShareWindow({ t, locale, state, store, profileId, now, timeZone }: ShareWindowProps) {
  const demoWeek = useDemoWeek();
  const simulated = demoWeek.active;
  const unborn = useUnborn(store, profileId);
  const [narrow, setNarrow] = useState(false);
  const [copied, setCopied] = useState<Which | null>(null);
  const [manual, setManual] = useState<Which | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  const { text, json } = useMemo(() => {
    const at = now();
    const start = mondayOf(localDateKey(at, timeZone));
    const [year, month, day] = start.split("-").map(Number) as [number, number, number];
    const since = zonedToInstant({ year, month, day, hour: 0, minute: 0, second: 0 }, timeZone);
    const summary = weekSummary({
      specimens: state.specimens,
      tasks: state.tasks,
      selections: state.selections,
      unborn: unborn.flatMap((r) => (typeof r["savedAt"] === "string" ? [{ savedAt: r["savedAt"] }] : [])),
      weeklyTimeRecoveredMs: timeRecovered(state, { since }),
      now: at,
      timeZone,
    });
    const plain = shareText(summary, t, locale);
    return { text: simulated ? `${t("simulated.label")}: ${plain}` : plain, json: shareJson(summary) };
    // `now` is a stable clock reader; records and state are what redraw the window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, unborn, t, locale, timeZone, simulated]);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = (width: number): void => setNarrow(width < SHARE_ONE_COLUMN_BELOW);
    measure(el.clientWidth || el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) measure(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (manual) {
      fieldRef.current?.focus();
      fieldRef.current?.select();
    }
  }, [manual]);

  const copy = (which: Which): void => {
    // Called straight from the click handler so the user gesture is still active.
    void copyText(which === "text" ? text : json).then((result) => {
      if (result === "copied") {
        setManual(null);
        setCopied(which);
      } else {
        setCopied(null);
        setManual(which);
      }
    });
  };

  return (
    <div ref={rootRef} className="flex flex-col gap-4 p-4 text-ink">
      <h2 className="font-display text-[20px]">{t("share.title")}</h2>
      {simulated ? (
        <p data-testid="simulated-share" className="font-mono text-[0.75rem] text-muted">
          {t("simulated.share")}
        </p>
      ) : null}
      <p className="font-ui text-[0.9375rem]">{text}</p>
      <pre
        className={`rounded-[4px] border border-border bg-field p-4 font-mono text-[0.8125rem] text-ink ${
          narrow ? "break-words whitespace-pre-wrap" : "overflow-x-auto"
        }`}
      >
        {json}
      </pre>
      <div className={`flex gap-3 ${narrow ? "flex-col" : "flex-row"}`}>
        <button type="button" className={buttonClass} onClick={() => copy("text")}>
          {t("share.copy-text")}
        </button>
        <button type="button" className={buttonClass} onClick={() => copy("json")}>
          {t("share.copy-json")}
        </button>
      </div>
      <div role="status" aria-live="polite" className="flex flex-col gap-2">
        {copied ? <p className="font-ui text-[0.875rem] text-muted">{t("share.copied")}</p> : null}
        {manual ? (
          <>
            <p className="font-ui text-[0.875rem] text-muted">{t("share.copy-manual")}</p>
            <textarea
              ref={fieldRef}
              readOnly
              aria-label={manual === "text" ? t("share.copy-text") : t("share.copy-json")}
              rows={manual === "json" ? 8 : 4}
              value={manual === "text" ? text : json}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full rounded-[4px] border border-border bg-field p-3 font-mono text-[0.8125rem] text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </>
        ) : null}
      </div>
      <p className="font-ui text-[0.8125rem] text-muted">{t("share.never-sent")}</p>
    </div>
  );
}

import { forwardRef, useState } from "react";
import type { StoreRecord } from "../../core/store";
import type { Translator } from "../../i18n/translate";
import type { RequestEvent } from "../request-bar/RequestBar";

export interface UnbornListProps {
  t: Translator;
  records: readonly StoreRecord[];
  onRequest: (event: RequestEvent) => void;
  now: () => Date;
  /** Grows one Unborn_Species with a written piece; resolves to a failure reason key, or null on success. Absent: no control. */
  onGrow?: (record: StoreRecord) => Promise<string | null>;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

const BUTTON =
  "flex min-h-(--clay-target) cursor-pointer items-center self-start rounded-[4px] border border-border bg-surface px-4 font-ui text-[0.875rem] text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:text-muted";

/** The Unborn_Species_List: each saved idea with a Closest_Request button that sends a `suggestion` (Requirements 18.2, 18.3) and "Try growing it" (Requirement 11.1). */
export const UnbornList = forwardRef<HTMLElement, UnbornListProps>(function UnbornList({ t, records, onRequest, now, onGrow }, ref) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlyMap<string, string>>(new Map());

  const grow = async (record: StoreRecord): Promise<void> => {
    if (!onGrow) return;
    setBusy((c) => new Set(c).add(record.id));
    setFailed((c) => {
      const next = new Map(c);
      next.delete(record.id);
      return next;
    });
    let reasonKey: string | null;
    try {
      reasonKey = await onGrow(record);
    } catch {
      reasonKey = "piece.grow.failed.offline";
    }
    setBusy((c) => {
      const next = new Set(c);
      next.delete(record.id);
      return next;
    });
    if (reasonKey) setFailed((c) => new Map(c).set(record.id, reasonKey));
  };

  return (
    <section ref={ref} aria-labelledby="lab-unborn-title" className="flex flex-col gap-3">
      <h2 id="lab-unborn-title" className="font-mono text-[0.75rem] tracking-widest text-muted uppercase">
        {t("lab.unborn.title")}
      </h2>
      {records.length === 0 ? (
        <p className="font-ui text-[0.875rem] text-muted">{t("lab.unborn.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {records.map((r) => {
            const closest = text(r["closest"]);
            const needs = text(r["needs"]);
            const growing = busy.has(r.id);
            const failure = failed.get(r.id);
            return (
              <li key={r.id} className="flex flex-col gap-2 rounded-[4px] border border-dashed border-fossil bg-surface p-4">
                <p className="font-display text-[20px] text-ink italic">“{text(r["request"])}”</p>
                {needs ? <p className="font-ui text-[0.875rem] text-muted">{t("lab.unborn.needs", { needs })}</p> : null}
                <div className="flex flex-wrap gap-2">
                  {closest ? (
                    <button
                      type="button"
                      aria-label={`${t("birth.closest")}: ${closest}`}
                      onClick={() => onRequest({ text: closest, source: "suggestion", at: now() })}
                      className={BUTTON}
                    >
                      {t("birth.closest")}
                    </button>
                  ) : null}
                  {onGrow ? (
                    <button
                      type="button"
                      disabled={growing}
                      aria-busy={growing}
                      onClick={() => void grow(r)}
                      className={BUTTON}
                    >
                      {growing ? t("birth.forming.title") : t("piece.grow")}
                    </button>
                  ) : null}
                </div>
                {failure ? (
                  <p role="status" className="font-ui text-[0.875rem] text-muted">
                    {t(failure)}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
});

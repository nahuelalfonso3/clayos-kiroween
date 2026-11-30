import type { StoreRecord } from "../../core/store";
import type { Translator } from "../../i18n/translate";
import type { RequestEvent } from "../request-bar/RequestBar";

export interface UnbornListProps {
  t: Translator;
  records: readonly StoreRecord[];
  onRequest: (event: RequestEvent) => void;
  now: () => Date;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The Unborn_Species_List: each saved idea with a Closest_Request button that sends a `suggestion` (Requirements 18.2, 18.3). */
export function UnbornList({ t, records, onRequest, now }: UnbornListProps) {
  return (
    <section aria-labelledby="lab-unborn-title" className="flex flex-col gap-3">
      <h2 id="lab-unborn-title" className="font-mono text-[12px] tracking-widest text-muted uppercase">
        {t("lab.unborn.title")}
      </h2>
      {records.length === 0 ? (
        <p className="font-ui text-[14px] text-muted">{t("lab.unborn.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {records.map((r) => {
            const closest = text(r["closest"]);
            const needs = text(r["needs"]);
            return (
              <li key={r.id} className="flex flex-col gap-2 rounded-[4px] border border-dashed border-fossil bg-surface p-4">
                <p className="font-display text-[20px] text-ink italic">“{text(r["request"])}”</p>
                {needs ? <p className="font-ui text-[14px] text-muted">{t("lab.unborn.needs", { needs })}</p> : null}
                {closest ? (
                  <button
                    type="button"
                    aria-label={`${t("birth.closest")}: ${closest}`}
                    onClick={() => onRequest({ text: closest, source: "suggestion", at: now() })}
                    className="flex min-h-11 cursor-pointer items-center self-start rounded-[4px] border border-border bg-surface px-4 font-ui text-[14px] text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {t("birth.closest")}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

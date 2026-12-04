import { forwardRef } from "react";
import type { Translator } from "../../i18n/translate";
import type { LabFossil } from "./lab-model";

export interface FossilRecordProps {
  t: Translator;
  fossils: readonly LabFossil[];
  onRevive: (genomeId: string) => void;
}

/** The Fossil_Record: dashed cards, newest death first, or its empty line (Requirements 17.14, 18.1). */
export const FossilRecord = forwardRef<HTMLElement, FossilRecordProps>(function FossilRecord(
  { t, fossils, onRevive },
  ref,
) {
  return (
    <section ref={ref} id="fossils" aria-labelledby="lab-fossils-title" className="flex flex-col gap-3">
      <h2 id="lab-fossils-title" className="font-mono text-[0.75rem] tracking-widest text-muted uppercase">
        {t("lab.fossils.title")}
      </h2>
      {fossils.length === 0 ? (
        <p className="font-ui text-[0.875rem] text-muted">{t("lab.fossils.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {fossils.map((f) => (
            <li
              key={f.id}
              data-testid={`fossil-${f.id}`}
              className="flex flex-col gap-2 rounded-[4px] border border-dashed border-fossil bg-ground p-4"
            >
              <p className="font-ui text-[0.9375rem] font-semibold text-muted">
                {f.appTitle} · {f.title}
              </p>
              {f.cause ? <p className="font-ui text-[0.875rem] text-muted">{f.cause}</p> : null}
              <p className="font-mono text-[0.75rem] text-muted">
                <time dateTime={f.diedAt}>{f.diedAtLabel}</time>
              </p>
              <button
                type="button"
                aria-label={t("lab.fossils.revive", { title: `${f.appTitle} ${f.title}` })}
                onClick={() => onRevive(f.id)}
                className="flex min-h-(--clay-target) cursor-pointer items-center self-start rounded-[4px] border border-border bg-surface px-4 font-ui text-[0.875rem] text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {t("lab.card.revive")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});

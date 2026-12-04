import { useState } from "react";
import type { Translator } from "../../i18n/translate";
import { useDemoWeek } from "../week/demo-week-context";
import { isSimulatedSpecimen } from "../week/simulated-label";
import type { LabCard } from "./lab-model";
import { CrossControl, type CrossControlProps } from "./CrossControl";

export interface SpecimenCardProps {
  t: Translator;
  card: LabCard;
  onRevive: (genomeId: string) => void;
  onRevert: (species: string) => void;
  onLock: (genomeId: string, path: string) => void;
  species: string;
  /** What the Cross_Control needs; absent: no control. */
  cross?: Omit<CrossControlProps, "t" | "current">;
}

const BUTTON =
  "flex min-h-(--clay-target) cursor-pointer items-center justify-center rounded-[4px] border border-border bg-surface px-4 font-ui text-[0.875rem] text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** The Specimen_Card: rows, "Why it survived", the genome as plain text and the actions (Requirements 17.5 to 17.11). */
export function SpecimenCard({ t, card, onRevive, onRevert, onLock, species, cross }: SpecimenCardProps) {
  const [lockOpen, setLockOpen] = useState(false);
  const demoWeek = useDemoWeek();
  const simulated = demoWeek.active && isSimulatedSpecimen(demoWeek.seed, card.specimenId);
  const simulatedLabel = simulated ? (
    <span data-testid="simulated-label" className="font-mono text-[0.75rem] tracking-widest text-muted uppercase">
      {t("simulated.label")}
    </span>
  ) : null;
  const crossCurrent = cross?.population.find((s) => s.id === card.specimenId);
  const isFossil = card.status === "fossil" || card.status === "extinct";
  const badgeStyle = isFossil ? "bg-ground text-muted" : "bg-life-soft text-life";

  return (
    <article
      aria-label={t("lab.card.title")}
      data-testid="specimen-card"
      className={`flex flex-col gap-4 rounded-[4px] border bg-surface p-6 shadow-(--clay-shadow-window) ${isFossil ? "border-dashed border-fossil" : "border-ink"}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[0.75rem] tracking-widest text-muted uppercase">{card.heading}</p>
        <span className={`rounded-full px-3 py-1 font-mono text-[0.75rem] tracking-widest uppercase ${badgeStyle}`}>
          {card.badge}
        </span>
      </header>
      <div>
        <h2 className="font-display text-[46px] leading-none text-ink">{card.title}</h2>
        <p className="mt-2 font-display text-[26px] text-muted italic">{card.latinName}</p>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 font-ui text-[0.875rem]">
        {card.rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted">{row.label}</dt>
            <dd className="text-ink">{row.value}</dd>
          </div>
        ))}
        {card.cause ? (
          <div className="contents">
            <dt className="text-muted">{card.cause.label}</dt>
            <dd className="text-ink">{card.cause.value}</dd>
          </div>
        ) : null}
      </dl>
      {card.pieceWritten ? (
        <p data-testid="piece-written" className="font-ui text-[0.875rem] text-muted">
          {card.pieceWritten}
        </p>
      ) : null}
      {simulatedLabel}
      {card.survived ? (
        <section aria-label={card.survived.label} className="flex flex-col gap-2 border-t border-border pt-4">
          <h3 className="font-ui text-[0.9375rem] font-semibold text-ink">{card.survived.label}</h3>
          {simulatedLabel}
          <p className="font-ui text-[0.875rem] text-ink">{card.survived.sentence}</p>
          {card.survived.fitness ? <p className="font-ui text-[0.8125rem] text-muted">{card.survived.fitness}</p> : null}
          <ul className="flex flex-col gap-1 font-ui text-[0.875rem]">
            {card.survived.changes.map((c) => (
              <li key={c.label} className="flex justify-between gap-4">
                <span className="text-ink">{c.label}</span>
                <span className="font-mono text-ink">
                  <s className="text-muted">{c.before}</s> → {c.after}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-label={card.genomeLabel} className="flex flex-col gap-2">
        <h3 className="font-ui text-[0.9375rem] font-semibold text-ink">{card.genomeLabel}</h3>
        <pre
          tabIndex={0}
          data-testid="genome-json"
          className="max-h-72 overflow-auto rounded-[4px] bg-ground p-4 font-mono text-[0.75rem] text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          {card.genomeJson}
        </pre>
      </section>
      <div className="flex flex-wrap gap-3">
        {card.isIncumbent ? (
          <button
            type="button"
            aria-expanded={lockOpen}
            aria-controls="lab-lock-list"
            onClick={() => setLockOpen((open) => !open)}
            className={BUTTON}
          >
            {t("lab.card.lock")}
          </button>
        ) : null}
        {card.revertTo ? (
          <button type="button" onClick={() => onRevert(species)} className={BUTTON}>
            {t("lab.card.revert", { n: card.revertTo.version })}
          </button>
        ) : null}
        {card.canRevive ? (
          <button type="button" onClick={() => onRevive(card.specimenId)} className={BUTTON}>
            {t("lab.card.revive")}
          </button>
        ) : null}
      </div>
      {cross && crossCurrent && card.isIncumbent ? <CrossControl t={t} current={crossCurrent} {...cross} /> : null}
      {card.isIncumbent && lockOpen ? (
        <ul id="lab-lock-list" aria-label={t("lab.card.lock-list")} className="flex flex-col gap-1">
          {card.lockablePaths.map((path) => (
            <li key={path}>
              <button
                type="button"
                aria-label={t("lab.card.lock-gene", { path })}
                onClick={() => onLock(card.specimenId, path)}
                className={`${BUTTON} w-full justify-start font-mono text-[0.8125rem]`}
              >
                {path}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

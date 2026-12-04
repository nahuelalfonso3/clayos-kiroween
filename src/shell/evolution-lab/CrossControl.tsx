import { useMemo, useState } from "react";
import { crossover } from "../../core/evolution/crossover";
import type { HybridProposal } from "../../core/evolution/crossover";
import type { Specimen } from "../../core/evolution/types";
import { appTitle } from "../../core/genome/app-title";
import type { CollectionSchema } from "../../core/store";
import { createRandom } from "../../core/time/random";
import type { Translator } from "../../i18n/translate";

export interface CrossControlProps {
  t: Translator;
  /** The living Incumbent whose card shows the control. */
  current: Pick<Specimen, "id" | "species" | "status" | "genome">;
  /** Every Specimen of the Population. */
  population: readonly Pick<Specimen, "id" | "species" | "status" | "genome">[];
  /** The Profile's bindable Collection schemas; each parent's own are picked from them by binding. */
  schemas: readonly CollectionSchema[];
  /** Draws one seed at the shell edge; called once each time the control opens. */
  drawSeed: () => number;
  now: () => Date;
  /** "Let it be born". */
  onBorn: (proposal: HybridProposal) => void;
}

const BUTTON =
  "flex min-h-(--clay-target) cursor-pointer items-center justify-center rounded-[4px] border border-ink bg-surface px-4 font-mono text-[0.75rem] tracking-widest text-ink uppercase hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function boundSchemas(
  genome: CrossControlProps["current"]["genome"],
  schemas: readonly CollectionSchema[],
): CollectionSchema[] {
  const names = new Set<string>();
  for (const block of genome.blocks) {
    if (block.reads !== undefined) names.add(block.reads);
    if (block.writes !== undefined) names.add(block.writes);
  }
  return schemas.filter((s) => names.has(s.name));
}

/** The Cross_Control: pick a second living species and see the proposed Hybrid before it is born (Requirements 4.1 to 4.4). */
export function CrossControl({ t, current, population, schemas, drawSeed, now, onBorn }: CrossControlProps) {
  // The seed and the instant are drawn once per opening and kept while it is open.
  const [opening, setOpening] = useState<{ seed: number; at: Date } | null>(null);
  const [partnerId, setPartnerId] = useState<string | null>(null);

  const partners = useMemo(() => {
    const bySpecies = new Map<string, Pick<Specimen, "id" | "species" | "status" | "genome">>();
    for (const s of population) {
      if (s.status === "alive" && s.species !== current.species && !bySpecies.has(s.species)) {
        bySpecies.set(s.species, s);
      }
    }
    return [...bySpecies.values()];
  }, [population, current.species]);

  const partner = partners.find((p) => p.id === partnerId) ?? null;
  const result = useMemo(() => {
    if (!opening || !partner) return null;
    return crossover({
      a: current.genome,
      b: partner.genome,
      population,
      collections: { a: boundSchemas(current.genome, schemas), b: boundSchemas(partner.genome, schemas) },
      random: createRandom(opening.seed),
      t,
      at: opening.at,
    });
  }, [opening, partner, current.genome, population, schemas, t]);

  if (current.status !== "alive" || partners.length === 0) return null;

  const close = (): void => {
    setOpening(null);
    setPartnerId(null);
  };

  if (!opening) {
    return (
      <button type="button" data-testid="cross-open" onClick={() => setOpening({ seed: drawSeed(), at: now() })} className={BUTTON}>
        {t("lab.cross.open")}
      </button>
    );
  }

  return (
    <section
      aria-label={t("lab.cross.open")}
      data-testid="cross-control"
      className="flex w-full flex-col gap-3 rounded-[4px] border border-ink bg-surface p-4"
    >
      <p className="font-mono text-[0.75rem] tracking-widest text-muted uppercase">{t("lab.cross.pick")}</p>
      <ul className="flex flex-wrap gap-2">
        {partners.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              aria-pressed={p.id === partnerId}
              onClick={() => setPartnerId(p.id)}
              className={`${BUTTON} ${p.id === partnerId ? "bg-accent-soft" : ""}`}
            >
              {appTitle(p.species)}
            </button>
          </li>
        ))}
      </ul>
      {result?.kind === "hybrid" ? (
        <div className="flex flex-col gap-3" data-testid="cross-proposal">
          <ul className="flex flex-col gap-1">
            {result.proposal.hybrid.blocks.map((block, k) => {
              const from = result.proposal.origins[k] === "a" ? current.species : (partner?.species ?? "");
              const key = result.proposal.origins[k] === "a" ? "lab.cross.from-a" : "lab.cross.from-b";
              return (
                <li key={`${block.id}-${k}`} className="flex min-h-(--clay-target) items-center justify-between gap-4 border-b border-border font-ui text-[0.875rem] text-ink">
                  <span>{t(`hybrid.type.${block.type}`)}</span>
                  <span className="font-mono text-[0.75rem] tracking-widest text-muted uppercase">
                    {t(key, { name: appTitle(from) })}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="font-ui text-[0.875rem] text-ink">{t(result.proposal.reason.key, { ...result.proposal.reason.values })}</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                onBorn(result.proposal);
                close();
              }}
              className={BUTTON}
            >
              {t("lab.cross.accept")}
            </button>
            <button type="button" onClick={close} className={BUTTON}>
              {t("lab.cross.dismiss")}
            </button>
          </div>
        </div>
      ) : result?.kind === "none" ? (
        <div className="flex flex-col gap-3">
          <p role="status" className="font-ui text-[0.875rem] text-ink">
            {t(`lab.cross.none.${result.code}`)}
          </p>
          <button type="button" onClick={close} className={BUTTON}>
            {t("lab.cross.dismiss")}
          </button>
        </div>
      ) : (
        <button type="button" onClick={close} className={BUTTON}>
          {t("lab.cross.dismiss")}
        </button>
      )}
    </section>
  );
}

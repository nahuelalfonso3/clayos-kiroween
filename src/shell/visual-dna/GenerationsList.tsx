import type { Translator } from "../../i18n/translate";
import type { GenerationCard } from "./visual-dna-model";

export interface GenerationsListProps {
  t: Translator;
  cards: readonly GenerationCard[];
  /** Pressing a card that is not the current one. */
  onRestore: (id: string) => void;
  /** The card under the pointer or keyboard focus, or null when it leaves. */
  onHover: (id: string | null) => void;
}

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function variantClass(variant: GenerationCard["variant"]): string {
  if (variant === "current") return "border-2 border-accent bg-surface text-ink";
  if (variant === "fossil") return "border border-dashed border-fossil bg-ground text-muted";
  return "border border-border bg-ground text-ink";
}

/** The Generations_List: one button per generation, in lineage order. */
export function GenerationsList({ t, cards, onRestore, onHover }: GenerationsListProps) {
  return (
    <section aria-labelledby="visual-generations-label" className="flex flex-col gap-3">
      <h2
        id="visual-generations-label"
        className="font-mono text-[0.8125rem] tracking-widest text-muted uppercase"
      >
        {t("visual.generations.label")}
      </h2>
      <ul className="flex flex-col gap-3">
        {cards.map((card) => {
          const current = card.variant === "current";
          return (
            <li key={card.id}>
              <button
                type="button"
                data-testid={`generation-${card.id}`}
                data-variant={card.variant}
                aria-current={current ? "true" : undefined}
                onClick={() => {
                  if (!current) onRestore(card.id);
                }}
                onPointerEnter={() => onHover(card.id)}
                onPointerLeave={() => onHover(null)}
                onFocus={() => onHover(card.id)}
                onBlur={() => onHover(null)}
                className={`flex min-h-(--clay-target) w-full cursor-pointer flex-col gap-1 rounded-control p-4 text-left ${variantClass(card.variant)} ${FOCUS}`}
              >
                <span className="flex items-center justify-between gap-3 font-mono text-[0.75rem] tracking-widest uppercase">
                  <span>{card.genLabel}</span>
                  {card.origin === "evolved" ? (
                    <span className="rounded-full bg-life-soft px-2 py-1 text-life">
                      {card.originLabel}
                    </span>
                  ) : (
                    <span>{card.originLabel}</span>
                  )}
                </span>
                <span className="font-display text-[26px] leading-none">{card.name}</span>
                <span className="font-ui text-[0.9375rem]">{card.reason}</span>
                {card.parentLine ? (
                  <span className="font-mono text-[0.75rem] text-muted">{card.parentLine}</span>
                ) : null}
                {card.dateLabel ? (
                  <span className="font-mono text-[0.75rem] text-muted">{card.dateLabel}</span>
                ) : null}
                {card.cause ? <span className="font-ui text-[0.875rem] text-muted">{card.cause}</span> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

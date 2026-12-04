import { useState } from "react";
import type { Translator } from "../../i18n/translate";
import type { LabDividing } from "./lab-model";

export interface DividingPanelProps {
  t: Translator;
  dividing: LabDividing;
  /** Version numbers for the two cells, e.g. "v2" and "v4". */
  versions: { incumbent: number; candidate: number };
  onStop: () => void;
}

const BUTTON =
  "flex min-h-(--clay-target) cursor-pointer items-center justify-center rounded-control px-4 font-ui text-[0.875rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** Two cells joined by a waist, drawn with the accent and border variables. */
function Cells({ incumbent, candidate }: { incumbent: number; candidate: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 160 100" width={160} height={100} className="shrink-0 text-accent">
      <rect x="2" y="12" width="156" height="76" rx="38" fill="var(--clay-color-accent-soft)" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="46" cy="50" r="22" fill="var(--clay-color-accent-soft)" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="114" cy="50" r="22" fill="var(--clay-color-surface)" stroke="currentColor" strokeWidth="1.8" strokeDasharray="5 4" />
      <text x="46" y="54" textAnchor="middle" fontSize="12" fill="var(--clay-color-ink)" className="font-mono">
        v{incumbent}
      </text>
      <text x="114" y="54" textAnchor="middle" fontSize="12" fill="var(--clay-color-ink)" className="font-mono">
        v{candidate}
      </text>
    </svg>
  );
}

/** The Dividing_Panel: folds locally on "Let it compete", dispatches the stop on "Stop the mutation" (Requirements 17.12, 17.13). */
export function DividingPanel({ t, dividing, versions, onStop }: DividingPanelProps) {
  const [folded, setFolded] = useState(false);
  return (
    <section
      aria-label={t("lab.dividing.panel")}
      data-testid="dividing-panel"
      className="flex flex-col gap-4 rounded-window border border-border bg-surface p-6"
    >
      <div className="flex flex-wrap items-center gap-6">
        {folded ? null : <Cells incumbent={versions.incumbent} candidate={versions.candidate} />}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="font-mono text-[0.75rem] tracking-widest text-accent uppercase">
            {dividing.label} · {dividing.progress}
          </p>
          <h2 className="font-display text-[32px] leading-tight text-ink">{dividing.title}</h2>
          {folded ? null : (
            <p id="lab-dividing-details" className="font-ui text-[0.9375rem] text-muted">
              {dividing.hypothesis}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          aria-expanded={!folded}
          aria-controls="lab-dividing-details"
          onClick={() => setFolded((f) => !f)}
          className={`${BUTTON} bg-ink text-surface`}
        >
          {t("lab.dividing.compete")}
        </button>
        <button type="button" onClick={onStop} className={`${BUTTON} border border-border bg-surface text-ink hover:bg-accent-soft`}>
          {t("lab.dividing.stop")}
        </button>
      </div>
    </section>
  );
}

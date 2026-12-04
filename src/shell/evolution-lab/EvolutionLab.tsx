import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { EvolutionState } from "../../core/evolution/types";
import type { CollectionSchema, DataStore, StoreRecord } from "../../core/store";
import type { HybridProposal } from "../../core/evolution/crossover";
import type { HybridRecordLike } from "./lab-model";
import type { ParsedSimulatedWeek } from "../../core/simulation/week-schema";
import type { Translator } from "../../i18n/translate";
import type { RequestEvent } from "../request-bar/RequestBar";
import { DividingPanel } from "./DividingPanel";
import { FamilyTree } from "./FamilyTree";
import { FossilRecord } from "./FossilRecord";
import { TimeSlider } from "../time-slider/TimeSlider";
import { BUNDLED_WEEK } from "../week/bundled-week";
import { useDemoWeek } from "../week/demo-week-context";
import { buildLabModel } from "./lab-model";
import { SpecimenCard } from "./SpecimenCard";
import { UnbornList } from "./UnbornList";

/** Lab width below which the Specimen_Card sits under the tree, full width (Requirement 16.7). */
export const LAB_ONE_COLUMN_BELOW = 1300;
const UNBORN_COLLECTION = "unborn";

export interface EvolutionLabProps {
  t: Translator;
  /** BCP 47 locale for dates and numbers; English when absent. */
  locale?: string;
  state: EvolutionState;
  /** The Family shown first; the picker changes it afterwards. */
  species: string;
  installedOrder: readonly string[];
  now: () => Date;
  store: DataStore;
  profileId: string;
  /** `"fossils"` scrolls the Fossil_Record into view when the lab opens. */
  scrollTo?: "fossils" | "unborn";
  onRevive: (genomeId: string) => void;
  onRevert: (species: string) => void;
  onLock: (genomeId: string, path: string) => void;
  onStop: (species: string) => void;
  onRequest: (event: RequestEvent) => void;
  /** Opens the Visual_DNA_Window. The "Visual DNA" button shows only when it is given. */
  onOpenVisualDna?: () => void;
  /** The Simulated_Week the Time_Slider replays; defaults to the bundled week. */
  week?: ParsedSimulatedWeek;
  /** The Profile's bindable Collection schemas, for the Cross_Control. */
  schemas?: readonly CollectionSchema[];
  /** Draws a seed at the shell edge; with `onBornHybrid` it turns the Cross_Control on. */
  drawSeed?: () => number;
  onBornHybrid?: (proposal: HybridProposal) => void;
  /** Grows an Unborn_Species; resolves to a failure reason key or null. Absent: no "Try growing it". */
  onGrow?: (record: StoreRecord) => Promise<string | null>;
  /** The `hybrids` records, for the Hybrid_Reason line. */
  hybrids?: readonly HybridRecordLike[];
}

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

/** The Evolution_Lab: the museum layer, one Family at a time (Requirements 16.4 to 16.7, 17, 18). */
export function EvolutionLab(props: EvolutionLabProps) {
  const { t, state, installedOrder, now, store, profileId, scrollTo } = props;
  const [species, setSpecies] = useState(props.species);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [narrow, setNarrow] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const fossilsRef = useRef<HTMLElement>(null);
  const unbornRef = useRef<HTMLElement>(null);
  const unborn = useUnborn(store, profileId);
  const demoWeek = useDemoWeek();
  const week = props.week ?? BUNDLED_WEEK;

  useEffect(() => {
    setSpecies(props.species);
    setSelectedId(undefined);
  }, [props.species]);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = (width: number): void => setNarrow(width < LAB_ONE_COLUMN_BELOW);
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
    if (scrollTo === "fossils") fossilsRef.current?.scrollIntoView?.({ block: "start" });
    if (scrollTo === "unborn") unbornRef.current?.scrollIntoView?.({ block: "start" });
  }, [scrollTo]);

  const model = useMemo(
    () =>
      buildLabModel(state, {
        species,
        installedOrder,
        t,
        ...(props.locale ? { locale: props.locale } : {}),
        now: now(),
        unbornCount: unborn.length,
        ...(props.hybrids ? { hybrids: props.hybrids } : {}),
        ...(selectedId ? { selectedId } : {}),
      }),
    // `now` is a stable clock reader; the state change is what redraws the lab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, species, installedOrder, t, props.locale, selectedId, unborn.length, props.hybrids],
  );

  const versionOf = (id: string): number => state.specimens.find((s) => s.id === id)?.version ?? 0;
  const card = model.card;

  return (
    <div
      ref={rootRef}
      data-testid="evolution-lab"
      data-layout={narrow ? "one-column" : "two-column"}
      className="min-h-full bg-ground p-6 text-ink"
      style={{
        backgroundImage:
          "linear-gradient(var(--clay-color-border) 1px, transparent 1px), linear-gradient(90deg, var(--clay-color-border) 1px, transparent 1px)",
        backgroundSize: "32px 32px",
      }}
    >
      <header className="mb-6 flex flex-col gap-2">
        <p className="font-mono text-[0.75rem] tracking-widest text-muted uppercase">{model.plate}</p>
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="font-display text-[60px] leading-none text-ink">{t("lab.title")}</h1>
        </div>
        <p className="font-ui text-[0.9375rem] text-muted">{model.counts}</p>
        {props.onOpenVisualDna ? (
          <button
            type="button"
            onClick={props.onOpenVisualDna}
            className="min-h-(--clay-target) w-fit rounded-[4px] border border-border bg-field px-4 font-ui text-[0.875rem] text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            {t("lab.visual-dna")}
          </button>
        ) : null}
        <label className="mt-2 flex flex-wrap items-center gap-3 font-ui text-[0.875rem] text-muted">
          {t("lab.family-picker")}
          <select
            value={species}
            onChange={(e) => {
              setSpecies(e.target.value);
              setSelectedId(undefined);
            }}
            className="min-h-(--clay-target) rounded-[4px] border border-border bg-field px-3 font-ui text-[0.875rem] text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            {model.families.map((f) => (
              <option key={f.species} value={f.species}>
                {f.title}
              </option>
            ))}
          </select>
        </label>
      </header>

      <div className={narrow ? "flex flex-col gap-6" : "grid grid-cols-[minmax(0,1fr)_380px] items-start gap-6"}>
        <div className={narrow ? "contents" : "flex min-w-0 flex-col gap-6"}>
          <FamilyTree
            t={t}
            tree={model.tree}
            hypothesis={model.hypothesis}
            selectedId={card?.specimenId ?? null}
            onSelect={(id) => {
              // A parent of another species opens that species' Family.
              const foreign = model.tree.nodes.find((n) => n.id === id)?.foreign;
              if (foreign) setSpecies(foreign.species);
              setSelectedId(id);
            }}
          />
          {model.dividing ? (
            <DividingPanel
              t={t}
              dividing={model.dividing}
              versions={{
                incumbent: versionOf(model.dividing.incumbentId),
                candidate: versionOf(model.dividing.candidateId),
              }}
              onStop={() => props.onStop(species)}
            />
          ) : null}
          {narrow ? null : (
            <>
              <FossilRecord ref={fossilsRef} t={t} fossils={model.fossils} onRevive={props.onRevive} />
              <UnbornList ref={unbornRef} t={t} records={unborn} onRequest={props.onRequest} now={now} {...(props.onGrow ? { onGrow: props.onGrow } : {})} />
            </>
          )}
        </div>
        {card || narrow ? (
          <div className={narrow ? "contents" : "flex min-w-0 flex-col gap-6"}>
            {card ? (
              <SpecimenCard
                t={t}
                card={card}
                species={species}
                onRevive={props.onRevive}
                onRevert={props.onRevert}
                onLock={props.onLock}
                {...(props.drawSeed && props.onBornHybrid
                  ? {
                      cross: {
                        population: state.specimens,
                        schemas: props.schemas ?? [],
                        drawSeed: props.drawSeed,
                        now,
                        onBorn: (proposal: HybridProposal) => {
                          props.onBornHybrid?.(proposal);
                          setSpecies(proposal.hybrid.species);
                          setSelectedId(proposal.hybrid.id);
                        },
                      },
                    }
                  : {})}
              />
            ) : null}
            {narrow ? (
              <>
                <FossilRecord ref={fossilsRef} t={t} fossils={model.fossils} onRevive={props.onRevive} />
                <UnbornList ref={unbornRef} t={t} records={unborn} onRequest={props.onRequest} now={now} {...(props.onGrow ? { onGrow: props.onGrow } : {})} />
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      {demoWeek.active ? (
        <div className="mt-6">
          <TimeSlider
            week={week}
            species={species}
            t={t}
            onPlay={() => {
              const id = week.events.find((e) => e.kind === "extinction")?.ids[0];
              if (!id) return;
              const spec = week.records.specimens.find((r) => (r as Record<string, unknown>).id === id) as
                | Record<string, unknown>
                | undefined;
              setSpecies(typeof spec?.species === "string" ? spec.species : id);
              setSelectedId(undefined);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

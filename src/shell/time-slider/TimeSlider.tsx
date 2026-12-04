import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { summarize } from "../../core/evolution/fitness";
import type { SpecimenStatus, TaskRecord } from "../../core/evolution/types";
import { sliderView } from "../../core/simulation/slider";
import type { SimulatedWeek, WeekEvent } from "../../core/simulation/types";
import { localDateKey, localTimeLabel } from "../../core/time/local-time";
import type { VisualGenome } from "../../core/visual";
import type { Translator } from "../../i18n/translate";
import { useI18n } from "../i18n/I18nProvider";
import { FamilyTree } from "../evolution-lab/FamilyTree";
import type { LabNode } from "../evolution-lab/lab-model";
import { animateExtinction } from "../motion/motion";
import { SHIPPED_GENERATIONS } from "../visual-dna/shipped-generations";
import { LookSwatch } from "./LookSwatch";
import { createSliderController } from "./slider-model";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const STEP_MS = 30 * 60 * 1000;
const EXTINCTION_PROPS = ["transform", "opacity", "filter", "background-color"] as const;

export interface TimeSliderProps {
  week: SimulatedWeek;
  /** The Family the Family_Tree shows. */
  species: string;
  /** Defaults to the English catalog. */
  t?: Translator;
  /** Shipped generations used to resolve a generation id; defaults to `genomes/visual/`. */
  shipped?: readonly VisualGenome[];
  /** Called when Play starts, so the host can show the Family that goes extinct. */
  onPlay?: () => void;
}

const ICON_PATHS: Record<WeekEvent["kind"], string[]> = {
  mutation: ["M12 3v8", "M12 11l-6 5", "M12 11l6 5", "M6 16v4", "M18 16v4"],
  selection: ["M5 12.5l4.5 4.5L19 7"],
  extinction: ["M4 18c3-1 5-6 8-6s5 5 8 6", "M12 12V5", "M9 8h6"],
  visual: ["M12 4a8 8 0 100 16c1.5 0 2-1 2-2s-1-1.5-1-2.5S14 14 15.5 14H17a3 3 0 003-3c0-4-3.5-7-8-7z"],
  environment: ["M12 4v2", "M12 18v2", "M4 12h2", "M18 12h2", "M12 8a4 4 0 100 8 4 4 0 000-8z"],
};

function EventIcon({ kind }: { kind: WeekEvent["kind"] }) {
  return (
    <svg
      aria-hidden="true"
      data-testid={`event-icon-${kind}`}
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-muted"
    >
      {ICON_PATHS[kind].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

function prefersReducedMotion(): boolean {
  return typeof globalThis.matchMedia === "function" && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function dayNumber(at: Date, week: SimulatedWeek): number {
  const keyMs = (d: Date): number => Date.parse(`${localDateKey(d, week.timeZone)}T00:00:00Z`);
  return Math.max(1, Math.round((keyMs(at) - keyMs(new Date(week.start))) / DAY_MS) + 1);
}

function resolveGeneration(week: SimulatedWeek, shipped: readonly VisualGenome[], id: string): VisualGenome | null {
  for (const raw of week.records.visuals) {
    const r = raw as Record<string, unknown>;
    if (r.kind === "born" && (r.id === id || (r.genome as VisualGenome | undefined)?.id === id)) {
      return r.genome as VisualGenome;
    }
  }
  return shipped.find((g) => g.id === id) ?? null;
}

interface SpecimenInfo {
  version: number;
  nickname: string;
  gen: number;
}

function specimenInfo(week: SimulatedWeek, species: string): Map<string, SpecimenInfo> {
  const out = new Map<string, SpecimenInfo>();
  for (const raw of week.records.specimens) {
    const r = raw as Record<string, unknown>;
    if (r.kind !== "specimen" || r.species !== species) continue;
    const genome = r.genome as { gen: number };
    out.set(r.id as string, {
      version: Number(r.version),
      nickname: String(r.nickname ?? ""),
      gen: genome.gen,
    });
  }
  return out;
}

function statusWord(status: SpecimenStatus, t: Translator): string {
  if (status === "alive") return t("lab.legend.alive");
  if (status === "on trial") return t("lab.legend.dividing");
  return t("lab.legend.fossil");
}

/**
 * The Time_Slider (Requirement 13): a read-only replay of the Simulated_Week. It writes no
 * store record, emits no Kit_Event, opens no window and never changes the theme.
 */
export function TimeSlider({ week, species, t: tProp, shipped = SHIPPED_GENERATIONS, onPlay }: TimeSliderProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const i18n = useI18n();
  const t = tProp ?? i18n.t;
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const controller = useMemo(() => createSliderController(week, { reducedMotion: reduced, t }), [week, reduced, t]);
  const [instantMs, setInstantMs] = useState(() => controller.instant().getTime());
  const [playing, setPlaying] = useState(false);
  const titleId = useId();
  const treeRef = useRef<HTMLDivElement>(null);
  const shownExtinct = useRef<Set<string>>(new Set());

  const startMs = new Date(week.start).getTime();
  const endMs = new Date(week.end).getTime();

  useEffect(() => {
    setInstantMs(controller.instant().getTime());
    setPlaying(false);
    return () => controller.pause();
  }, [controller]);

  const moveTo = (ms: number): void => {
    controller.setInstant(new Date(ms));
    setInstantMs(controller.instant().getTime());
  };

  const togglePlay = (): void => {
    if (playing) {
      controller.pause();
      setPlaying(false);
      return;
    }
    setPlaying(true);
    onPlay?.();
    sectionRef.current?.scrollIntoView?.({ block: "start", behavior: reduced ? "auto" : "smooth" });
    controller.play((at) => {
      setInstantMs(at.getTime());
      if (at.getTime() >= endMs) setPlaying(false);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const delta: Record<string, number> = {
      ArrowLeft: -HOUR_MS,
      ArrowDown: -HOUR_MS,
      ArrowRight: HOUR_MS,
      ArrowUp: HOUR_MS,
      PageDown: -DAY_MS,
      PageUp: DAY_MS,
    };
    let target: number | null = null;
    if (event.key === "Home") target = startMs;
    else if (event.key === "End") target = endMs;
    else if (event.key in delta) target = instantMs + (delta[event.key] as number);
    if (target === null) return;
    event.preventDefault();
    controller.pause();
    setPlaying(false);
    moveTo(target);
  };

  const instant = useMemo(() => new Date(instantMs), [instantMs]);
  const view = useMemo(() => sliderView(week, instant, species), [week, instant, species]);
  const info = useMemo(() => specimenInfo(week, species), [week, species]);

  const tree = useMemo(() => {
    const gens = view.tree.nodes.map((n) => info.get(n.id)?.gen ?? 1);
    const minGen = gens.length ? Math.min(...gens) : 1;
    const rowIn = new Map<number, number>();
    const tasks = week.records.tasks as unknown as TaskRecord[];
    const nodes: LabNode[] = view.tree.nodes.map((n) => {
      const s = info.get(n.id) ?? { version: 1, nickname: "", gen: 1 };
      const column = s.gen - minGen;
      const row = rowIn.get(column) ?? 0;
      rowIn.set(column, row + 1);
      const status = view.statuses[n.id] ?? "alive";
      const done = tasks.filter((k) => k.genomeId === n.id && new Date(k.startedAt).getTime() <= instantMs);
      return {
        id: n.id,
        title: t("lab.node.title", { n: s.version, nickname: s.nickname }),
        line: t("lab.node.line", { gen: s.gen, status: statusWord(status, t), steps: summarize(done).medianSteps }),
        status,
        column,
        row,
        parents: n.parents,
      };
    });
    return {
      nodes,
      edges: view.tree.edges.map((e) => ({ from: e.from, to: e.to })),
      columns: nodes.reduce((m, n) => Math.max(m, n.column + 1), 0),
      rows: nodes.reduce((m, n) => Math.max(m, n.row + 1), 0),
    };
  }, [view, info, week, instantMs, t]);

  // Extinction motion once per node, when the instant first crosses its extinction event.
  useEffect(() => {
    const root = treeRef.current;
    if (!root) return;
    for (const id of view.extinctAt) {
      if (shownExtinct.current.has(id)) continue;
      shownExtinct.current.add(id);
      const el =
        [...root.querySelectorAll<HTMLElement>("[data-testid]")].find(
          (n) => n.getAttribute("data-testid") === `tree-node-${id}`,
        ) ?? null;
      if (!el) continue;
      void animateExtinction(el, null).then(() => {
        for (const prop of EXTINCTION_PROPS) el.style.removeProperty(prop);
      });
    }
    for (const id of [...shownExtinct.current]) if (!view.extinctAt.includes(id)) shownExtinct.current.delete(id);
  }, [view.extinctAt]);

  const generation = resolveGeneration(week, shipped, view.generationId);
  const timeText = (d: Date): string => localTimeLabel(d, week.timeZone);
  const valueText = t("slider.value", { day: dayNumber(instant, week), time: timeText(instant) });
  const listId = `${titleId}-ticks`;
  const ticks = controller.dayTicks();

  return (
    <section ref={sectionRef} aria-labelledby={titleId} data-testid="time-slider" className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h3 className="m-0 flex items-center gap-3 font-display text-[26px] text-ink">
          <span id={titleId}>{t("slider.title")}</span>
          <span
            data-testid="simulated-label"
            className="rounded-full border border-border px-3 font-mono text-[0.75rem] uppercase text-muted">
            {t("simulated.label")}
          </span>
        </h3>
        <p className="m-0 font-ui text-[0.875rem] text-muted">{t("slider.subtitle")}</p>
      </header>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          aria-pressed={playing}
          className="flex min-h-(--clay-target) min-w-11 cursor-pointer items-center justify-center gap-2 rounded-control border border-border bg-surface px-4 font-ui text-[0.875rem] text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {playing ? <path d="M8 5v14M16 5v14" /> : <path d="M7 5l12 7-12 7z" />}
          </svg>
          {playing ? t("slider.pause") : t("slider.play")}
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          <input
            type="range"
            aria-label={t("slider.title")}
            aria-valuetext={valueText}
            min={startMs}
            max={endMs}
            step={STEP_MS}
            value={instantMs}
            list={listId}
            onChange={(e) => {
              controller.pause();
              setPlaying(false);
              moveTo(Number(e.currentTarget.value));
            }}
            onKeyDown={onKeyDown}
            className="h-11 w-full cursor-pointer accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          <datalist id={listId}>
            {ticks.map((tick) => (
              <option key={tick.label} value={tick.at.getTime()} label={tick.label} />
            ))}
          </datalist>
          <ol className="m-0 flex list-none justify-between p-0 font-mono text-[0.75rem] text-muted" aria-hidden="true">
            {ticks.map((tick) => (
              <li key={tick.label}>{tick.label}</li>
            ))}
          </ol>
        </div>
      </div>

      <p className="m-0 font-mono text-[0.8125rem] text-ink" aria-live="off">
        {valueText}
      </p>

      <div className="flex flex-wrap items-center gap-4">
        {generation ? <LookSwatch genome={generation} label={generation.id} /> : null}
        <span className="font-ui text-[0.875rem] text-ink" data-testid="slider-environment">
          {t(`environment.name.${view.environment}`)}
        </span>
      </div>

      <div ref={treeRef}>
        <FamilyTree t={t} tree={tree} hypothesis={null} selectedId={null} onSelect={() => undefined} />
      </div>

      <ol data-testid="week-events" className="m-0 flex list-none flex-col gap-3 p-0">
        {view.events.map((event, i) => {
          const at = new Date(event.at);
          return (
            <li key={`${event.at}-${event.kind}-${i}`} className="flex items-start gap-3">
              <EventIcon kind={event.kind} />
              <span className="shrink-0 font-mono text-[0.75rem] text-muted">
                {t("slider.day", { n: dayNumber(at, week) })} · {timeText(at)}
              </span>
              <span className="flex min-w-0 flex-col gap-1">
                <span className="font-ui text-[0.875rem] text-ink">{t(event.key, event.values)}</span>
                {event.kind === "mutation" && typeof event.values.hypothesis === "string" ? (
                  <span data-testid="event-hypothesis" className="font-ui text-[0.8125rem] text-muted">
                    {t("evolution.dividing.reason", { hypothesis: event.values.hypothesis })}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

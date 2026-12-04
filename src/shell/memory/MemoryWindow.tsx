import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  MEMORY_COLLECTIONS,
  listFacts,
  type FactEdit,
  type FactKind,
  type LearnedFact,
  type MemoryOptions,
} from "../../core/memory";
import type { DataStore } from "../../core/store";
import { checkAa, type VisualLineage } from "../../core/visual";
import type { Translator } from "../../i18n/translate";
import { useDemoWeek } from "../week/demo-week-context";
import { FACT_KIND_ORDER, buildMemoryModel, type MemoryFactView } from "./memory-model";
import { readProfileRecords, type MemoryActionResult, type MemoryActions } from "./memory-actions";

/** Work_Area width below which the window is one column (Requirement 20.5). */
export const MEMORY_ONE_COLUMN_BELOW = 640;

const EDIT_ENVIRONMENTS = ["morning", "study", "night"] as const;

export interface MemoryWindowProps {
  t: Translator;
  locale: string;
  store: DataStore;
  profileId: string;
  actions: Pick<MemoryActions, "deleteFact" | "editFact">;
  /** The options of the core planners, read fresh for each load. */
  options: () => MemoryOptions;
  appTitle: (species: string) => string;
  lookHost: { getState(): VisualLineage; subscribe(listener: (lineage: VisualLineage) => void): () => void };
  timeZone?: string;
}

const buttonClass =
  "flex min-h-(--clay-target) min-w-11 cursor-pointer items-center justify-center rounded-[4px] border border-border bg-surface px-4 font-ui text-[0.875rem] text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-60";

const primaryClass =
  "flex min-h-(--clay-target) min-w-11 cursor-pointer items-center justify-center rounded-[4px] border border-accent bg-accent px-4 font-ui text-[0.875rem] text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-60";

interface Choice {
  value: string;
  label: string;
}

function editChoices(fact: LearnedFact, t: Translator, lineage: VisualLineage): Choice[] {
  if (fact.kind === "app-habit") {
    return [
      ...EDIT_ENVIRONMENTS.map((env) => ({ value: env, label: t(`environment.name.${env}`) })),
      { value: "none", label: t("memory.edit.none") },
    ];
  }
  return lineage.generations.flatMap((g) => {
    try {
      if (!checkAa(g.genome).pass) return [];
    } catch {
      return [];
    }
    return [{ value: g.genome.id, label: g.genome.name ?? g.genome.id }];
  });
}

function initialChoice(fact: LearnedFact): string {
  const s = fact.subject;
  if (s.kind === "app-habit") return s.environment;
  if (s.kind === "look-habit") return s.generationId;
  return "";
}

function toEdit(fact: LearnedFact, value: string): FactEdit | null {
  if (fact.kind === "app-habit") {
    return value === "morning" || value === "study" || value === "night" || value === "none"
      ? { kind: "app-habit", environment: value }
      : null;
  }
  if (fact.kind === "look-habit") return value === "" ? null : { kind: "look-habit", generationId: value };
  return null;
}

type RowMode = { kind: "view" } | { kind: "edit"; value: string } | { kind: "confirm" };

interface FactRowProps {
  view: MemoryFactView;
  t: Translator;
  narrow: boolean;
  lineage: VisualLineage;
  setByYou: boolean;
  onDelete: (view: MemoryFactView) => Promise<void>;
  onEdit: (view: MemoryFactView, value: string) => Promise<void>;
}

function FactRow({ view, t, narrow, lineage, setByYou, onDelete, onEdit }: FactRowProps) {
  const [mode, setMode] = useState<RowMode>({ kind: "view" });
  const [busy, setBusy] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const choices = useMemo(() => editChoices(view.fact, t, lineage), [view.fact, t, lineage]);

  const close = (to: "edit" | "delete"): void => {
    setMode({ kind: "view" });
    requestAnimationFrame(() => (to === "edit" ? editRef : deleteRef).current?.focus());
  };

  const save = async (value: string): Promise<void> => {
    setBusy(true);
    try {
      await onEdit(view, value);
    } finally {
      setBusy(false);
      close("edit");
    }
  };

  const forget = async (): Promise<void> => {
    setBusy(true);
    try {
      await onDelete(view);
    } finally {
      setBusy(false);
      setMode({ kind: "view" });
    }
  };

  const sourceText = setByYou ? t("memory.source.set-by-you") : view.sourceLabel;

  return (
    <li className="flex flex-col gap-3 rounded-[4px] border border-border bg-surface p-4">
      <div className={`flex gap-3 ${narrow ? "flex-col" : "flex-row items-start justify-between"}`}>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-ui text-[0.9375rem] text-ink">{view.sentence}</p>
          <p className="font-mono text-[0.75rem] text-muted">
            <span>{sourceText}</span>
            <span aria-hidden="true"> · </span>
            <span>{view.date}</span>
          </p>
        </div>
        {mode.kind === "view" ? (
          <div className="flex shrink-0 gap-2">
            {view.editable && choices.length > 0 ? (
              <button
                ref={editRef}
                type="button"
                className={buttonClass}
                onClick={() => setMode({ kind: "edit", value: initialChoice(view.fact) })}
              >
                {t("memory.edit")}
              </button>
            ) : null}
            <button
              ref={deleteRef}
              type="button"
              className={buttonClass}
              onClick={() => setMode({ kind: "confirm" })}
            >
              {t("memory.delete")}
            </button>
          </div>
        ) : null}
      </div>

      {mode.kind === "edit" ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save(mode.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") close("edit");
          }}
        >
          <fieldset className="flex flex-col gap-1 border-0 p-0">
            <legend className="sr-only">{`${t("memory.edit")}: ${view.sentence}`}</legend>
            {choices.map((choice) => (
              <label
                key={choice.value}
                className="flex min-h-(--clay-target) cursor-pointer items-center gap-3 font-ui text-[0.875rem] text-ink"
              >
                <input
                  type="radio"
                  name={`edit-${view.id}`}
                  value={choice.value}
                  checked={mode.value === choice.value}
                  onChange={() => setMode({ kind: "edit", value: choice.value })}
                  className="size-5 accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                <span>{choice.label}</span>
              </label>
            ))}
          </fieldset>
          <div className="flex gap-2">
            <button type="submit" className={primaryClass} disabled={busy || toEdit(view.fact, mode.value) === null}>
              {t("memory.save")}
            </button>
            <button type="button" className={buttonClass} disabled={busy} onClick={() => close("edit")}>
              {t("memory.cancel")}
            </button>
          </div>
        </form>
      ) : null}

      {mode.kind === "confirm" ? (
        <div
          role="group"
          aria-label={view.confirm}
          className="flex flex-col gap-3"
          onKeyDown={(e) => {
            if (e.key === "Escape") close("delete");
          }}
        >
          <p className="font-ui text-[0.875rem] text-ink">{view.confirm}</p>
          <div className="flex gap-2">
            <button type="button" className={primaryClass} disabled={busy} onClick={() => void forget()}>
              {t("memory.confirm.yes")}
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              autoFocus
              onClick={() => close("delete")}
            >
              {t("memory.confirm.no")}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** The Memory_Window, "What I know about you": every Learned_Fact, editable and deletable (Requirements 8 to 10). */
export function MemoryWindow({
  t,
  locale,
  store,
  profileId,
  actions,
  options,
  appTitle,
  lookHost,
  timeZone,
}: MemoryWindowProps) {
  const demoWeek = useDemoWeek();
  const [facts, setFacts] = useState<readonly LearnedFact[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [lineage, setLineage] = useState<VisualLineage>(() => lookHost.getState());
  const [narrow, setNarrow] = useState(false);
  /** Facts forgotten in this session, kept so the row can say so (Requirement 10.1). */
  const [gone, setGone] = useState<readonly { id: string; kind: FactKind }[]>([]);
  const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const load = useCallback(async (): Promise<void> => {
    const records = await readProfileRecords(store, profileId);
    setFacts(listFacts(records, optionsRef.current()));
    setLoaded(true);
  }, [store, profileId]);

  useEffect(() => {
    let live = true;
    const reload = (): void => {
      load().catch(() => {
        if (live) setLoaded(true);
      });
    };
    reload();
    const offs = MEMORY_COLLECTIONS.map((collection) => store.subscribe(profileId, collection, reload));
    return () => {
      live = false;
      for (const off of offs) off();
    };
  }, [store, profileId, load]);

  useEffect(() => lookHost.subscribe(setLineage), [lookHost]);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = (width: number): void => setNarrow(width < MEMORY_ONE_COLUMN_BELOW);
    measure(el.clientWidth || el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) measure(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const model = useMemo(
    () =>
      buildMemoryModel(facts, {
        t,
        locale,
        appTitle,
        generationName: (id) => {
          const genome = lineage.generations.find((g) => g.genome.id === id)?.genome;
          return genome ? (genome.name ?? genome.id) : null;
        },
        ...(timeZone === undefined ? {} : { timeZone }),
      }),
    [facts, t, locale, appTitle, lineage, timeZone],
  );

  const onDelete = useCallback(
    async (view: MemoryFactView): Promise<void> => {
      const result: MemoryActionResult = await actions.deleteFact(view.id);
      if (result.kind === "done") setGone((prev) => [...prev, { id: view.id, kind: view.kind }]);
      await load().catch(() => {});
    },
    [actions, load],
  );

  const onEdit = useCallback(
    async (view: MemoryFactView, value: string): Promise<void> => {
      const edit = toEdit(view.fact, value);
      if (edit === null) return;
      const result = await actions.editFact(view.id, edit);
      if (result.kind === "done") setEdited((prev) => new Set(prev).add(view.id));
      await load().catch(() => {});
    },
    [actions, load],
  );

  const goneIds = useMemo(() => new Set(gone.map((g) => g.id)), [gone]);
  const kinds = FACT_KIND_ORDER.filter(
    (kind) => model.groups.some((g) => g.kind === kind) || gone.some((g) => g.kind === kind),
  );
  const showEmpty = loaded && model.empty && gone.length === 0;

  return (
    <div ref={rootRef} className="flex flex-col gap-4 p-4 text-ink">
      <h2 className="font-display text-[20px]">{t("memory.title")}</h2>
      <p className="font-ui text-[0.9375rem] text-muted">{t("memory.intro")}</p>
      {demoWeek.active ? (
        <p data-testid="simulated-memory" className="font-mono text-[0.75rem] text-muted">
          {t("simulated.memory")}
        </p>
      ) : null}
      {showEmpty ? <p className="font-ui text-[0.9375rem]">{t("memory.empty")}</p> : null}
      {kinds.map((kind) => {
        const group = model.groups.find((g) => g.kind === kind);
        return (
          <section key={kind} aria-label={t(`memory.group.${kind}`)} className="flex flex-col gap-3">
            <h3 className="font-mono text-[0.75rem] uppercase text-muted">{t(`memory.group.${kind}`)}</h3>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {gone
                .filter((g) => g.kind === kind)
                .map((g) => (
                  <li
                    key={g.id}
                    className="rounded-[4px] border border-dashed border-fossil p-4 font-ui text-[0.875rem] text-muted"
                  >
                    <span role="status">{t("memory.gone")}</span>
                  </li>
                ))}
              {(group?.facts ?? [])
                .filter((view) => !goneIds.has(view.id))
                .map((view) => (
                  <FactRow
                    key={view.id}
                    view={view}
                    t={t}
                    narrow={narrow}
                    lineage={lineage}
                    setByYou={edited.has(view.id)}
                    onDelete={onDelete}
                    onEdit={onEdit}
                  />
                ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

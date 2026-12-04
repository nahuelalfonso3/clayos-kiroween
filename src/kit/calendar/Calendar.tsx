import { useMemo, useState, type ReactElement } from "react";
import type { KitPieceComponent, KitRecord } from "../types";
import {
  EmptyState,
  ErrorState,
  Skeleton,
  localDayKey,
  parseRecordInstant,
  readString,
  startOfLocalWeek,
  useTask,
} from "../shared";

const MIN_HEIGHT = 240;

/** App_Content as plain text. */
function display(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

/** The record's `label`, or its `title` when it has no label. */
function recordLabel(record: KitRecord): string {
  const label = display(record["label"]);
  return label !== "" ? label : display(record["title"]);
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

/** The days shown: one week, or whole Monday-start weeks covering the month. */
function periodDays(today: Date, view: "week" | "month"): readonly Date[] {
  if (view === "week") {
    const monday = startOfLocalWeek(today);
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }
  const first = new Date(today.getFullYear(), today.getMonth(), 1);
  const last = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  const start = startOfLocalWeek(first);
  const end = addDays(startOfLocalWeek(last), 6);
  const count = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  // Walk by calendar day so DST shifts never skip or repeat a day.
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

export const Calendar: KitPieceComponent = ({
  block,
  records,
  state,
  endMessage,
  clock,
  t,
  emit,
  retry,
}): ReactElement => {
  const task = useTask(emit);
  const view = readString(block.props, "view", "week") === "month" ? "month" : "week";
  const today = clock.now();
  const todayKey = localDayKey(today);
  const [selected, setSelected] = useState<string | undefined>(undefined);

  const days = periodDays(today, view);
  const periodKey = `${view}:${days[0] ? localDayKey(days[0]) : ""}:${days.length}`;

  const byDay = useMemo(() => {
    const map = new Map<string, KitRecord[]>();
    for (const record of records) {
      const at = parseRecordInstant(record);
      if (!at) continue;
      const key = localDayKey(at);
      const bucket = map.get(key);
      if (bucket) bucket.push(record);
      else map.set(key, [record]);
    }
    return map;
  }, [records]);

  if (state === "loading") return <Skeleton minHeight={MIN_HEIGHT} label={t("kit.loading")} />;
  if (state === "error") return <ErrorState t={t} retry={retry} minHeight={MIN_HEIGHT} />;
  if (state === "ended") return <EmptyState message={endMessage ?? ""} minHeight={MIN_HEIGHT} />;

  const dayKeys = days.map(localDayKey);
  const anyInPeriod = dayKeys.some((key) => (byDay.get(key)?.length ?? 0) > 0);
  const selectedKey = selected !== undefined && dayKeys.includes(selected) ? selected : undefined;
  const selectedRecords = selectedKey !== undefined ? (byDay.get(selectedKey) ?? []) : [];

  return (
    <div key={periodKey} className="flex flex-col gap-3" style={{ minHeight: MIN_HEIGHT }}>
      <div role="grid" aria-label={t("kit.calendar.label")} className="grid grid-cols-7 gap-1">
        {["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((n) => (
          <div
            key={n}
            role="columnheader"
            className="py-1 text-center font-mono text-xs uppercase tracking-wide text-muted"
          >
            {t(`kit.calendar.weekday.${n}`)}
          </div>
        ))}
        {days.map((date) => {
          const key = localDayKey(date);
          const dayRecords = byDay.get(key) ?? [];
          const isToday = key === todayKey;
          const isSelected = key === selectedKey;
          const outside = view === "month" && date.getMonth() !== today.getMonth();
          return (
            <button
              key={key}
              type="button"
              role="gridcell"
              data-day={key}
              data-today={isToday ? "true" : undefined}
              aria-selected={isSelected}
              aria-current={isToday ? "date" : undefined}
              aria-label={isToday ? `${key}, ${t("kit.calendar.today")}` : key}
              onClick={() => {
                task.step();
                setSelected(key);
              }}
              className={`flex min-h-(--clay-target) flex-col items-stretch gap-1 rounded-control border p-1 text-left ${
                isSelected ? "border-accent bg-field" : "border-border bg-surface"
              } ${outside ? "text-muted" : "text-ink"}`}
            >
              <span
                className={`self-start rounded-pill px-1 font-mono text-xs ${
                  isToday ? "bg-accent text-surface" : ""
                }`}
              >
                {date.getDate()}
              </span>
              {dayRecords.map((record) => (
                <span key={record.id} className="truncate text-xs text-ink">
                  {recordLabel(record)}
                </span>
              ))}
            </button>
          );
        })}
      </div>
      {!anyInPeriod ? <p className="text-sm text-muted">{t("kit.empty.calendar")}</p> : null}
      {selectedKey !== undefined ? (
        <section className="flex flex-col gap-1" aria-label={t("kit.calendar.day-records", { day: selectedKey })}>
          <h3 className="font-mono text-xs uppercase tracking-wide text-muted">
            {t("kit.calendar.day-records", { day: selectedKey })}
          </h3>
          {selectedRecords.length === 0 ? (
            <p className="text-sm text-muted">{t("kit.calendar.day-empty")}</p>
          ) : (
            <ul className="flex flex-col">
              {selectedRecords.map((record) => (
                <li key={record.id} className="min-h-(--clay-target) border-b border-border py-2 text-sm text-ink">
                  {recordLabel(record) || t("kit.calendar.untitled")}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
};

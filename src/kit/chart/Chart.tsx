import type { ReactElement } from "react";
import { EmptyState, ErrorState, Skeleton, finiteNumber, localDayKey, parseRecordInstant, readChoice, readNumber, readString } from "../shared";
import type { KitPieceComponent, KitPieceProps, KitRecord } from "../types";

const MIN_HEIGHT = 160;
const BAR_WIDTH = 24;
const GAP = 12;
const PLOT_HEIGHT = 96;
const LABEL_HEIGHT = 20;

export interface ChartBar {
  readonly key: string;
  readonly dayOfMonth: number;
  readonly total: number;
  readonly isToday: boolean;
}

/** One bar per local day, oldest first, the last one being the Clock's day. */
export function buildBars(records: readonly KitRecord[], now: Date, days: number, field: string): readonly ChartBar[] {
  const count = Math.max(1, Math.floor(days));
  const dates: Date[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    dates.push(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i));
  }
  const totals = new Map<string, number>(dates.map((d) => [localDayKey(d), 0]));
  for (const record of records) {
    const instant = parseRecordInstant(record);
    if (instant === undefined) continue;
    const key = localDayKey(instant);
    const current = totals.get(key);
    if (current === undefined) continue;
    const value = finiteNumber(record[field]);
    if (value === undefined) continue;
    totals.set(key, current + value);
  }
  const todayKey = localDayKey(now);
  return dates.map((d) => {
    const key = localDayKey(d);
    return { key, dayOfMonth: d.getDate(), total: totals.get(key) ?? 0, isToday: key === todayKey };
  });
}

export const Chart: KitPieceComponent = ({
  block,
  records,
  state,
  endMessage,
  clock,
  t,
  retry,
}: KitPieceProps): ReactElement => {
  if (state === "loading") return <Skeleton minHeight={MIN_HEIGHT} rows={3} label={t("kit.loading")} />;
  if (state === "error") return <ErrorState t={t} retry={retry} minHeight={MIN_HEIGHT} />;
  if (state === "ended") {
    return (
      <div className="flex items-center rounded-control bg-field p-4 text-sm text-ink" style={{ minHeight: MIN_HEIGHT }}>
        <p>{endMessage ?? ""}</p>
      </div>
    );
  }

  const days = readNumber(block.props, "days", 7);
  const field = readString(block.props, "field", "amount");
  const bars = buildBars(records, clock.now(), days, field);
  const empty = state === "empty" || bars.every((bar) => bar.total === 0);
  if (empty) return <EmptyState message={t("kit.empty.chart")} minHeight={MIN_HEIGHT} />;

  const kind = readChoice(block.props, "kind", ["bars", "line", "progress"], "bars");
  const goalValue = readNumber(block.props, "goal", 0);
  const goal = goalValue > 0 ? goalValue : undefined;
  if (kind === "progress" && goal !== undefined) {
    const today = bars[bars.length - 1]?.total ?? 0;
    const ratio = Math.min(1, Math.max(0, today / goal));
    const radius = 40;
    const circumference = 2 * Math.PI * radius;
    return (
      <figure
        className="m-0 flex items-center gap-4 rounded-control bg-field p-4"
        style={{ minHeight: MIN_HEIGHT }}
        data-chart-kind="progress"
      >
        <svg
          role="img"
          aria-label={t("kit.chart.progress-alt", { total: today, goal })}
          viewBox="0 0 100 100"
          width={112}
          height={112}
        >
          <circle cx={50} cy={50} r={radius} fill="none" strokeWidth={10} style={{ stroke: "var(--clay-color-accent-soft)" }} />
          <circle
            cx={50}
            cy={50}
            r={radius}
            fill="none"
            strokeWidth={10}
            strokeLinecap="round"
            strokeDasharray={`${ratio * circumference} ${circumference}`}
            transform="rotate(-90 50 50)"
            data-progress={String(Math.round(ratio * 100))}
            style={{ stroke: "var(--clay-color-accent)" }}
          />
        </svg>
        <p className="font-mono text-sm text-ink">{t("kit.chart.progress", { total: today, goal })}</p>
      </figure>
    );
  }
  const max = Math.max(...bars.map((bar) => Math.abs(bar.total)), goal ?? 0);
  const width = bars.length * BAR_WIDTH + (bars.length - 1) * GAP;
  const height = PLOT_HEIGHT + LABEL_HEIGHT;
  const summary = bars.map((bar) => t("kit.chart.alt-day", { day: bar.key, total: bar.total })).join(", ");

  return (
    <figure className="m-0 rounded-control bg-field p-4" style={{ minHeight: MIN_HEIGHT }} data-chart-kind={kind === "line" ? "line" : "bars"}>
      <svg
        role="img"
        aria-label={t("kit.chart.alt", { days: bars.length, summary })}
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        style={{ maxHeight: 220 }}
      >
        {kind === "line" ? (
          <polyline
            data-chart-line="true"
            fill="none"
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            style={{ stroke: "var(--clay-color-accent)" }}
            points={bars
              .map((bar, i) => {
                const y = max === 0 ? PLOT_HEIGHT : PLOT_HEIGHT - (Math.abs(bar.total) / max) * PLOT_HEIGHT;
                return `${i * (BAR_WIDTH + GAP) + BAR_WIDTH / 2},${y}`;
              })
              .join(" ")}
          />
        ) : null}
        {goal !== undefined && max > 0 ? (
          <line
            data-goal-line="true"
            x1={0}
            x2={width}
            y1={PLOT_HEIGHT - (goal / max) * PLOT_HEIGHT}
            y2={PLOT_HEIGHT - (goal / max) * PLOT_HEIGHT}
            strokeWidth={1.5}
            strokeDasharray="4 4"
            style={{ stroke: "var(--clay-color-ink)" }}
          />
        ) : null}
        {bars.map((bar, i) => {
          const barHeight = max === 0 ? 0 : (Math.abs(bar.total) / max) * PLOT_HEIGHT;
          const x = i * (BAR_WIDTH + GAP);
          return (
            <g key={bar.key}>
              {kind === "line" ? (
                <circle
                  cx={x + BAR_WIDTH / 2}
                  cy={max === 0 ? PLOT_HEIGHT : PLOT_HEIGHT - (Math.abs(bar.total) / max) * PLOT_HEIGHT}
                  r={bar.isToday ? 4 : 3}
                  data-today={bar.isToday ? "true" : "false"}
                  style={{ fill: bar.isToday ? "var(--clay-color-accent)" : "var(--clay-color-surface)", stroke: "var(--clay-color-accent)" }}
                />
              ) : (
              <rect
                x={x}
                y={PLOT_HEIGHT - barHeight}
                width={BAR_WIDTH}
                height={barHeight}
                rx={4}
                style={{ fill: bar.isToday ? "var(--clay-color-accent)" : "var(--clay-color-accent-soft)" }}
                data-today={bar.isToday ? "true" : "false"}
              />
              )}
              <text
                x={x + BAR_WIDTH / 2}
                y={height - 4}
                textAnchor="middle"
                fontSize={12}
                style={{ fill: "var(--clay-color-muted)", fontFamily: "var(--clay-type-mono)" }}
              >
                {bar.dayOfMonth}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
};

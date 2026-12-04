import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import type { KitPieceComponent, KitPieceProps } from "../types";
import {
  EmptyState,
  ErrorState,
  Icon,
  Skeleton,
  readBoolean,
  useTask,
} from "../shared";

const MIN_HEIGHT = 200;
const TICK_MS = 200;

interface Step {
  readonly label: string;
  readonly seconds: number;
  readonly hint: string;
}

/** Steps with a non-empty `label` and a positive whole number of `seconds`; anything else is dropped. */
function readSteps(props: unknown): readonly Step[] {
  const raw =
    typeof props === "object" && props !== null
      ? (props as Record<string, unknown>)["steps"]
      : undefined;
  if (!Array.isArray(raw)) return [];
  const steps: Step[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== "object" || item === null) continue;
    const entry = item as Record<string, unknown>;
    const { label, seconds, hint } = entry;
    if (typeof label !== "string" || label.trim() === "") continue;
    if (
      typeof seconds !== "number" ||
      !Number.isInteger(seconds) ||
      seconds <= 0
    )
      continue;
    steps.push({ label, seconds, hint: typeof hint === "string" ? hint : "" });
  }
  return steps;
}

const isRest = (step: Step): boolean =>
  step.label.trim().toLowerCase() === "rest";
type Phase = "idle" | "running" | "paused" | "done";

interface Model {
  readonly phase: Phase;
  readonly index: number;
  /** Clock instant (ms) the running step ends; meaningful while running. */
  readonly endAt: number;
  /** Time left in the current step (ms) while idle or paused. */
  readonly remainingMs: number;
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export const Timer: KitPieceComponent = (
  props: KitPieceProps,
): ReactElement => {
  const { block, state, endMessage, clock, t, emit, reportEnd, retry } = props;
  const steps = useMemo(() => readSteps(block.props), [block.props]);
  const autoAdvance = readBoolean(block.props, "autoAdvance", true);
  const task = useTask(emit);

  const first = steps[0];
  const [model, setModel] = useState<Model>({
    phase: "idle",
    index: 0,
    endAt: 0,
    remainingMs: (first?.seconds ?? 0) * 1000,
  });
  const [nowMs, setNowMs] = useState(() => clock.now().getTime());
  const modelRef = useRef(model);

  const reportRef = useRef(reportEnd);
  reportRef.current = reportEnd;
  const finishRef = useRef(task.finish);
  finishRef.current = task.finish;
  const stepsRef = useRef(steps);
  stepsRef.current = steps;
  const autoRef = useRef(autoAdvance);
  autoRef.current = autoAdvance;

  const commit = useCallback((next: Model, now: number): void => {
    modelRef.current = next;
    setModel(next);
    setNowMs(now);
    if (next.phase === "done") {
      reportRef.current("timerDone");
      finishRef.current();
    }
  }, []);

  /** Moves past every step whose end instant is at or before `now`, carrying the overshoot into the next step. */
  const settle = useCallback((current: Model, now: number): Model => {
    let m = current;
    const list = stepsRef.current;
    while (m.phase === "running" && now >= m.endAt) {
      const nextIndex = m.index + 1;
      const next = list[nextIndex];
      if (!next)
        return {
          phase: "done",
          index: m.index,
          endAt: m.endAt,
          remainingMs: 0,
        };
      if (!autoRef.current) {
        return {
          phase: "paused",
          index: nextIndex,
          endAt: 0,
          remainingMs: next.seconds * 1000,
        };
      }
      m = {
        phase: "running",
        index: nextIndex,
        endAt: m.endAt + next.seconds * 1000,
        remainingMs: 0,
      };
    }
    return m;
  }, []);

  const running = model.phase === "running";
  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => {
      const now = clock.now().getTime();
      const current = modelRef.current;
      if (current.phase !== "running") return;
      commit(settle(current, now), now);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [running, clock, commit, settle]);

  if (state === "loading") {
    return (
      <Skeleton minHeight={MIN_HEIGHT} rows={3} label={t("kit.loading")} />
    );
  }
  if (state === "error") {
    return <ErrorState t={t} retry={retry} minHeight={MIN_HEIGHT} />;
  }
  if (state === "ended" || model.phase === "done") {
    return (
      <div
        className="rounded-control bg-field p-4"
        style={{ minHeight: MIN_HEIGHT }}
      >
        <p className="font-display text-xl text-ink">{endMessage ?? ""}</p>
      </div>
    );
  }
  if (state === "empty" || steps.length === 0) {
    return <EmptyState message={t("kit.empty.timer")} minHeight={MIN_HEIGHT} />;
  }

  const index = Math.min(model.index, steps.length - 1);
  const step = steps[index] as Step;
  const onRest = isRest(step);
  const exerciseTotal = steps.filter((s) => !isRest(s)).length;
  const exerciseNumber = steps
    .slice(0, index + 1)
    .filter((s) => !isRest(s)).length;
  const nextStep = onRest
    ? steps.slice(index + 1).find((s) => !isRest(s))
    : steps[index + 1];
  const stepRemainingMs = running
    ? Math.max(0, model.endAt - nowMs)
    : model.remainingMs;
  const laterMs = steps
    .slice(index + 1)
    .reduce((sum, s) => sum + s.seconds * 1000, 0);
  const totalMs = steps.reduce((sum, s) => sum + s.seconds * 1000, 0);
  const totalRemainingMs = stepRemainingMs + laterMs;
  const progress =
    totalMs > 0 ? Math.min(1, Math.max(0, 1 - totalRemainingMs / totalMs)) : 0;

  const start = (): void => {
    task.step();
    const now = clock.now().getTime();
    commit(
      {
        phase: "running",
        index,
        endAt: now + model.remainingMs,
        remainingMs: 0,
      },
      now,
    );
  };
  const pause = (): void => {
    task.step();
    const now = clock.now().getTime();
    const current = modelRef.current;
    commit(
      {
        phase: "paused",
        index: current.index,
        endAt: 0,
        remainingMs: Math.max(0, current.endAt - now),
      },
      now,
    );
  };
  const skip = (): void => {
    task.step();
    const now = clock.now().getTime();
    const current = modelRef.current;
    const next = stepsRef.current[current.index + 1];
    if (!next) {
      commit(
        { phase: "done", index: current.index, endAt: now, remainingMs: 0 },
        now,
      );
      return;
    }
    commit(
      current.phase === "running"
        ? {
            phase: "running",
            index: current.index + 1,
            endAt: now + next.seconds * 1000,
            remainingMs: 0,
          }
        : {
            phase: current.phase,
            index: current.index + 1,
            endAt: 0,
            remainingMs: next.seconds * 1000,
          },
      now,
    );
  };

  const primary =
    model.phase === "running"
      ? { label: t("kit.pause"), icon: "pause" as const, onPress: pause }
      : model.phase === "paused"
        ? { label: t("kit.resume"), icon: "play" as const, onPress: start }
        : { label: t("kit.start"), icon: "play" as const, onPress: start };
  const button =
    "inline-flex items-center gap-2 rounded-control border border-border bg-surface px-4 text-sm text-ink min-h-(--clay-target)";

  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-xs uppercase tracking-wide text-muted">
        {onRest
          ? t("kit.timer.rest")
          : t("kit.timer.exercise", {
              current: exerciseNumber,
              total: exerciseTotal,
            })}
      </p>
      <h3 className="font-display text-3xl text-ink">{step.label}</h3>
      <p className="font-mono text-5xl tabular-nums text-ink" aria-live="off">
        {formatClock(stepRemainingMs)}
      </p>
      {step.hint !== "" ? (
        <p className="text-sm text-muted">{step.hint}</p>
      ) : null}
      {nextStep ? (
        <p className="text-sm text-muted">
          {t("kit.next-up", { label: nextStep.label })}
        </p>
      ) : null}
      <div className="flex flex-col gap-1">
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          className="h-2 w-full overflow-hidden rounded-full"
          style={{ background: "var(--clay-color-accent-soft)" }}
        >
          <div
            className="h-full rounded-full"
            style={{
              width: `${progress * 100}%`,
              background: "var(--clay-color-accent)",
            }}
          />
        </div>
        <p className="font-mono text-xs text-muted">
          {t("kit.timer.total-remaining", {
            time: formatClock(totalRemainingMs),
          })}
        </p>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={primary.onPress} className={button}>
          <Icon name={primary.icon} size={16} />
          {primary.label}
        </button>
        <button type="button" onClick={skip} className={button}>
          <Icon name="skip" size={16} />
          {t("kit.skip")}
        </button>
      </div>
    </div>
  );
};

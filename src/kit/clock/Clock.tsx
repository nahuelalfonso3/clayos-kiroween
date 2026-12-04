import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { zoneLabel } from "../../core/genome/time-zones";
import type { KitPieceComponent, KitPieceProps } from "../types";
import { EmptyState, ErrorState, Skeleton, readBoolean, useTask } from "../shared";
import { clockFace, deviceZone, nextTickDelay } from "./clock-face";

const MIN_HEIGHT = 120;

function readZones(props: unknown): readonly string[] {
  const raw =
    typeof props === "object" && props !== null
      ? (props as Record<string, unknown>)["zones"]
      : undefined;
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).filter((z): z is string => typeof z === "string" && z !== "").slice(0, 4);
}

function readLabels(props: unknown): readonly unknown[] {
  const raw =
    typeof props === "object" && props !== null
      ? (props as Record<string, unknown>)["labels"]
      : undefined;
  return Array.isArray(raw) ? (raw as unknown[]) : [];
}

function isHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

export const Clock: KitPieceComponent = (props: KitPieceProps): ReactElement => {
  const { block, state, endMessage, clock, t, emit, retry, visible = true, locale = "en-GB" } = props;
  const zones = useMemo(() => {
    const list = readZones(block.props);
    return list.length > 0 ? list : [deviceZone()];
  }, [block.props]);
  const labels = readLabels(block.props);
  const hour12 = readBoolean(block.props, "hour12", false);
  const showSeconds = readBoolean(block.props, "showSeconds", false);
  const task = useTask(emit);

  const [nowMs, setNowMs] = useState(() => clock.now().getTime());
  const [docHidden, setDocHidden] = useState(isHidden);

  useEffect(() => {
    const onChange = (): void => setDocHidden(isHidden());
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  const active = visible && !docHidden && state === "ready";
  useEffect(() => {
    if (!active) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = (): void => {
      const now = clock.now().getTime();
      setNowMs(now);
      timer = setTimeout(tick, nextTickDelay(now, showSeconds));
    };
    tick();
    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [active, clock, showSeconds]);

  // taskStarted and taskFinished once on mount (a clock has no task to wait for).
  const announced = useRef(false);
  useEffect(() => {
    if (announced.current) return;
    announced.current = true;
    task.finish();
  }, [task]);

  if (state === "loading") {
    return <Skeleton minHeight={MIN_HEIGHT} rows={2} label={t("kit.loading")} />;
  }
  if (state === "error") {
    return <ErrorState t={t} retry={retry} minHeight={MIN_HEIGHT} />;
  }
  if (state === "ended") {
    return (
      <div className="rounded-control bg-field p-4" style={{ minHeight: MIN_HEIGHT }}>
        <p className="font-display text-xl text-ink">{endMessage ?? ""}</p>
      </div>
    );
  }
  if (state === "empty") {
    return <EmptyState message={t("clock.empty")} minHeight={MIN_HEIGHT} />;
  }

  return (
    <div role="group" className="flex flex-col gap-3">
      {zones.map((zone, i) => {
        const label = typeof labels[i] === "string" && labels[i] !== "" ? (labels[i] as string) : zoneLabel(zone);
        const { text } = clockFace(nowMs, zone, { locale, hour12, showSeconds });
        return (
          <div
            key={`${zone}-${i}`}
            role="group"
            aria-label={t("clock.zone", { label, time: text })}
            className="flex items-baseline justify-between gap-4"
          >
            <span className="text-[0.8125rem] text-muted">{label}</span>
            <span className="font-display text-[32px] tabular-nums text-ink">{text}</span>
          </div>
        );
      })}
    </div>
  );
};

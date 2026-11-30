import { useEffect, useState } from "react";
import type { Clock } from "../../core/time/clock";
import type { Translator } from "../../i18n/translate";
import { EnvironmentChip } from "./EnvironmentChip";
import { formatDate, formatTime, minuteKey } from "./clock-format";

/**
 * Top bar (Requirements 6.1 to 6.5, 26.6): Wordmark, Environment_Chip and the
 * date and time at the right. No Wi-Fi or battery glyph. Time is read only
 * through the injected Clock, once a second, and the display changes when the
 * minute does.
 */
export interface TopBarProps {
  readonly clock: Clock;
  readonly t: Translator;
  /** The instant the Desktop started; the Default_Environment's start time. */
  readonly startedAt: Date;
  /** IANA zone; the device's zone when omitted. */
  readonly timeZone?: string;
  /** Time_Recovered_Counter label (an estimate); hidden when absent. */
  readonly timeRecovered?: string | null;
}

export function TopBar({ clock, t, startedAt, timeZone, timeRecovered }: TopBarProps) {
  const [now, setNow] = useState<Date>(() => clock.now());

  useEffect(() => {
    const tick = () => {
      const next = clock.now();
      setNow((prev) => (minuteKey(prev) === minuteKey(next) ? prev : next));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [clock]);

  return (
    <header className="flex h-12 shrink-0 items-center justify-between px-4 font-ui text-[14px] text-ink">
      <div className="flex items-center gap-3">
        <span className="font-display text-[20px]">{t("topbar.wordmark")}</span>
        <EnvironmentChip
          name={t("environment.default.name")}
          since={t("environment.default.since", { time: formatTime(startedAt, timeZone) })}
        />
      </div>
      <div className="flex items-center gap-3 text-[13px]">
        {timeRecovered ? (
          <span data-testid="time-recovered" className="font-mono text-[12px] text-muted">
            {timeRecovered}
          </span>
        ) : null}
        <span>{formatDate(now, timeZone)}</span>
        <span className="font-mono">{formatTime(now, timeZone)}</span>
      </div>
    </header>
  );
}

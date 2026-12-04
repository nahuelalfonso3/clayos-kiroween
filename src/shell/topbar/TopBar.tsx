import { useEffect, useRef, useState } from "react";
import type { Clock } from "../../core/time/clock";
import type { Translator } from "../../i18n/translate";
import type { EnvironmentId } from "../../core/environments";
import type { EnvironmentView } from "../environments/environment-host";
import { EnvironmentMenu } from "../environments/EnvironmentMenu";
import { EnvironmentChip } from "./EnvironmentChip";
import { useDemoWeek } from "../week/demo-week-context";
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
  /** The Environment_Host's view: Current_Environment, pin and Switch_Reason. */
  readonly environment?: EnvironmentView;
  readonly onPin?: (env: EnvironmentId) => void;
  readonly onUnpin?: () => void;
  /** Until the Desktop passes `environment`: the start of the Everyday fallback. */
  readonly startedAt?: Date;
  /** IANA zone; the device's zone when omitted. */
  readonly timeZone?: string;
  /** BCP 47 locale for the date and time; en-GB when omitted. */
  readonly locale?: string;
  /** Time_Recovered_Counter label (an estimate); hidden when absent. */
  readonly timeRecovered?: string | null;
  /** Opens the Launcher; the search button shows only when given. */
  readonly onSearch?: () => void;
}

export function TopBar({ clock, t, environment, onPin, onUnpin, startedAt, timeZone, locale, timeRecovered, onSearch }: TopBarProps) {
  const demoWeek = useDemoWeek();
  const [open, setOpen] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const current: EnvironmentId = environment?.state.current ?? "everyday";
  const sessionStart = startedAt ?? clock.now();
  const envSince = environment ? new Date(environment.state.since) : null;
  // A seeded `since` older than a day would read as "Night since 9:00" at 0:46: show the session start.
  const sinceDate =
    envSince && clock.now().getTime() - envSince.getTime() <= 24 * 3_600_000 ? envSince : sessionStart;
  const pin = environment?.state.pin ?? null;
  const name = t(`environment.name.${current}`);
  const sinceTime = formatTime(sinceDate, timeZone, locale);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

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
    <header className="flex h-12 shrink-0 items-center justify-between bg-(--clay-wallpaper-plate) px-4 font-ui text-[0.875rem] text-ink">
      <div className="flex items-center gap-3">
        <span className="font-display text-[20px]">{t("topbar.wordmark")}</span>
        <div ref={wrapRef} className="relative">
          <EnvironmentChip
            ref={chipRef}
            environment={current}
            name={name}
            since={t("environment.since", { time: sinceTime })}
            label={t("environment.chip", { name, time: sinceTime })}
            pinned={pin !== null}
            pinnedLabel={t("environment.pinned")}
            expanded={open}
            onToggle={() => setOpen((v) => !v)}
          />
          {open ? (
            <EnvironmentMenu
              t={t}
              reason={environment?.reason ?? null}
              pin={pin}
              onPin={(env) => onPin?.(env)}
              onUnpin={() => onUnpin?.()}
              onClose={(returnFocus) => {
                setOpen(false);
                if (returnFocus) chipRef.current?.focus();
              }}
            />
          ) : null}
        </div>
      </div>
      <div className="flex items-center gap-3 text-[0.8125rem]">
        {timeRecovered ? (
          <span data-testid="time-recovered" className="font-mono text-[0.75rem] text-ink">
            {demoWeek.active ? `${t("simulated.label")} · ${timeRecovered}` : timeRecovered}
          </span>
        ) : null}
        {onSearch ? (
          <button
            type="button"
            aria-label={t("topbar.search")}
            onClick={onSearch}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-ink hover:bg-accent-soft"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m20 20-4.2-4.2" />
            </svg>
          </button>
        ) : null}
        <span className="max-[479px]:hidden">{formatDate(now, timeZone, locale)}</span>
        <span className="font-mono">{formatTime(now, timeZone, locale)}</span>
      </div>
    </header>
  );
}

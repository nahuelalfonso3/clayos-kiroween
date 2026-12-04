import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { DEMO_PROFILE_ID } from "../../core/store";
import type { Translator } from "../../i18n/translate";
import { importCalendarFile, removeCalendar, type CalendarImportDeps } from "../environments/calendar-import";
import type { EnvironmentHost } from "../environments/environment-host";
import { useEnvironmentHost } from "../environments/useEnvironmentHost";
import { useI18n } from "../i18n/I18nProvider";
import { PairPanel } from "../sync/PairPanel";
import type { PairingHost } from "../sync/pairing-host";
import type { SettingsHost } from "./settings-host";

/** Work_Area width below which the window is one column (Requirement 20.5). */
export const SETTINGS_ONE_COLUMN_BELOW = 640;

export interface SettingsWindowProps {
  t: Translator;
  locale: string;
  timeZone: string;
  settingsHost: SettingsHost;
  environmentHost: EnvironmentHost;
  /** What `importCalendarFile` needs besides the host; `host` is taken from `environmentHost`. */
  calendar: Omit<CalendarImportDeps, "host">;
  profileId: string;
  /** True when this device has an Own_Profile. */
  hasOwnProfile: boolean;
  onStartOwn: () => void;
  onBackToDemo: () => void;
  onOpenOwn: () => void;
  onOpenMemory: () => void;
  onOpenShare: () => void;
  /** Shows the Judge_Tour card again; the stored record stays dismissed. */
  onShowTour?: () => void;
  /** The Live_Phone pairing; absent where syncing is not wired (the section is not drawn). */
  pairingHost?: PairingHost;
}

const buttonClass =
  "flex min-h-(--clay-target) min-w-11 cursor-pointer items-center justify-center rounded-[4px] border border-border bg-surface px-4 font-ui text-[0.875rem] text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const sectionClass = "flex flex-col gap-3 border-t border-border pt-4";
const headingClass = "font-display text-[1.0625rem]";

/** The Settings_Window: system mode, calendar, profile, and the way to Memory and Share. */
export function SettingsWindow(props: SettingsWindowProps) {
  const { t, locale, timeZone, settingsHost, environmentHost, calendar, profileId } = props;
  const settings = useSyncExternalStore(settingsHost.subscribe, settingsHost.get, settingsHost.get);
  const { setting: languageSetting, setSetting } = useI18n();
  const env = useEnvironmentHost(environmentHost);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [narrow, setNarrow] = useState(false);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = (width: number): void => setNarrow(width < SETTINGS_ONE_COLUMN_BELOW);
    measure(el.clientWidth || el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) measure(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const onFile = (file: File | undefined): void => {
    if (!file) return;
    void importCalendarFile(file, { ...calendar, host: environmentHost });
  };

  const importedOn = env.lastImport
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(new Date(env.lastImport.at))
    : null;

  const onDemo = profileId === DEMO_PROFILE_ID;
  const row = `flex gap-3 ${narrow ? "flex-col" : "flex-row flex-wrap items-center"}`;

  return (
    <div ref={rootRef} className="flex flex-col gap-5 p-4 text-ink">
      <h2 className="font-display text-[20px]">{t("settings.title")}</h2>

      <fieldset className="flex flex-col gap-2">
        <legend className={headingClass}>{t("settings.mode.label")}</legend>
        {(["focused", "free"] as const).map((mode) => (
          <label
            key={mode}
            className="flex min-h-(--clay-target) cursor-pointer items-center gap-3 font-ui text-[0.875rem] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent"
          >
            <input
              type="radio"
              name="system-mode"
              value={mode}
              checked={settings.systemMode === mode}
              onChange={() => settingsHost.setSystemMode(mode)}
              className="h-5 w-5 accent-accent"
            />
            <span>{t(mode === "focused" ? "settings.mode.focused" : "settings.mode.free")}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className={headingClass}>{t("settings.language.label")}</legend>
        {(["system", "en", "es"] as const).map((choice) => (
          <label
            key={choice}
            className="flex min-h-(--clay-target) cursor-pointer items-center gap-3 font-ui text-[0.875rem] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent"
          >
            <input
              type="radio"
              name="language-setting"
              value={choice}
              checked={languageSetting === choice}
              onChange={() => void setSetting(choice)}
              className="h-5 w-5 accent-accent"
            />
            <span lang={choice === "system" ? undefined : choice}>{t(`settings.language.${choice}`)}</span>
          </label>
        ))}
      </fieldset>

      <section aria-label={t("calendar.import")} className={sectionClass}>
        <p className="font-ui text-[0.875rem]">
          {env.lastImport && importedOn
            ? t("calendar.status", { count: env.blocks.length, date: importedOn })
            : t("calendar.status.none")}
        </p>
        <div className={row}>
          <button type="button" className={buttonClass} onClick={() => fileRef.current?.click()}>
            {t("calendar.import")}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".ics,text/calendar"
            hidden
            tabIndex={-1}
            aria-label={t("calendar.import")}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              onFile(file);
            }}
          />
          {env.lastImport || env.blocks.length > 0 ? (
            <button type="button" className={buttonClass} onClick={() => void removeCalendar({ host: environmentHost })}>
              {t("calendar.remove")}
            </button>
          ) : null}
        </div>
      </section>

      <section aria-label={t("profile.start")} className={sectionClass}>
        {onDemo && !props.hasOwnProfile ? (
          <>
            <p className="font-ui text-[0.875rem] text-muted">{t("profile.start.line")}</p>
            <button type="button" className={buttonClass} onClick={props.onStartOwn}>
              {t("profile.start")}
            </button>
          </>
        ) : null}
        {onDemo && props.hasOwnProfile ? (
          <button type="button" className={buttonClass} onClick={props.onOpenOwn}>
            {t("profile.open-own")}
          </button>
        ) : null}
        {!onDemo ? (
          <button type="button" className={buttonClass} onClick={props.onBackToDemo}>
            {t("profile.back-to-demo")}
          </button>
        ) : null}
      </section>

      {props.pairingHost ? (
        <PairPanel
          t={t}
          locale={locale}
          host={props.pairingHost}
          profileId={profileId}
          onStartOwn={props.onStartOwn}
        />
      ) : null}

      <div className={`${sectionClass} ${narrow ? "flex-col" : "flex-row"}`}>
        <button type="button" className={buttonClass} onClick={props.onOpenMemory}>
          {t("settings.open-memory")}
        </button>
        <button type="button" className={buttonClass} onClick={props.onOpenShare}>
          {t("settings.open-share")}
        </button>
        {props.onShowTour ? (
          <button type="button" className={buttonClass} onClick={props.onShowTour}>
            {t("settings.show-tour")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

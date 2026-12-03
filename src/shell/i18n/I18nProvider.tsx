import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { DEMO_PROFILE_ID } from "../../core/store";
import {
  CATALOGS,
  localeFor,
  resolveUiLanguage,
  type LanguageSetting,
  type LocalePurpose,
  type UiLanguage,
} from "../../i18n";
import { createTranslator, type Translator } from "../../i18n/translate";
import type { DeviceRecordStore } from "../profile/device-record";

export interface I18nValue {
  lang: UiLanguage;
  locale: (purpose?: LocalePurpose) => string;
  t: Translator;
  setting: LanguageSetting;
  setSetting(setting: LanguageSetting): Promise<void>;
}

export interface I18nProviderProps {
  device: DeviceRecordStore;
  navigatorLanguage: string | undefined;
  initial?: LanguageSetting;
  /** A language fixed by the caller (the `?lang=` query of the kit gallery); the Device_Record is not read. */
  forced?: UiLanguage;
  /** Catalog key of `document.title`; `os.title` by default. */
  titleKey?: string;
  children: ReactNode;
}

const DEFAULT_VALUE: I18nValue = {
  lang: "en",
  t: createTranslator(CATALOGS.en),
  locale: (purpose) => localeFor("en", purpose),
  setting: "en",
  setSetting: async () => {},
};
const I18nContext = createContext<I18nValue>(DEFAULT_VALUE);

/**
 * Holds the UI_Language for the island. The Device_Record's `language` is read once at boot;
 * a change re-renders every consumer without touching windows or the store.
 */
export function I18nProvider({
  device,
  navigatorLanguage,
  initial = "system",
  forced,
  titleKey = "os.title",
  children,
}: I18nProviderProps): ReactElement {
  const [setting, setSettingState] = useState<LanguageSetting>(forced ?? initial);
  // Set once the user picks a language, so a slow boot read never overrides the choice.
  const chosen = useRef(false);

  useEffect(() => {
    if (forced) return;
    let cancelled = false;
    void device
      .read()
      .then((record) => {
        if (cancelled || chosen.current) return;
        setSettingState(record?.language ?? "system");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [device]);

  const lang = resolveUiLanguage(setting, navigatorLanguage);
  const t = useMemo(() => createTranslator(CATALOGS[lang]), [lang]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t(titleKey);
  }, [lang, t, titleKey]);

  const setSetting = useCallback(
    async (next: LanguageSetting): Promise<void> => {
      chosen.current = true;
      setSettingState(next);
      try {
        const current = await device.read();
        await device.write({
          format: 1,
          activeProfileId: current?.activeProfileId ?? DEMO_PROFILE_ID,
          ownProfileId: current?.ownProfileId ?? null,
          language: next,
        });
      } catch {
        // A failed write keeps the language for this session.
      }
    },
    [device],
  );

  const value = useMemo<I18nValue>(
    () => ({ lang, t, setting, setSetting, locale: (purpose) => localeFor(lang, purpose) }),
    [lang, t, setting, setSetting],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  // Without a provider (a bare component in a test or a static page) the language is English.
  return useContext(I18nContext);
}

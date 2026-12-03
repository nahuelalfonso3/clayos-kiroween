import { useMemo, type ReactElement } from "react";
import { GallerySection } from "../../kit/gallery";
import { parseVisualGenome, type VisualGenome } from "../../core/visual";
import { UI_LANGUAGES, type UiLanguage } from "../../i18n";
import { createDeviceRecordStore } from "../profile/device-record";
import { I18nProvider, useI18n } from "../i18n/I18nProvider";

/** The `?lang=es|en` query of /os/kit; anything else defers to the Device_Record. */
export function languageFromSearch(search: string): UiLanguage | undefined {
  const value = new URLSearchParams(search).get("lang");
  return UI_LANGUAGES.find((lang) => lang === value);
}

function Sections({ genomes }: { readonly genomes: readonly VisualGenome[] }): ReactElement {
  const { t } = useI18n();
  return (
    <>
      <h1 className="p-6 font-display text-4xl">{t("gallery.title")}</h1>
      {genomes.map((genome) => (
        <GallerySection key={genome.id} genome={genome} t={t} />
      ))}
    </>
  );
}

export interface KitGalleryProps {
  /** Visual genomes as plain JSON; each is parsed again here. */
  readonly genomes: readonly unknown[];
}

/**
 * The kit gallery island. Language: `?lang=` first, then the Device_Record, then the navigator.
 * The provider sets `<html lang>` and the document title.
 */
export function KitGallery({ genomes }: KitGalleryProps): ReactElement {
  const parsed = genomes.flatMap((raw) => {
    const result = parseVisualGenome(raw);
    return result.ok ? [result.value] : [];
  });
  const device = useMemo(() => createDeviceRecordStore(), []);
  const forced = languageFromSearch(globalThis.location?.search ?? "");
  return (
    <I18nProvider
      device={device}
      navigatorLanguage={globalThis.navigator?.language}
      titleKey="gallery.title"
      {...(forced ? { forced } : {})}
    >
      <Sections genomes={parsed} />
    </I18nProvider>
  );
}

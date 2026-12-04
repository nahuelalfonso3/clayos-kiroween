import type { CSSProperties } from "react";
import { toCssVariables, toWallpaperVariables, type VisualGenome } from "../../core/visual";
import type { Translator } from "../../i18n/translate";

export interface LivePreviewProps {
  t: Translator;
  previewed: VisualGenome;
}

/**
 * The Live_Preview: static markup under the Previewed_Genome's variables. It renders no
 * Kit piece and holds no focusable control, so it emits no Kit_Event and `inert` keeps
 * every child out of focus.
 */
export function LivePreview({ t, previewed }: LivePreviewProps) {
  const style = { ...toCssVariables(previewed), ...toWallpaperVariables(previewed) } as CSSProperties;
  return (
    <div
      data-clay-theme-scope=""
      data-testid="live-preview"
      // React 19 forwards the boolean to the DOM attribute.
      inert
      aria-hidden="true"
      style={style}
      className="overflow-hidden rounded-window border border-border bg-ground text-ink shadow-(--clay-shadow-window)"
    >
      <div className="flex h-10 items-center justify-between border-b border-border bg-surface px-4">
        <span className="font-display text-[1.0625rem]">ClayOS</span>
        <span className="font-mono text-[0.75rem] text-muted">{t("visual.preview.environment")}</span>
      </div>
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-col gap-4 sm:flex-row">
          <div className="flex flex-1 flex-col gap-3 rounded-window border border-border bg-surface p-4">
            <div className="flex items-center justify-between">
              <span className="font-ui text-[0.875rem] font-semibold">{t("visual.preview.window")}</span>
              <span className="font-mono text-[0.75rem] text-muted">{t("visual.preview.gen")}</span>
            </div>
            <div className="flex flex-col items-center gap-1 rounded-control border border-border bg-ground p-4">
              <span className="font-display text-[32px] leading-none">{t("visual.preview.line1")}</span>
              <span className="font-mono text-[0.75rem] text-muted">{t("visual.preview.line2")}</span>
            </div>
            <div className="flex gap-3">
              <span className="flex h-9 flex-1 items-center justify-center rounded-control border border-border bg-surface font-ui text-[0.8125rem]">
                {t("visual.preview.pause")}
              </span>
              <span className="flex h-9 flex-1 items-center justify-center rounded-control bg-accent font-ui text-[0.8125rem] text-on-accent">
                {t("visual.preview.skip")}
              </span>
            </div>
          </div>
          <div className="flex flex-col gap-1 self-start rounded-control border border-border bg-surface p-4 sm:w-2/5">
            <span className="font-ui text-[0.8125rem] font-semibold">
              {t("visual.preview.notification.title")}
            </span>
            <span className="font-ui text-[0.75rem] text-muted">
              {t("visual.preview.notification.reason")}
            </span>
          </div>
        </div>
        <div className="mx-auto flex h-12 w-full max-w-md items-center gap-3 rounded-full border border-border bg-field px-4">
          <span className="size-3 rounded-full bg-accent" />
          <span className="font-ui text-[0.875rem] text-muted">{t("visual.preview.request")}</span>
        </div>
        <div className="flex justify-center gap-3">
          <span className="size-8 rounded-control border border-border bg-ground" />
          <span className="size-8 rounded-control border border-border bg-accent-soft" />
          <span className="size-8 rounded-control border border-border bg-ink" />
          <span className="size-8 rounded-control border border-dashed border-border bg-surface" />
        </div>
      </div>
    </div>
  );
}

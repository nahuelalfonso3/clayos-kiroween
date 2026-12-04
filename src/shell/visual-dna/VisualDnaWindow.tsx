import { useMemo, useState, type ReactNode } from "react";
import type { GeneTileId } from "../../core/visual";
import type { Translator } from "../../i18n/translate";
import { AskMutation } from "./AskMutation";
import { GeneEditor } from "./GeneEditor";
import { GenerationsList } from "./GenerationsList";
import { GenesGrid } from "./GenesGrid";
import { LivePreview } from "./LivePreview";
import type { LookHost } from "./look-host";
import { useLookHost } from "./useLookHost";
import { buildVisualDnaModel } from "./visual-dna-model";

export interface VisualDnaWindowProps {
  host: LookHost;
  t: Translator;
  locale: string;
  /** True when the Work_Area is narrower than 640px: one column. */
  narrow: boolean;
}

/** The Visual_DNA_Window: the system's own genome, shown, previewed and edited. */
export function VisualDnaWindow({ host, t, locale, narrow }: VisualDnaWindowProps) {
  const lineage = useLookHost(host);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [draft, setDraft] = useState<unknown>(null);
  const [openTile, setOpenTile] = useState<GeneTileId | null>(null);

  const model = useMemo(
    () => buildVisualDnaModel(lineage, { t, locale, hoverId, draft }),
    [lineage, t, locale, hoverId, draft],
  );
  const current = lineage.generations.find((g) => g.genome.id === lineage.currentId)?.genome;

  const preview: ReactNode = <LivePreview key="preview" t={t} previewed={model.previewed} />;
  const why: ReactNode = (
    <p key="why" data-testid="visual-why" className="font-ui text-[0.9375rem] text-muted">
      <strong className="font-semibold text-ink">{t("visual.why.label")}</strong> · {model.why}
    </p>
  );
  const generations: ReactNode = (
    <GenerationsList
      key="generations"
      t={t}
      cards={model.cards}
      onRestore={(id) => host.restore(id)}
      onHover={setHoverId}
    />
  );
  const ask: ReactNode = <AskMutation key="ask" t={t} locale={locale} host={host} />;
  const genes: ReactNode = (
    <div key="genes" className="flex flex-col gap-4">
      <GenesGrid
        t={t}
        tiles={model.tiles}
        openTile={openTile}
        onOpen={(id) => setOpenTile((prev) => (prev === id ? null : id))}
      />
      {openTile !== null && current ? (
        <GeneEditor
          t={t}
          locale={locale}
          genome={current}
          tile={openTile}
          host={host}
          onDraft={setDraft}
          onClose={() => setOpenTile(null)}
        />
      ) : null}
    </div>
  );

  return (
    <div
      data-testid="visual-dna-window"
      data-layout={narrow ? "one-column" : "two-column"}
      className="flex h-full flex-col gap-8 overflow-y-auto bg-ground p-6 text-ink"
    >
      <header className="flex max-w-2xl flex-col gap-3">
        <p className="font-mono text-[0.8125rem] tracking-widest text-muted uppercase">{t("visual.eyebrow")}</p>
        <h1 className="font-display text-[46px] leading-none">{t("visual.title")}</h1>
        <p className="font-ui text-[0.9375rem] text-muted">{t("visual.intro")}</p>
      </header>
      {narrow ? (
        <div className="flex flex-col gap-6">
          {preview}
          {why}
          {ask}
          {generations}
          {genes}
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-start gap-8">
          <div className="flex flex-col gap-6">
            {ask}
            {generations}
          </div>
          <div className="flex flex-col gap-6">
            {preview}
            {why}
            {genes}
          </div>
        </div>
      )}
    </div>
  );
}

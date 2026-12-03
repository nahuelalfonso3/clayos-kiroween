import { useMemo, type ReactElement } from "react";
import type { KitPieceComponent, KitPieceProps } from "../types";
import { EmptyState, ErrorState, Skeleton, readChoice, readString } from "../shared";
import { renderTemplate } from "./template";

const MIN_HEIGHT = 56;

export const Text: KitPieceComponent = (props: KitPieceProps): ReactElement => {
  const { block, records, state, endMessage, clock, t, retry } = props;
  const template = readString(block.props, "template", "");
  const locale = readString(block.props, "locale", "en");
  const hasTemplate = template.trim() !== "";

  const rendered = useMemo(
    () => (hasTemplate ? renderTemplate(template, records, block.reads, clock, locale) : ""),
    [hasTemplate, template, records, block.reads, clock, locale],
  );

  if (state === "loading") {
    return <Skeleton minHeight={MIN_HEIGHT} rows={1} label={t("kit.loading")} />;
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
  if (state === "empty" || !hasTemplate) {
    return <EmptyState message={t("kit.empty.text")} minHeight={MIN_HEIGHT} />;
  }

  if (readChoice(block.props, "style", ["plain", "stat"], "plain") === "stat") {
    const split = rendered.lastIndexOf(": ");
    const label = split > 0 ? rendered.slice(0, split) : "";
    const value = split > 0 ? rendered.slice(split + 2) : rendered;
    return (
      <div data-text-style="stat" className="flex flex-col gap-1">
        <p className="font-display text-5xl leading-none text-ink">{value}</p>
        {label !== "" ? <p className="text-sm text-muted">{label}</p> : null}
      </div>
    );
  }
  return <p className="font-display text-xl text-ink">{rendered}</p>;
};

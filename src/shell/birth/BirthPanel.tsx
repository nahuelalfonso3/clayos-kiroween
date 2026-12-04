import type { ReactNode } from "react";
import type { Translator } from "../../i18n/translate";
import type { BirthView } from "./birth-handler";

/** Draws the Forming_State and the not-yet answer of a Birth_Window. A born genome is drawn by the Desktop. */
export function BirthPanel({ view, t }: { readonly view: BirthView; readonly t: Translator }): ReactNode {
  const { state } = view;
  if (state.phase === "forming" && view.growing !== undefined) {
    return (
      <div className="p-6" role="status">
        <h2 className="font-display text-[26px] text-ink">{t("birth.growing.title")}</h2>
        <p className="mt-2 text-[0.9375rem] text-muted">{t("birth.growing.line")}</p>
      </div>
    );
  }
  if (state.phase === "forming") {
    return (
      <div className="p-6" role="status">
        <h2 className="font-display text-[26px] text-ink">{t("birth.forming.title")}</h2>
        <p className="mt-2 text-[0.9375rem] text-muted">{t("birth.forming.line")}</p>
      </div>
    );
  }
  if (state.phase === "not-yet") {
    const { answer, savedId } = state;
    return (
      <div className="p-6">
        <h2 className="font-display text-[26px] text-ink">{t("birth.not-yet.title")}</h2>
        <p className="mt-2 text-[0.9375rem] text-ink">{answer.explanation}</p>
        <p className="mt-2 text-[0.9375rem] text-muted">{answer.needs}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {view.onClosest ? (
            <button
              type="button"
              onClick={view.onClosest}
              className="min-h-(--clay-target) rounded-[10px] bg-accent px-4 text-[0.875rem] text-on-accent"
            >
              {t("birth.closest")}
            </button>
          ) : null}
        </div>
        {savedId !== null ? (
          <p className="mt-4 flex flex-wrap items-center gap-3 text-[0.8125rem] text-muted">
            <span>{t("birth.unborn-saved")}</span>
            {view.onUndoSaved ? (
              <button type="button" onClick={view.onUndoSaved} className="min-h-(--clay-target) px-2 text-accent underline">
                {t("birth.undo")}
              </button>
            ) : null}
          </p>
        ) : null}
      </div>
    );
  }
  return null;
}

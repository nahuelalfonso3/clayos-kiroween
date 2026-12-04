import { useState, type ReactElement } from "react";
import type { KitPieceProps } from "../types";
import { Icon } from "./Icon";
import { useKeystrokeBurst } from "./use-keystroke-burst";

export interface FindFieldProps {
  readonly t: KitPieceProps["t"];
  readonly emit: KitPieceProps["emit"];
  /** Called on every change so the piece can filter its records. */
  readonly onQuery: (query: string) => void;
  /** Called on the first keystroke of a burst, so the piece can open its task. */
  readonly onInteract?: () => void;
}

/** A text field that filters records and emits one `search` per Keystroke_Burst. */
export function FindField({ t, emit, onQuery, onInteract }: FindFieldProps): ReactElement {
  const [value, setValue] = useState("");
  const keystroke = useKeystrokeBurst(() => emit({ type: "search" }));

  return (
    <label className="flex items-center gap-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent rounded-control border border-border bg-field px-3 min-h-(--clay-target) text-muted">
      <Icon name="search" size={16} />
      <span className="sr-only">{t("kit.find")}</span>
      <input
        type="text"
        value={value}
        placeholder={t("kit.find.placeholder")}
        onChange={(event) => {
          const next = event.target.value;
          setValue(next);
          onQuery(next);
          onInteract?.();
          keystroke();
        }}
        className="min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted"
      />
    </label>
  );
}

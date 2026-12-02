import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Clock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";

/**
 * Request bar (Requirements 9.1 to 9.6, 9.8): one field and three suggestion
 * chips. It only reports what the user asked for; the Desktop delivers the
 * event to its Request_Handler. The mic button is deferred to the voice spec.
 */
export interface RequestEvent {
  readonly text: string;
  readonly source: "typed" | "suggestion";
  readonly at: Date;
}

export interface RequestBarProps {
  readonly clock: Clock;
  readonly onRequest: (event: RequestEvent) => void;
}

/** Lets the New_App_Tile move focus into the field. */
export interface RequestBarHandle {
  focus(): void;
}

const t = createTranslator(en);
const MAX_LENGTH = 500;
const SUGGESTION_KEYS = [
  "request-bar.suggestion-1",
  "request-bar.suggestion-2",
  "request-bar.suggestion-3",
] as const;

export const RequestBar = forwardRef<RequestBarHandle, RequestBarProps>(function RequestBar(
  { clock, onRequest },
  ref,
) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }), []);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = value.trim();
    if (text === "") return;
    onRequest({ text, source: "typed", at: clock.now() });
    setValue("");
  };

  return (
    <div className="mx-auto flex w-[min(640px,calc(100vw-32px))] flex-col gap-2 font-ui text-ink">
      <form
        onSubmit={submit}
        className="flex h-16 items-center gap-3 rounded-full border border-border bg-field pr-2 pl-5 shadow-(--clay-shadow-window) focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent"
      >
        <span aria-hidden="true" className="size-3 shrink-0 rounded-full bg-accent" />
        <input
          ref={inputRef}
          type="text"
          value={value}
          maxLength={MAX_LENGTH}
          onChange={(e) => setValue(e.target.value)}
          placeholder={t("request-bar.placeholder")}
          aria-label={t("request-bar.label")}
          className="h-11 min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-muted "
        />
        <button
          type="submit"
          className="h-11 shrink-0 rounded-full bg-accent px-5 text-[14px] text-on-accent"
        >
          {t("request-bar.submit")}
        </button>
      </form>
      <ul className="flex flex-wrap justify-center gap-2">
        {SUGGESTION_KEYS.map((key) => {
          const text = t(key);
          return (
            <li key={key}>
              <button
                type="button"
                onClick={() => onRequest({ text, source: "suggestion", at: clock.now() })}
                className="min-h-11 rounded-full border border-border bg-surface px-4 text-[13px] text-ink"
              >
                {text}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
});

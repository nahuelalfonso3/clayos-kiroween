import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import type { Clock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { PIECE_DEMO_READY } from "../../ai/bundled-cache";
import { useI18n } from "../i18n/I18nProvider";
import { VoiceButton } from "./VoiceButton";
import {
  createSpeechAdapter,
  detectSpeech,
  VOICE_IDLE,
  voiceReducer,
  type SpeechAdapter,
  type VoiceEvent,
  type VoiceState,
} from "./voice-session";

/**
 * Request bar (Requirements 9.1 to 9.6, 9.8): one field and three suggestion
 * chips. It only reports what the user asked for; the Desktop delivers the
 * event to its Request_Handler. The mic button shows only when the browser has speech recognition;
 * recognized text lands in the field and is never sent on its own (Requirements 7.1 to 7.5).
 */
export interface RequestEvent {
  readonly text: string;
  readonly source: "typed" | "suggestion";
  readonly at: Date;
}

export interface RequestBarProps {
  readonly clock: Clock;
  readonly onRequest: (event: RequestEvent) => void;
  /** Injectable for tests. Omitted: built from the browser's Speech_API; `null`: no voice. */
  readonly speech?: SpeechAdapter | null;
  /** Focus the field on mount. */
  readonly autoFocus?: boolean;
  /** Called with the field text on every change (typing, voice). */
  readonly onQueryChange?: (text: string) => void;
  /** Called for ArrowUp, ArrowDown and Enter in the field; the handler may preventDefault to claim the key. */
  readonly onKeyNav?: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** "bar" (default) is the pill with chips; "launcher" is the borderless field row inside the Launcher card. */
  readonly variant?: "bar" | "launcher";
}

/** Lets the New_App_Tile move focus into the field. */
export interface RequestBarHandle {
  focus(): void;
}

const MAX_LENGTH = 500;
const SUGGESTION_KEYS = [
  "request-bar.suggestion-1",
  "request-bar.suggestion-2",
  "request-bar.suggestion-3",
] as const;

/** The Suggestion_Chip keys in order, with the piece suggestion when its demo is ready. */
export function suggestionKeys(): readonly (typeof SUGGESTION_KEYS)[number][] | readonly string[] {
  return PIECE_DEMO_READY ? [...SUGGESTION_KEYS, "request-bar.suggestion-piece"] : SUGGESTION_KEYS;
}

/** The English request sent for a suggestion key, so the Response_Cache matches in every language. */
export function suggestionRequestText(key: string, fallback: string): string {
  return (en as Record<string, string>)[key] ?? fallback;
}

export const RequestBar = forwardRef<RequestBarHandle, RequestBarProps>(function RequestBar(
  { clock, onRequest, speech, autoFocus, onQueryChange, onKeyNav, variant = "bar" },
  ref,
) {
  const { t, lang } = useI18n();
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const adapter = useMemo<SpeechAdapter | null>(() => {
    if (speech !== undefined) return speech;
    const ctor = detectSpeech(globalThis);
    return ctor ? createSpeechAdapter(ctor) : null;
  }, [speech]);
  const [voice, setVoice] = useState<VoiceState>(VOICE_IDLE);
  const voiceRef = useRef<VoiceState>(VOICE_IDLE);
  const valueRef = useRef("");
  valueRef.current = value;

  const handleVoice = useCallback(
    (event: VoiceEvent) => {
      const step = voiceReducer(voiceRef.current, event);
      voiceRef.current = step.state;
      setVoice(step.state);
      if (step.field !== undefined) setValue(step.field.slice(0, MAX_LENGTH));
      if (step.command === "start") adapter?.start(lang, handleVoice);
      if (step.command === "stop") adapter?.stop();
    },
    [adapter, lang],
  );

  useEffect(() => () => adapter?.stop(), [adapter]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const queryRef = useRef(onQueryChange);
  queryRef.current = onQueryChange;
  useEffect(() => {
    queryRef.current?.(value);
  }, [value]);

  useImperativeHandle(ref, () => ({ focus: () => inputRef.current?.focus() }), []);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = value.trim();
    if (text === "") return;
    if (voiceRef.current.phase === "listening") adapter?.stop();
    onRequest({ text, source: "typed", at: clock.now() });
    setValue("");
  };

  if (variant === "launcher") {
    return (
      <div className="font-ui text-ink">
        <form
          onSubmit={submit}
          className="relative flex h-14 items-center gap-3 px-4 after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-border focus-within:after:h-0.5 focus-within:after:bg-accent"
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 text-muted"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={value}
            maxLength={MAX_LENGTH}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (onKeyNav && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "Enter")) onKeyNav(e);
            }}
            placeholder={t("request-bar.placeholder")}
            aria-label={t("request-bar.label")}
            className="h-11 min-w-0 flex-1 bg-transparent text-[1.0625rem] text-ink placeholder:text-muted focus:outline-none focus-visible:outline-none"
          />
          {adapter ? (
            <VoiceButton
              variant="ghost"
              listening={voice.phase === "listening"}
              onPress={() => handleVoice({ kind: "press", field: valueRef.current })}
            />
          ) : null}
          {value.trim() !== "" ? (
            <button
              type="submit"
              className="h-8 shrink-0 rounded-control bg-accent px-3 text-[0.8125rem] text-on-accent"
            >
              {t("request-bar.submit")}
            </button>
          ) : null}
        </form>
        {voice.phase === "idle" && voice.error ? (
          <p role="status" className="truncate px-4 py-2 text-[0.8125rem] text-muted">
            {t(`voice.error.${voice.error}`)}
          </p>
        ) : null}
      </div>
    );
  }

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
          onKeyDown={(e) => {
            if (onKeyNav && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "Enter")) onKeyNav(e);
          }}
          placeholder={t("request-bar.placeholder")}
          aria-label={t("request-bar.label")}
          className="h-11 min-w-0 flex-1 bg-transparent text-[0.9375rem] text-ink placeholder:text-muted "
        />
        {adapter ? (
          <VoiceButton
            listening={voice.phase === "listening"}
            onPress={() => handleVoice({ kind: "press", field: valueRef.current })}
          />
        ) : null}
        <button
          type="submit"
          className="h-11 shrink-0 rounded-full bg-accent px-5 text-[0.875rem] text-on-accent"
        >
          {t("request-bar.submit")}
        </button>
      </form>
      {voice.phase === "idle" && voice.error ? (
        <p role="status" className="truncate text-center text-[0.8125rem] text-muted">
          {t(`voice.error.${voice.error}`)}
        </p>
      ) : null}
      <ul className="flex flex-wrap justify-center gap-2">
        {(PIECE_DEMO_READY ? [...SUGGESTION_KEYS, "request-bar.suggestion-piece" as const] : SUGGESTION_KEYS).map((key) => {
          // The chip shows the UI_Language; the request sent is the English string of the same
          // key, so the Response_Cache matches in Spanish too.
          const label = t(key);
          const text = (en as Record<string, string>)[key] ?? label;
          return (
            <li key={key}>
              <button
                type="button"
                onClick={() => onRequest({ text, source: "suggestion", at: clock.now() })}
                className="min-h-(--clay-target) rounded-full border border-border bg-surface px-4 text-[0.8125rem] text-ink"
              >
                {label}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
});

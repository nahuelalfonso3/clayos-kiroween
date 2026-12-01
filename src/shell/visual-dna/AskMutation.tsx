import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Translator } from "../../i18n/translate";
import type { LookHost } from "./look-host";
import { rejectionSentence, rejectionTitle } from "./rejection-text";

export const ASK_MAX_LENGTH = 500;

export interface AskMutationProps {
  t: Translator;
  locale: string;
  host: Pick<LookHost, "ask">;
}

interface Outcome {
  title: string;
  reason: string;
  stillWorks: boolean;
}

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** The Ask_Mutation_Field: a sentence in, one small explained mutation out. */
export function AskMutation({ t, locale, host }: AskMutationProps) {
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const request = text.trim();
    if (request === "" || waiting) return;
    setOutcome(null);
    setWaiting(true);
    let next: Outcome | null = null;
    try {
      const result = await host.ask(request);
      if (result.kind === "rejected") {
        next = {
          title: rejectionTitle(result.reason, t),
          reason: rejectionSentence(result.reason, t, locale),
          stillWorks: false,
        };
      } else if (result.kind === "error") {
        const code = result.code.replaceAll("_", "-");
        next = {
          title: t(`visual.error.${code}.title`),
          reason: t(`visual.error.${code}.reason`),
          stillWorks: result.code === "daily_cap_reached" || result.code === "cache_only",
        };
      }
    } catch {
      next = { title: t("visual.error.failed.title"), reason: t("visual.error.failed.reason"), stillWorks: false };
    }
    if (!alive.current) return;
    setWaiting(false);
    setOutcome(next);
    if (next === null) setText("");
  }

  return (
    <section aria-labelledby="visual-ask-label" className="flex flex-col gap-3">
      <h2 id="visual-ask-label" className="font-ui text-[17px] font-semibold text-ink">
        {t("visual.ask.label")}
      </h2>
      <form onSubmit={(e) => void submit(e)} className="flex gap-3">
        <input
          type="text"
          value={text}
          maxLength={ASK_MAX_LENGTH}
          placeholder={t("visual.ask.placeholder")}
          aria-label={t("visual.ask.field")}
          onChange={(e) => setText(e.target.value)}
          className={`min-h-12 min-w-0 flex-1 rounded-control border border-border bg-field px-4 font-ui text-[15px] text-ink placeholder:text-muted ${FOCUS}`}
        />
        <button
          type="submit"
          disabled={waiting}
          className={`min-h-12 cursor-pointer rounded-control bg-accent px-5 font-ui text-[15px] text-on-accent disabled:cursor-default disabled:opacity-80 ${FOCUS}`}
        >
          {t("visual.ask.submit")}
        </button>
      </form>
      <p className="font-ui text-[13px] text-muted">{t("visual.ask.safety")}</p>
      <div aria-live="polite" className="flex flex-col gap-1">
        {waiting ? <p className="font-ui text-[14px] text-ink">{t("visual.ask.waiting")}</p> : null}
        {outcome ? (
          <>
            <p className="font-ui text-[14px] font-semibold text-ink">{outcome.title}</p>
            <p className="font-ui text-[14px] text-muted">{outcome.reason}</p>
            {outcome.stillWorks ? (
              <p className="font-ui text-[14px] text-muted">{t("visual.ask.still-works")}</p>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}

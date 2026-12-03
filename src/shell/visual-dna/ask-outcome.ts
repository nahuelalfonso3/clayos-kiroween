import type { Translator } from "../../i18n/translate";
import type { LookHost } from "./look-host";
import { rejectionSentence, rejectionTitle } from "./rejection-text";

/** What the Ask_Mutation_Field shows after an ask that did not apply. */
export interface Outcome {
  title: string;
  reason: string;
  stillWorks: boolean;
}

type AskResult = Awaited<ReturnType<LookHost["ask"]>>;

/** Words for the result of an ask: null when it applied, otherwise a title and a reason. */
export function askOutcomeText(result: AskResult, t: Translator, locale: string): Outcome | null {
  if (result.kind === "rejected") {
    return {
      title: rejectionTitle(result.reason, t),
      reason: rejectionSentence(result.reason, t, locale),
      stillWorks: false,
    };
  }
  if (result.kind === "error") {
    const code = result.code.replaceAll("_", "-");
    return {
      title: t(`visual.error.${code}.title`),
      reason: t(`visual.error.${code}.reason`),
      stillWorks: result.code === "daily_cap_reached" || result.code === "cache_only",
    };
  }
  return null;
}

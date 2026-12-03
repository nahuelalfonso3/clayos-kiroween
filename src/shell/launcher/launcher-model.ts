import { detectLookIntent } from "../../core/visual/look-intent";
import type { UiLanguage } from "../../i18n";
import type { RequestEvent } from "../request-bar/RequestBar";

export interface LauncherApp {
  readonly id: string;
  readonly species: string;
  readonly title: string;
}

export interface LauncherUnborn {
  readonly id: string;
  readonly request: string;
}

export type LauncherRoute = "birth" | "look";

export type LauncherItem =
  | { readonly kind: "app"; readonly app: LauncherApp }
  | { readonly kind: "unborn"; readonly unborn: LauncherUnborn }
  | { readonly kind: "grow"; readonly text: string; readonly route: LauncherRoute };

export const MAX_APP_RESULTS = 5;
export const MAX_UNBORN_RESULTS = 3;

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function words(text: string): string[] {
  return fold(text).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
}

/** True when every query word is a prefix of some word in the target. */
function matches(queryWords: readonly string[], target: string): boolean {
  const targetWords = words(target);
  return queryWords.every((q) => targetWords.some((w) => w.startsWith(q)));
}

/**
 * Launcher results for a query. `apps` come in Dock_Order; `unborn` come in saved order
 * (oldest first, as stored), so the newest species are listed first here.
 */
export function launcherResults(
  query: string,
  apps: readonly LauncherApp[],
  unborn: readonly LauncherUnborn[],
  lang: UiLanguage,
): LauncherItem[] {
  const queryWords = words(query);
  if (queryWords.length === 0) return [];
  const text = query.trim();

  const appItems: LauncherItem[] = apps
    .filter((app) => matches(queryWords, app.title))
    .slice(0, MAX_APP_RESULTS)
    .map((app) => ({ kind: "app", app }));
  const unbornItems: LauncherItem[] = unborn
    .filter((u) => matches(queryWords, u.request))
    .reverse()
    .slice(0, MAX_UNBORN_RESULTS)
    .map((u) => ({ kind: "unborn", unborn: u }));

  return [
    ...appItems,
    ...unbornItems,
    { kind: "grow", text, route: detectLookIntent(text, lang) === "look" ? "look" : "birth" },
  ];
}

/** Suggestion_Chips always go to birth; typed or voice text with look intent goes to the Look_Host. */
export function routeRequest(event: RequestEvent, lang: UiLanguage): LauncherRoute {
  if (event.source === "suggestion") return "birth";
  return detectLookIntent(event.text, lang) === "look" ? "look" : "birth";
}

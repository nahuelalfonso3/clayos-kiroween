export const DEFAULT_PRIMARY_MODEL = "claude-sonnet-5-5";
export const DEFAULT_FALLBACK_MODEL = "claude-haiku-5-5";

export interface ServerEnv {
  apiKey: string;
  primaryModel: string;
  fallbackModel: string;
  cacheOnly: boolean;
}

/** The only reader of the API key. Call it per request, never at module load. */
export function readServerEnv(
  source: Record<string, string | undefined> = process.env,
): ServerEnv {
  const pick = (value: string | undefined, fallback: string): string => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : fallback;
  };
  return {
    apiKey: source["ANTHROPIC_API_KEY"]?.trim() ?? "",
    primaryModel: pick(source["ANTHROPIC_MODEL"], DEFAULT_PRIMARY_MODEL),
    fallbackModel: pick(source["ANTHROPIC_FALLBACK_MODEL"], DEFAULT_FALLBACK_MODEL),
    cacheOnly: source["CLAYOS_CACHE_ONLY"] === "true",
  };
}

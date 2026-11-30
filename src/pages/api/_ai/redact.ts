const KEY_NAME = "ANTHROPIC_API_KEY";

/** Replaces every occurrence of a non-empty key and of the variable name. */
export function redact(text: string, key: string): string {
  let out = key ? text.split(key).join("[redacted]") : text;
  out = out.split(KEY_NAME).join("[redacted-name]");
  return out;
}

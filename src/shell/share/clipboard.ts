export type CopyResult = "copied" | "manual";

/**
 * Writes `text` to the clipboard. Call it directly inside the click handler: the
 * Clipboard API needs a secure context and usually a user gesture. It returns
 * `manual` when the API is missing or the write rejects (Requirement 17.5).
 */
export async function copyText(text: string): Promise<CopyResult> {
  try {
    const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== "function") return "manual";
    await clipboard.writeText(text);
    return "copied";
  } catch {
    return "manual";
  }
}

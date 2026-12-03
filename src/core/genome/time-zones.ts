/**
 * IANA time zone names for the `clock` piece. Pure: `Intl` is a language
 * built-in, not the DOM.
 */

/** Canonical spelling only: `UTC` or `Area/Place[/Sub]`. Rejects lower-case names that `Intl` would quietly accept. */
const ZONE_PATTERN = /^(UTC|[A-Z][A-Za-z_+-]*(\/[A-Za-z0-9_+-]+){1,2})$/;

/** True when `name` is a canonical IANA zone name that this runtime knows. */
export function isTimeZoneName(name: string): boolean {
  if (typeof name !== "string" || !ZONE_PATTERN.test(name)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The last segment of a zone name with `_` as spaces: "America/New_York" gives "New York". */
export function zoneLabel(name: string): string {
  const last = name.split("/").pop() ?? name;
  return last.replaceAll("_", " ");
}

/** Helpers shared by pieces: Record_Instant parsing, day and week keys, number and prop reading. */

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** The record's `at` as a Date when it is a valid ISO 8601 instant; otherwise undefined. */
export function parseRecordInstant(record: Readonly<Record<string, unknown>>): Date | undefined {
  const at = record["at"];
  if (typeof at !== "string" || !ISO_INSTANT.test(at)) return undefined;
  const time = Date.parse(at);
  return Number.isNaN(time) ? undefined : new Date(time);
}

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/** Local calendar day as `YYYY-MM-DD`. */
export function localDayKey(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The Monday of the local week holding `date`, at local midnight. */
export function startOfLocalWeek(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const sinceMonday = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - sinceMonday);
  return monday;
}

/** Local Monday-to-Sunday week key: the `YYYY-MM-DD` of its Monday. */
export function localWeekKey(date: Date): string {
  return localDayKey(startOfLocalWeek(date));
}

/** The value when it is a finite number, else undefined. Numeric strings are not accepted. */
export function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

type Props = Readonly<Record<string, unknown>> | undefined;

function bag(props: unknown): Props {
  return typeof props === "object" && props !== null && !Array.isArray(props)
    ? (props as Readonly<Record<string, unknown>>)
    : undefined;
}

/** A prop as a string, or `fallback` when missing or not a string. */
export function readString(props: unknown, key: string, fallback: string): string {
  const value = bag(props)?.[key];
  return typeof value === "string" ? value : fallback;
}

/** A prop as a finite number, or `fallback`. */
export function readNumber(props: unknown, key: string, fallback: number): number {
  return finiteNumber(bag(props)?.[key]) ?? fallback;
}

/** A prop as a boolean, or `fallback`. */
export function readBoolean(props: unknown, key: string, fallback: boolean): boolean {
  const value = bag(props)?.[key];
  return typeof value === "boolean" ? value : fallback;
}

/** A prop as an array of strings, or `fallback` when it is not an array of strings. */
export function readStringArray(props: unknown, key: string, fallback: readonly string[]): readonly string[] {
  const value = bag(props)?.[key];
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? (value as string[]) : fallback;
}

/** A prop that must be one of `allowed`, else `fallback`. */
export function readChoice<T extends string>(props: unknown, key: string, allowed: readonly T[], fallback: T): T {
  const value = bag(props)?.[key];
  return allowed.find((option) => option === value) ?? fallback;
}

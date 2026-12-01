/**
 * Local-time helpers shared by the Environment engine, the ICS parser and the
 * Week summary.
 *
 * Every function takes the time zone explicitly and never reads the device zone
 * or the wall clock. Date keys ("2026-12-03") are computed on `Date.UTC` values,
 * so `mondayOf` and `addLocalDays` do not depend on the zone the code runs in.
 */

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 1 = Monday … 7 = Sunday. */
  weekday: number;
}

export interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const MS_PER_DAY = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Weekday of a calendar date, 1 = Monday … 7 = Sunday. */
function weekdayOf(year: number, month: number, day: number): number {
  const sunday0 = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return sunday0 === 0 ? 7 : sunday0;
}

/** The wall-clock parts of an instant in a named time zone. */
export function localParts(instant: Date, timeZone: string): LocalParts {
  const found: Record<string, number> = {};
  for (const part of formatterFor(timeZone).formatToParts(instant)) {
    if (part.type !== "literal") found[part.type] = Number(part.value);
  }
  const year = found.year as number;
  const month = found.month as number;
  const day = found.day as number;
  return {
    year,
    month,
    day,
    hour: (found.hour as number) % 24,
    minute: found.minute as number,
    second: found.second as number,
    weekday: weekdayOf(year, month, day),
  };
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

function keyOf(utcMs: number): string {
  const d = new Date(utcMs);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)}`;
}

function parseKey(dateKey: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) throw new RangeError(`Invalid date key: ${dateKey}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/** The local calendar date of an instant, as "YYYY-MM-DD". */
export function localDateKey(instant: Date, timeZone: string): string {
  const p = localParts(instant, timeZone);
  return `${pad(p.year, 4)}-${pad(p.month, 2)}-${pad(p.day, 2)}`;
}

/** Minutes since local midnight, 0 … 1439. */
export function localMinutes(instant: Date, timeZone: string): number {
  const p = localParts(instant, timeZone);
  return p.hour * 60 + p.minute;
}

/** 24-hour time without a leading zero on the hour: "7:00", "18:00", "21:05". */
export function localTimeLabel(instant: Date, timeZone: string): string {
  const p = localParts(instant, timeZone);
  return `${p.hour}:${pad(p.minute, 2)}`;
}

/** The Monday of the local week that contains `dateKey`. */
export function mondayOf(dateKey: string): string {
  const { year, month, day } = parseKey(dateKey);
  const back = weekdayOf(year, month, day) - 1;
  return keyOf(Date.UTC(year, month - 1, day) - back * MS_PER_DAY);
}

/** `dateKey` moved by a whole number of days (negative goes back). */
export function addLocalDays(dateKey: string, days: number): string {
  const { year, month, day } = parseKey(dateKey);
  return keyOf(Date.UTC(year, month - 1, day) + days * MS_PER_DAY);
}

/** Offset of the zone from UTC at an instant, in ms (positive east of UTC). */
function offsetAt(ms: number, timeZone: string): number {
  const whole = Math.floor(ms / 1000) * 1000;
  const p = localParts(new Date(whole), timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - whole;
}

/**
 * The instant at which a zone's wall clock shows `wall`.
 *
 * Two-pass offset correction: guess the wall time as if it were UTC, read the
 * zone's offset at the guess, subtract it, then repeat once from the original
 * guess so a guess that lands across a DST change settles. A wall time that
 * does not exist (inside a spring-forward gap) comes out one gap later. A wall
 * time that happens twice (fall back) gives the later occurrence.
 */
export function zonedToInstant(wall: WallTime, timeZone: string): Date {
  const guess = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  const first = guess - offsetAt(guess, timeZone);
  const second = guess - offsetAt(first, timeZone);
  return new Date(second);
}

/** True when `Intl` accepts the name as a time zone. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

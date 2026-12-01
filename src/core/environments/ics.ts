import { ENVIRONMENT_CONFIG, type EnvironmentConfig } from "./config";
import type { StudyBlock } from "./types";
import { addLocalDays, isValidTimeZone, localDateKey, localParts, zonedToInstant } from "../time/local-time";

export const ACCEPTED_RRULE_PARTS = ["FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "WKST"] as const;
export type IcsWeekday = "MO" | "TU" | "WE" | "TH" | "FR" | "SA" | "SU";

/** A parsed RRULE inside the parser; not exported in results. */
interface ParsedRule {
  freq: "DAILY" | "WEEKLY";
  interval: number;
  count: number | null;
  /** Raw UNTIL value and whether it is date-only, resolved once the event zone is known. */
  until: { value: string; zone: boolean } | null;
  byDay: readonly IcsWeekday[];
  wkst: IcsWeekday;
}

export interface ImportReport {
  events: number;
  studyBlocks: number;
  skipped: number;
}

export type IcsResult =
  | { ok: true; blocks: StudyBlock[]; report: ImportReport }
  | { ok: false; error: "not-a-calendar" };

const WEEKDAYS: readonly IcsWeekday[] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
const MS_PER_DAY = 86_400_000;
const CANDIDATE_GUARD = 100_000;

interface Line {
  name: string;
  params: Map<string, string>;
  value: string;
}

/** Index of the first `:` outside double quotes, or -1. */
function valueSeparator(line: string): number {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === ":" && !quoted) return i;
  }
  return -1;
}

/** Splits at `sep` outside double quotes. */
function splitOutsideQuotes(text: string, sep: string): string[] {
  const parts: string[] = [];
  let quoted = false;
  let current = "";
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    if (ch === sep && !quoted) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  parts.push(current);
  return parts;
}

function parseLine(raw: string): Line | null {
  const at = valueSeparator(raw);
  if (at < 0) return null;
  const head = splitOutsideQuotes(raw.slice(0, at), ";");
  const name = (head[0] ?? "").trim().toUpperCase();
  if (!name) return null;
  const params = new Map<string, string>();
  for (const p of head.slice(1)) {
    const eq = p.indexOf("=");
    if (eq < 0) continue;
    let v = p.slice(eq + 1).trim();
    if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    params.set(p.slice(0, eq).trim().toUpperCase(), v);
  }
  return { name, params, value: raw.slice(at + 1) };
}

/** RFC 5545 text unescaping: `\\`, `\;`, `\,`, `\n`, `\N`. */
function unescapeText(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      const next = text[++i];
      out += next === "n" || next === "N" ? "\n" : next;
    } else out += ch;
  }
  return out;
}

/** Splits on commas that are not escaped. */
function splitUnescapedCommas(text: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) {
      current += ch + text[++i];
    } else if (ch === ",") {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  parts.push(current);
  return parts;
}

interface TimeValue {
  allDay: boolean;
  /** Present for a date-time. */
  instant: Date | null;
  /** The date key, present for any valid value. */
  dateKey: string;
}

const DATE_TIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i;
const DATE_ONLY = /^(\d{4})(\d{2})(\d{2})$/;

/** Reads one DATE or DATE-TIME value; null when malformed. `zone` is used for non-UTC wall times. */
function parseTime(value: string, params: Map<string, string>, zone: string): TimeValue | null {
  const v = value.trim();
  const date = DATE_ONLY.exec(v);
  if (date) {
    return { allDay: true, instant: null, dateKey: `${date[1]}-${date[2]}-${date[3]}` };
  }
  const m = DATE_TIME.exec(v);
  if (!m) return null;
  if (params.get("VALUE")?.toUpperCase() === "DATE") {
    return { allDay: true, instant: null, dateKey: `${m[1]}-${m[2]}-${m[3]}` };
  }
  const [, y, mo, d, h, mi, s, z] = m;
  const wall = { year: +y!, month: +mo!, day: +d!, hour: +h!, minute: +mi!, second: +s! };
  const instant = z ? new Date(Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second)) : zonedToInstant(wall, zone);
  if (Number.isNaN(instant.getTime())) return null;
  return { allDay: false, instant, dateKey: `${m[1]}-${m[2]}-${m[3]}` };
}

function parseDuration(text: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(text.trim());
  if (!m || /^[+-]?P$/i.test(text.trim()) || /T$/i.test(text.trim())) return null;
  const n = (x: string | undefined): number => (x ? Number(x) : 0);
  const ms = (n(m[2]) * 7 + n(m[3])) * MS_PER_DAY + n(m[4]) * 3_600_000 + n(m[5]) * 60_000 + n(m[6]) * 1000;
  return m[1] === "-" ? -ms : ms;
}

function parseRule(value: string): ParsedRule | null {
  const parts = new Map<string, string>();
  for (const piece of value.split(";")) {
    if (!piece) continue;
    const eq = piece.indexOf("=");
    if (eq < 0) return null;
    const key = piece.slice(0, eq).trim().toUpperCase();
    if (!(ACCEPTED_RRULE_PARTS as readonly string[]).includes(key)) return null;
    parts.set(key, piece.slice(eq + 1).trim());
  }
  const freq = parts.get("FREQ")?.toUpperCase();
  if (freq !== "DAILY" && freq !== "WEEKLY") return null;
  let interval = 1;
  if (parts.has("INTERVAL")) {
    const raw = parts.get("INTERVAL")!;
    if (!/^\d+$/.test(raw) || Number(raw) < 1) return null;
    interval = Number(raw);
  }
  let count: number | null = null;
  if (parts.has("COUNT")) {
    const raw = parts.get("COUNT")!;
    if (!/^\d+$/.test(raw) || Number(raw) < 1) return null;
    count = Number(raw);
  }
  const byDay: IcsWeekday[] = [];
  if (parts.has("BYDAY")) {
    for (const d of parts.get("BYDAY")!.split(",")) {
      const day = d.trim().toUpperCase();
      if (!(WEEKDAYS as readonly string[]).includes(day)) return null; // includes ordinals such as 1MO
      byDay.push(day as IcsWeekday);
    }
  }
  let wkst: IcsWeekday = "MO";
  if (parts.has("WKST")) {
    const w = parts.get("WKST")!.toUpperCase();
    if (!(WEEKDAYS as readonly string[]).includes(w)) return null;
    wkst = w as IcsWeekday;
  }
  const untilRaw = parts.get("UNTIL");
  return {
    freq,
    interval,
    count,
    until: untilRaw === undefined ? null : { value: untilRaw, zone: false },
    byDay,
    wkst,
  };
}

function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) as string[];
}

function sortAndCut(blocks: StudyBlock[], max: number): StudyBlock[] {
  blocks.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.end < b.end ? -1 : a.end > b.end ? 1 : 0));
  return blocks.length > max ? blocks.slice(0, max) : blocks;
}

function keyParts(key: string): { year: number; month: number; day: number } {
  const [y, m, d] = key.split("-");
  return { year: Number(y), month: Number(m), day: Number(d) };
}

/** Reads study blocks from an `.ics` text. Returns only `{ start, end }` pairs and three counts. */
export function parseIcs(text: string, opts: { now: Date; timeZone: string; config?: EnvironmentConfig }): IcsResult {
  const config = opts.config ?? ENVIRONMENT_CONFIG;
  const lines = text
    .replace(/\r\n|\r/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n");

  if (!lines.some((l) => l.trim().toUpperCase() === "BEGIN:VCALENDAR")) return { ok: false, error: "not-a-calendar" };

  // Group lines into events; nested components inside an event are ignored.
  const events: Line[][] = [];
  let current: Line[] | null = null;
  let depth = 0;
  for (const raw of lines) {
    const trimmed = raw.trim();
    const upper = trimmed.toUpperCase();
    if (current === null) {
      if (upper === "BEGIN:VEVENT") {
        current = [];
        depth = 0;
      }
      continue;
    }
    if (upper.startsWith("BEGIN:")) {
      depth++;
      continue;
    }
    if (upper.startsWith("END:")) {
      if (depth > 0) depth--;
      else if (upper === "END:VEVENT") {
        events.push(current);
        current = null;
      }
      continue;
    }
    if (depth > 0) continue;
    const line = parseLine(raw);
    if (line) current.push(line);
  }

  const windowStart = opts.now.getTime();
  const windowEnd = windowStart + config.import.horizonDays * MS_PER_DAY;
  const maxBlocks = config.import.maxBlocks;
  let buffer: StudyBlock[] = [];
  let found = 0;
  let skipped = 0;

  const studyWords = new Set<string>(config.studyWords);

  for (const props of events) {
    const first = (name: string): Line | undefined => props.find((p) => p.name === name);
    const dtstart = first("DTSTART");
    const dtend = first("DTEND");
    const durationLine = first("DURATION");
    const rruleLine = first("RRULE");

    if (!dtstart) {
      skipped++;
      continue;
    }
    const tzid = dtstart.params.get("TZID");
    if (tzid !== undefined && !isValidTimeZone(tzid)) {
      skipped++;
      continue;
    }
    const zone = tzid ?? opts.timeZone;
    const start = parseTime(dtstart.value, dtstart.params, zone);
    if (!start || start.allDay || !start.instant) {
      skipped++;
      continue;
    }
    if (!dtend && !durationLine) {
      skipped++;
      continue;
    }
    let durationMs: number;
    if (dtend) {
      const endTz = dtend.params.get("TZID");
      if (endTz !== undefined && !isValidTimeZone(endTz)) {
        skipped++;
        continue;
      }
      const end = parseTime(dtend.value, dtend.params, endTz ?? opts.timeZone);
      if (!end || end.allDay || !end.instant) {
        skipped++;
        continue;
      }
      durationMs = end.instant.getTime() - start.instant.getTime();
    } else {
      const d = parseDuration(durationLine!.value);
      if (d === null) {
        skipped++;
        continue;
      }
      durationMs = d;
    }
    if (durationMs <= 0) {
      skipped++;
      continue;
    }
    let rule: ParsedRule | null = null;
    if (rruleLine) {
      rule = parseRule(rruleLine.value);
      if (!rule) {
        skipped++;
        continue;
      }
    }

    // Study-word match on SUMMARY and CATEGORIES.
    const texts: string[] = [];
    for (const p of props) {
      if (p.name === "SUMMARY") texts.push(unescapeText(p.value));
      else if (p.name === "CATEGORIES") for (const c of splitUnescapedCommas(p.value)) texts.push(unescapeText(c));
    }
    if (!texts.some((t) => wordsOf(t).some((w) => studyWords.has(w)))) continue;

    // Resolve UNTIL and EXDATE in the event's zone.
    let untilMs: number | null = null;
    if (rule?.until) {
      const u = parseTime(rule.until.value, dtstart.params.has("TZID") ? new Map([["TZID", zone]]) : new Map(), zone);
      if (!u) {
        skipped++;
        continue;
      }
      if (u.instant) untilMs = u.instant.getTime();
      else {
        const p = keyParts(u.dateKey);
        untilMs = zonedToInstant({ year: p.year, month: p.month, day: p.day, hour: 23, minute: 59, second: 59 }, zone).getTime();
      }
    }
    const excluded = new Set<number>();
    for (const p of props) {
      if (p.name !== "EXDATE") continue;
      const exZone = p.params.get("TZID") ?? zone;
      if (!isValidTimeZone(exZone)) continue;
      for (const v of p.value.split(",")) {
        const t = parseTime(v, p.params, exZone);
        if (t?.instant) excluded.add(t.instant.getTime());
      }
    }

    // Occurrence start instants, increasing, from DTSTART.
    const emit = (startMs: number): boolean => {
      // Returns false when expansion should stop.
      if (startMs > windowEnd) return false;
      if (excluded.has(startMs)) return true;
      if (startMs >= windowStart) {
        found++;
        buffer.push({
          start: new Date(startMs).toISOString(),
          end: new Date(startMs + durationMs).toISOString(),
        });
        if (buffer.length > maxBlocks * 4) buffer = sortAndCut(buffer, maxBlocks);
      }
      return true;
    };

    if (!rule) {
      emit(start.instant.getTime());
      continue;
    }

    const wall = localParts(start.instant, zone);
    const startKey = localDateKey(start.instant, zone);
    const horizonKey = localDateKey(new Date(windowEnd), zone);
    const atWall = (key: string): number => {
      const p = keyParts(key);
      return zonedToInstant({ year: p.year, month: p.month, day: p.day, hour: wall.hour, minute: wall.minute, second: wall.second }, zone).getTime();
    };
    const weekdayIndex = (key: string): number => {
      const p = keyParts(key);
      const sunday0 = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
      return (sunday0 + 6) % 7; // 0 = Monday
    };

    let candidates = 0;
    let produced = 0;
    // Returns false to stop.
    const take = (key: string): boolean => {
      const ms = atWall(key);
      if (untilMs !== null && ms > untilMs) return false;
      produced++;
      if (!emit(ms)) return false;
      return rule!.count === null || produced < rule!.count;
    };

    if (rule.freq === "DAILY") {
      const days = new Set(rule.byDay.map((d) => WEEKDAYS.indexOf(d)));
      for (let k = 0; candidates < CANDIDATE_GUARD; k++) {
        const key = addLocalDays(startKey, k * rule.interval);
        if (key > horizonKey) break;
        candidates++;
        if (days.size > 0 && !days.has(weekdayIndex(key))) continue;
        if (!take(key)) break;
      }
    } else {
      const wkstIdx = WEEKDAYS.indexOf(rule.wkst);
      const startIdx = weekdayIndex(startKey);
      const weekStart = addLocalDays(startKey, -((startIdx - wkstIdx + 7) % 7));
      const offsets = (rule.byDay.length > 0 ? rule.byDay.map((d) => WEEKDAYS.indexOf(d)) : [startIdx])
        .map((idx) => (idx - wkstIdx + 7) % 7)
        .sort((a, b) => a - b);
      const unique = offsets.filter((o, i) => offsets.indexOf(o) === i);
      let stop = false;
      for (let w = 0; !stop && candidates < CANDIDATE_GUARD; w++) {
        const base = addLocalDays(weekStart, w * rule.interval * 7);
        if (base > horizonKey) break;
        for (const off of unique) {
          const key = addLocalDays(base, off);
          candidates++;
          if (key < startKey) continue;
          if (!take(key)) {
            stop = true;
            break;
          }
        }
      }
    }
  }

  const blocks = sortAndCut(buffer, maxBlocks);
  return { ok: true, blocks, report: { events: events.length, studyBlocks: found, skipped } };
}

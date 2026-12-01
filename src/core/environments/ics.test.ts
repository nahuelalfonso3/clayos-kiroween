import { describe, expect, it } from "vitest";
import { parseIcs, type IcsResult } from "./ics";
import type { StudyBlock } from "./types";
import {
  CATEGORIES_CLASS,
  CLASSICAL_MUSIC,
  CLASS_FLOATING,
  CLASS_TZID,
  CLASS_UTC,
  DAILY_UNTIL,
  FOLDED_ESCAPED,
  OUT_OF_WINDOW,
  SKIPPED_EVENTS,
  WEEKLY_ACROSS_DST,
  WEEKLY_WITH_EXDATE,
  WITH_PRIVATE_TEXT,
  dailyWkst,
  manyOccurrences,
  rfcWkst,
} from "./testing/ics-fixtures";

const NOW = new Date("2026-09-01T00:00:00Z");

function parse(text: string, timeZone = "UTC", now = NOW): { blocks: StudyBlock[]; report: { events: number; studyBlocks: number; skipped: number } } {
  const result: IcsResult = parseIcs(text, { now, timeZone });
  if (!result.ok) throw new Error(`expected a calendar, got ${result.error}`);
  return { blocks: result.blocks, report: result.report };
}

const starts = (blocks: readonly StudyBlock[]): string[] => blocks.map((b) => b.start);

describe("parseIcs time forms", () => {
  it("reads the same class in UTC, TZID and floating forms as the same block", () => {
    const expected = [{ start: "2026-10-19T07:00:00.000Z", end: "2026-10-19T08:00:00.000Z" }];
    expect(parse(CLASS_UTC, "Europe/Madrid").blocks).toEqual(expected);
    expect(parse(CLASS_TZID, "Europe/Madrid").blocks).toEqual(expected);
    expect(parse(CLASS_FLOATING, "Europe/Madrid").blocks).toEqual(expected);
  });

  it("keeps a weekly class at 9:00 local across the October DST change", () => {
    const { blocks } = parse(WEEKLY_ACROSS_DST, "Europe/Madrid");
    expect(starts(blocks)).toEqual(["2026-10-19T07:00:00.000Z", "2026-10-26T08:00:00.000Z", "2026-11-02T08:00:00.000Z"]);
  });
});

describe("parseIcs recurrence", () => {
  it("applies COUNT before EXDATE: six occurrences with one excluded give five", () => {
    const { blocks, report } = parse(WEEKLY_WITH_EXDATE);
    expect(starts(blocks)).toEqual([
      "2026-10-05T09:00:00.000Z",
      "2026-10-12T09:00:00.000Z",
      "2026-10-14T09:00:00.000Z",
      "2026-10-19T09:00:00.000Z",
      "2026-10-21T09:00:00.000Z",
    ]);
    expect(report.studyBlocks).toBe(5);
  });

  it("includes the UNTIL day", () => {
    const { blocks } = parse(DAILY_UNTIL);
    expect(starts(blocks)).toEqual([
      "2026-10-01T09:00:00.000Z",
      "2026-10-03T09:00:00.000Z",
      "2026-10-05T09:00:00.000Z",
      "2026-10-07T09:00:00.000Z",
      "2026-10-09T09:00:00.000Z",
    ]);
  });
});

describe("parseIcs study words", () => {
  it("matches a folded and escaped SUMMARY", () => {
    expect(parse(FOLDED_ESCAPED).blocks).toHaveLength(1);
  });

  it("matches a word in CATEGORIES", () => {
    expect(parse(CATEGORIES_CLASS).blocks).toHaveLength(1);
  });

  it("does not match 'Classical music' for 'class', and does not count it as skipped", () => {
    const { blocks, report } = parse(CLASSICAL_MUSIC);
    expect(blocks).toEqual([]);
    expect(report).toEqual({ events: 1, studyBlocks: 0, skipped: 0 });
  });
});

describe("parseIcs WKST (RFC 5545 section 3.3.10)", () => {
  const rfcNow = new Date("1997-08-01T00:00:00Z");
  const days = (blocks: readonly StudyBlock[]): string[] => blocks.map((b) => b.start.slice(0, 10));

  it("gives August 5, 10, 19 and 24 with WKST=MO and with no WKST", () => {
    const expected = ["1997-08-05", "1997-08-10", "1997-08-19", "1997-08-24"];
    expect(days(parse(rfcWkst(";WKST=MO"), "America/New_York", rfcNow).blocks)).toEqual(expected);
    expect(days(parse(rfcWkst(""), "America/New_York", rfcNow).blocks)).toEqual(expected);
  });

  it("gives August 5, 17, 19 and 31 with WKST=SU", () => {
    const { blocks } = parse(rfcWkst(";WKST=SU"), "America/New_York", rfcNow);
    expect(days(blocks)).toEqual(["1997-08-05", "1997-08-17", "1997-08-19", "1997-08-31"]);
    expect(blocks[0]?.start).toBe("1997-08-05T13:00:00.000Z");
  });

  it("gives a DAILY rule the same blocks with and without WKST=SU", () => {
    const plain = parse(dailyWkst("")).blocks;
    expect(plain).toHaveLength(5);
    expect(parse(dailyWkst(";WKST=SU")).blocks).toEqual(plain);
  });
});

describe("parseIcs skipping and limits", () => {
  it("counts all-day, MONTHLY, bad WKST, unknown TZID and missing-end events as skipped", () => {
    const { blocks, report } = parse(SKIPPED_EVENTS);
    expect(blocks).toEqual([]);
    expect(report).toEqual({ events: 5, studyBlocks: 0, skipped: 5 });
  });

  it("answers not-a-calendar without a BEGIN:VCALENDAR line", () => {
    expect(parseIcs("BEGIN:VEVENT\r\nSUMMARY:Class\r\nEND:VEVENT\r\n", { now: NOW, timeZone: "UTC" })).toEqual({
      ok: false,
      error: "not-a-calendar",
    });
    expect(parseIcs("", { now: NOW, timeZone: "UTC" })).toEqual({ ok: false, error: "not-a-calendar" });
  });

  it("leaves out occurrences before now and after 180 days without counting them", () => {
    const { blocks, report } = parse(OUT_OF_WINDOW);
    expect(blocks).toEqual([]);
    expect(report).toEqual({ events: 2, studyBlocks: 0, skipped: 0 });
  });

  it("keeps the earliest 2 000 of 2 500 occurrences and reports all 2 500", () => {
    const { blocks, report } = parse(manyOccurrences());
    expect(report.studyBlocks).toBe(2500);
    expect(blocks).toHaveLength(2000);

    const all: number[] = [];
    for (let i = 0; i < 25; i++) {
      const base = Date.parse(`2026-09-02T${String(i % 24).padStart(2, "0")}:${i < 24 ? "00" : "30"}:00Z`);
      for (let d = 0; d < 100; d++) all.push(base + d * 86_400_000);
    }
    all.sort((a, b) => a - b);
    expect(blocks.map((b) => Date.parse(b.start))).toEqual(all.slice(0, 2000));
  });

  it("returns nothing from the file except start and end pairs and three counts", () => {
    const result = parseIcs(WITH_PRIVATE_TEXT, { now: NOW, timeZone: "UTC" });
    expect(result.ok).toBe(true);
    const json = JSON.stringify(result);
    for (const marker of ["zqsummarymarker", "zqdescriptionmarker", "zqlocationmarker", "zquidmarker", "zqattendeemarker"]) {
      expect(json).not.toContain(marker);
    }
    if (result.ok) {
      expect(Object.keys(result.report).sort()).toEqual(["events", "skipped", "studyBlocks"]);
      for (const b of result.blocks) expect(Object.keys(b).sort()).toEqual(["end", "start"]);
    }
  });
});

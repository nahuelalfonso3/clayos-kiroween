/** `.ics` fixtures for the ICS_Parser example tests. Test-only text; nothing here is real calendar data. */

/** Wraps event bodies (each a list of lines) in a calendar, with CRLF line ends as RFC 5545 requires. */
export function calendar(...events: readonly (readonly string[])[]): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ClayOS test//EN"];
  for (const event of events) lines.push("BEGIN:VEVENT", ...event, "END:VEVENT");
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

/** One 09:00-10:00 class on Monday 2026-10-19 in Europe/Madrid (07:00Z, CEST), in the three time forms. */
export const CLASS_UTC = calendar(["SUMMARY:Class", "DTSTART:20261019T070000Z", "DTEND:20261019T080000Z"]);
export const CLASS_TZID = calendar([
  "SUMMARY:Class",
  "DTSTART;TZID=Europe/Madrid:20261019T090000",
  "DTEND;TZID=Europe/Madrid:20261019T100000",
]);
export const CLASS_FLOATING = calendar(["SUMMARY:Class", "DTSTART:20261019T090000", "DTEND:20261019T100000"]);

/** Weekly Monday class at 09:00 Madrid across the October 25 2026 DST change (3 occurrences). */
export const WEEKLY_ACROSS_DST = calendar([
  "SUMMARY:Lecture",
  "DTSTART;TZID=Europe/Madrid:20261019T090000",
  "DTEND;TZID=Europe/Madrid:20261019T100000",
  "RRULE:FREQ=WEEKLY;COUNT=3",
]);

/** Mondays and Wednesdays from 2026-10-05, six occurrences, one removed by EXDATE. */
export const WEEKLY_WITH_EXDATE = calendar([
  "SUMMARY:Seminar",
  "DTSTART:20261005T090000Z",
  "DTEND:20261005T100000Z",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6",
  "EXDATE:20261007T090000Z",
]);

/** Every second day from 2026-10-01, ending on an occurrence (UNTIL is inclusive). */
export const DAILY_UNTIL = calendar([
  "SUMMARY:Revision",
  "DTSTART:20261001T090000Z",
  "DTEND:20261001T100000Z",
  "RRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20261009T090000Z",
]);

/** A folded (CRLF + space) and escaped summary: "Team sync; lecture, part 2". */
export const FOLDED_ESCAPED = calendar([
  "SUMMARY:Team sync\\; lec",
  " ture\\, part 2",
  "DTSTART:20261002T090000Z",
  "DTEND:20261002T100000Z",
]);

export const CATEGORIES_CLASS = calendar([
  "SUMMARY:Morning slot",
  "CATEGORIES:Class,Work",
  "DTSTART:20261002T090000Z",
  "DTEND:20261002T100000Z",
]);

export const CLASSICAL_MUSIC = calendar(["SUMMARY:Classical music", "DTSTART:20261002T090000Z", "DTEND:20261002T100000Z"]);

/** The RFC 5545 section 3.3.10 WKST example. `wkst` is a RRULE suffix such as ";WKST=SU" or "". */
export function rfcWkst(wkst: string): string {
  return calendar([
    "SUMMARY:Study group",
    "DTSTART;TZID=America/New_York:19970805T090000",
    "DTEND;TZID=America/New_York:19970805T100000",
    `RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU${wkst}`,
  ]);
}

export function dailyWkst(wkst: string): string {
  return calendar([
    "SUMMARY:Study group",
    "DTSTART:20261002T090000Z",
    "DTEND:20261002T100000Z",
    `RRULE:FREQ=DAILY;INTERVAL=2;COUNT=5${wkst}`,
  ]);
}

/** Five study-worded events that must all be skipped, one for each skip rule. */
export const SKIPPED_EVENTS = calendar(
  ["SUMMARY:Class", "DTSTART;VALUE=DATE:20261010", "DTEND;VALUE=DATE:20261011"],
  ["SUMMARY:Class", "DTSTART:20261010T090000Z", "DTEND:20261010T100000Z", "RRULE:FREQ=MONTHLY;COUNT=3"],
  ["SUMMARY:Class", "DTSTART:20261010T090000Z", "DTEND:20261010T100000Z", "RRULE:FREQ=WEEKLY;WKST=XX"],
  ["SUMMARY:Class", "DTSTART;TZID=Mars/Olympus:20261010T090000", "DTEND;TZID=Mars/Olympus:20261010T100000"],
  ["SUMMARY:Class", "DTSTART:20261010T090000Z"],
);

/** One event before `now` and one past the 180-day horizon. */
export const OUT_OF_WINDOW = calendar(
  ["SUMMARY:Class", "DTSTART:20260801T090000Z", "DTEND:20260801T100000Z"],
  ["SUMMARY:Class", "DTSTART:20270601T090000Z", "DTEND:20270601T100000Z"],
);

/** 25 events, each a daily class for 100 days from 2026-09-02: 2 500 occurrences within the window. */
export function manyOccurrences(): string {
  const events: string[][] = [];
  for (let i = 0; i < 25; i++) {
    const hour = String(i % 24).padStart(2, "0");
    const minute = i < 24 ? "00" : "30";
    events.push([
      "SUMMARY:Class",
      `DTSTART:20260902T${hour}${minute}00Z`,
      `DTEND:20260902T${hour}${minute === "00" ? "30" : "45"}00Z`,
      "RRULE:FREQ=DAILY;COUNT=100",
    ]);
  }
  return calendar(...events);
}

/** A study event whose other properties hold marker text that must never reach the result. */
export const WITH_PRIVATE_TEXT = calendar([
  "SUMMARY:Lecture zqsummarymarker",
  "DESCRIPTION:zqdescriptionmarker",
  "LOCATION:zqlocationmarker",
  "UID:zquidmarker@example.test",
  "ATTENDEE:mailto:zqattendeemarker@example.test",
  "DTSTART:20261002T090000Z",
  "DTEND:20261002T100000Z",
]);

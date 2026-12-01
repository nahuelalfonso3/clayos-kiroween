import { describe, expect, it } from "vitest";
import { loadEnvironmentState, studyBlockRecords, toEnvironmentRecord } from "./records";
import type { EnvironmentState } from "./types";

const NOW = new Date("2026-11-24T12:00:00Z");

const full: EnvironmentState = {
  current: "study",
  since: "2026-11-24T09:00:00Z",
  pin: "night",
  hold: { kept: "study", undone: "morning" },
  homeLook: { generationId: "visual-home", setAt: "2026-11-20T00:00:00Z", by: "edit" },
  lookHabits: {
    study: { generationId: "visual-library", setAt: "2026-11-21T00:00:00Z", by: "look-change" },
    night: { generationId: "visual-dusk", setAt: "2026-11-22T00:00:00Z", by: "edit" },
  },
  appRules: { workout: { environment: "morning", setAt: "2026-11-19T00:00:00Z" } },
};

describe("environment record", () => {
  it("round-trips a full state", () => {
    expect(loadEnvironmentState([toEnvironmentRecord(full)], NOW)).toEqual(full);
  });

  it("skips a record with an extra field and uses the default", () => {
    const bad = { ...toEnvironmentRecord(full), note: "hello" };
    expect(loadEnvironmentState([bad], NOW)).toEqual({
      current: "everyday",
      since: NOW.toISOString(),
      pin: null,
      hold: null,
      homeLook: null,
      lookHabits: {},
      appRules: {},
    });
  });
});

describe("studyBlockRecords", () => {
  const blocks = [
    { start: "2026-11-25T10:00:00Z", end: "2026-11-25T11:00:00Z" },
    { start: "2026-11-24T10:00:00Z", end: "2026-11-24T11:00:00Z" },
  ];
  const report = { studyBlocks: 2, skipped: 1 };

  it("numbers blocks in start order and ends with the import record", () => {
    const out = studyBlockRecords(blocks, "2026-11-24T12:00:00Z", report);
    expect(out.map((r) => r.id)).toEqual(["block-0001", "block-0002", "calendar-import"]);
    expect(out[0]).toMatchObject({ kind: "block", start: "2026-11-24T10:00:00Z" });
    expect(out[1]).toMatchObject({ start: "2026-11-25T10:00:00Z" });
    expect(out[2]).toMatchObject({ kind: "import", found: 2, skipped: 1 });
  });

  it("gives the same records for the same input twice", () => {
    expect(studyBlockRecords(blocks, "2026-11-24T12:00:00Z", report)).toEqual(
      studyBlockRecords(blocks, "2026-11-24T12:00:00Z", report),
    );
  });
});

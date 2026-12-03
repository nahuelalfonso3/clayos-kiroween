import { describe, expect, it } from "vitest";
import { PIECE_RECORD_MAX_BYTES } from "./messages";
import { recordFitsCollection } from "./records";

const schema = { name: "notes", fields: ["title", "done"], systemSource: false };

describe("recordFitsCollection (Requirement 9.6)", () => {
  it("accepts a record with known fields", () => {
    expect(recordFitsCollection({ id: "1", title: "a", done: false }, schema)).toBe(true);
    expect(recordFitsCollection({ id: "1" }, schema)).toBe(true);
  });

  it("rejects a record with an unknown field", () => {
    expect(recordFitsCollection({ id: "1", other: 1 }, schema)).toBe(false);
  });

  it("rejects any record for a system source", () => {
    expect(recordFitsCollection({ id: "1", title: "a" }, { ...schema, systemSource: true })).toBe(false);
  });

  it("rejects non-JSON values", () => {
    expect(recordFitsCollection({ id: "1", title: undefined }, schema)).toBe(false);
    expect(recordFitsCollection({ id: "1", title: Number.NaN }, schema)).toBe(false);
  });

  it("rejects an oversized record and accepts one at the limit", () => {
    const overhead = JSON.stringify({ id: "1", title: "" }).length;
    const fit = { id: "1", title: "a".repeat(PIECE_RECORD_MAX_BYTES - overhead) };
    expect(recordFitsCollection(fit, schema)).toBe(true);
    expect(recordFitsCollection({ ...fit, title: fit.title + "a" }, schema)).toBe(false);
  });
});

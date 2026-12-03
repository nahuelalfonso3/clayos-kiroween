import { describe, expect, it } from "vitest";
import { parseRecordOnly } from "./record-only";

describe("parseRecordOnly", () => {
  it("gives all three groups in order for no arguments", () => {
    expect(parseRecordOnly([])).toEqual({ ok: true, groups: ["births", "mutations", "visual"] });
  });

  it.each(["births", "mutations", "visual"] as const)("gives only %s", (group) => {
    expect(parseRecordOnly([`--only=${group}`])).toEqual({ ok: true, groups: [group] });
  });

  it("parses --only=pieces and keeps pieces out of the default run", () => {
    expect(parseRecordOnly(["--only=pieces"])).toEqual({ ok: true, groups: ["pieces"] });
    const all = parseRecordOnly([]);
    expect(all.ok && all.groups.includes("pieces" as never)).toBe(false);
  });

  it.each([
    ["unknown value", ["--only=fonts"]],
    ["wrong case", ["--only=Visual"]],
    ["empty value", ["--only="]],
    ["no value", ["--only"]],
    ["comma list", ["--only=visual,births"]],
    ["flag twice", ["--only=visual", "--only=births"]],
    ["misspelled flag", ["--onyl=visual"]],
  ])("rejects %s", (_name, argv) => {
    const result = parseRecordOnly(argv);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_only");
    expect(result.error.message).toContain("births, mutations, visual");
    expect(result.error.message.endsWith("Nothing was requested or written.")).toBe(true);
  });
});

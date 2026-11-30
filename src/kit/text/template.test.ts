import { describe, expect, it } from "vitest";
import { fixedClock } from "../../core/time/clock";
import { EM_DASH, parseExpression, renderTemplate, type TemplateRecord } from "./template";

// Example tests for the Template_Expression parser (Requirements 18.3, 18.4, 19.1-19.6).
// Dates are local-time (no "Z") because periods are local. Now = Wednesday 2026-01-14 12:00.
const clock = fixedClock(new Date(2026, 0, 14, 12, 0, 0));

const records: TemplateRecord[] = [
  { id: "a", amount: 10, at: "2026-01-14T09:00:00" }, // today
  { id: "b", amount: 20, at: "2026-01-12T08:00:00" }, // this week (Monday), not today
  { id: "c", amount: 30, at: "2026-01-05T08:00:00" }, // previous week
  { id: "d", amount: 5 }, // no instant: counts in both periods
];

const render = (template: string, reads: string | undefined = "spending", locale = "en") =>
  renderTemplate(template, records, reads, clock, locale);

describe("renderTemplate", () => {
  it("counts every record with no period", () => {
    expect(render("{{count spending}}")).toBe("4");
  });

  it("sums a numeric field with no period", () => {
    expect(render("{{sum spending.amount}}")).toBe("65");
  });

  it("restricts to today, keeping records with no instant", () => {
    expect(render("{{count spending today}}")).toBe("2");
    expect(render("{{sum spending.amount today}}")).toBe("15");
  });

  it("restricts to the Monday-based week, keeping records with no instant", () => {
    expect(render("{{count spending week}}")).toBe("3");
    expect(render("{{sum spending.amount week}}")).toBe("35");
  });

  it("counts a record with no instant in both periods", () => {
    const only: TemplateRecord[] = [{ id: "x", amount: 7 }];
    expect(renderTemplate("{{count spending today}}/{{count spending week}}", only, "spending", clock, "en")).toBe("1/1");
  });

  it("groups digits for the UI language", () => {
    const big: TemplateRecord[] = [{ id: "x", amount: 1234567 }];
    expect(renderTemplate("{{sum spending.amount}}", big, "spending", clock, "en")).toBe("1,234,567");
    expect(renderTemplate("{{sum spending.amount}}", big, "spending", clock, "es")).toBe("1.234.567");
  });

  it("passes every other character through unchanged", () => {
    expect(render("Spent {{sum spending.amount}} in {{count spending}} items!")).toBe("Spent 65 in 4 items!");
  });

  it.each(["{{}}", "{{count}}", "{{avg spending}}", "{{sum spending}}", "{{count spending year}}", "{{count spending.amount}}"])(
    "turns malformed expression %s into an em dash",
    (template) => {
      expect(render(template)).toBe(EM_DASH);
    },
  );

  it("turns a collection other than the block's reads into an em dash", () => {
    expect(render("{{count tasks}}")).toBe(EM_DASH);
    expect(render("{{sum tasks.amount week}}")).toBe(EM_DASH);
  });

  it("turns every expression into an em dash when the block reads nothing", () => {
    expect(renderTemplate("{{count spending}}", records, undefined, clock, "en")).toBe(EM_DASH);
  });
});

describe("parseExpression", () => {
  it("parses count and sum with an optional period", () => {
    expect(parseExpression("count spending")).toEqual({ kind: "count", collection: "spending", period: undefined });
    expect(parseExpression(" sum spending.amount week ")).toEqual({
      kind: "sum",
      collection: "spending",
      field: "amount",
      period: "week",
    });
  });

  it("returns null when malformed", () => {
    expect(parseExpression("nonsense")).toBeNull();
  });
});

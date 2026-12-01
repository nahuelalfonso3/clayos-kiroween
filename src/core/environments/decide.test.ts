import { describe, expect, it } from "vitest";
import { VISUAL_EVOLUTION_CONFIG } from "../visual/visual-evolution-config";
import { ENVIRONMENT_CONFIG } from "./config";
import { decideEnvironment, ruleDecision } from "./decide";
import type { EnvironmentId, EnvironmentInput } from "./types";

const MADRID = "Europe/Madrid";

/** November: Madrid is UTC+1, so local hh:mm is (hh-1):mm in UTC. */
const madrid = (hh: number, mm: number, day = 24): Date =>
  new Date(Date.UTC(2026, 10, day, hh - 1, mm));

const input = (at: Date, over: Partial<EnvironmentInput> = {}): EnvironmentInput => ({
  at,
  timeZone: MADRID,
  blocks: [],
  pin: null,
  hold: null,
  previous: "everyday",
  ...over,
});

describe("ruleDecision windows (Europe/Madrid)", () => {
  const cases: Array<[number, number, EnvironmentId]> = [
    [4, 59, "night"],
    [5, 0, "morning"],
    [9, 59, "morning"],
    [10, 0, "everyday"],
    [20, 59, "everyday"],
    [21, 0, "night"],
  ];
  for (const [h, m, env] of cases) {
    it(`${h}:${String(m).padStart(2, "0")} is ${env}`, () => {
      expect(ruleDecision(input(madrid(h, m))).environment).toBe(env);
    });
  }

  it("gives the clock causes", () => {
    expect(ruleDecision(input(madrid(21, 0))).cause).toBe("clock-night");
    expect(ruleDecision(input(madrid(7, 0))).cause).toBe("clock-morning");
    expect(ruleDecision(input(madrid(12, 0))).cause).toBe("clock-day");
  });
});

describe("Study_Blocks", () => {
  it("picks the later end among overlapping blocks, whatever the order", () => {
    const a = { start: "2026-11-24T10:00:00.000Z", end: "2026-11-24T12:00:00.000Z" };
    const b = { start: "2026-11-24T10:30:00.000Z", end: "2026-11-24T14:00:00.000Z" };
    const at = new Date("2026-11-24T11:00:00Z");
    for (const blocks of [[a, b], [b, a]]) {
      const d = ruleDecision(input(at, { blocks }));
      expect(d.environment).toBe("study");
      expect(d.cause).toBe("calendar");
      expect(d.values.until).toBe(b.end);
    }
  });

  it("treats start as inside and end as outside", () => {
    const block = { start: "2026-11-24T10:00:00.000Z", end: "2026-11-24T12:00:00.000Z" };
    expect(ruleDecision(input(new Date(block.start), { blocks: [block] })).environment).toBe("study");
    expect(ruleDecision(input(new Date(block.end), { blocks: [block] })).environment).not.toBe("study");
  });

  it("uses block-ended only right after Study", () => {
    const at = madrid(12, 0);
    expect(ruleDecision(input(at, { previous: "study" })).cause).toBe("block-ended");
    expect(ruleDecision(input(at, { previous: "everyday" })).cause).toBe("clock-day");
    expect(ruleDecision(input(at, { previous: "night" })).cause).toBe("clock-day");
  });
});

describe("decideEnvironment priority", () => {
  it("a Pin beats a running block", () => {
    const block = { start: "2026-11-24T10:00:00.000Z", end: "2026-11-24T14:00:00.000Z" };
    const { decision } = decideEnvironment(
      input(new Date("2026-11-24T11:00:00Z"), { blocks: [block], pin: "morning" }),
    );
    expect(decision.environment).toBe("morning");
    expect(decision.cause).toBe("pin");
    expect(decision.values.pinned).toBe("morning");
  });

  it("keeps a Hold at 21:30 and releases it the next morning", () => {
    const hold = { kept: "everyday" as const, undone: "night" as const };
    const evening = decideEnvironment(input(madrid(21, 30), { hold, previous: "everyday" }));
    expect(evening.decision.environment).toBe("everyday");
    expect(evening.hold).toEqual(hold);

    const morning = decideEnvironment(input(madrid(6, 0, 25), { hold, previous: "everyday" }));
    expect(morning.decision.environment).toBe("morning");
    expect(morning.hold).toBeNull();
  });
});

describe("purity", () => {
  it("gives deep-equal results that are not the same object", () => {
    const i = input(madrid(21, 5));
    const a = decideEnvironment(i);
    const b = decideEnvironment(i);
    expect(a).toEqual(b);
    expect(a.decision).not.toBe(b.decision);
    expect(a.decision.values).not.toBe(b.decision.values);
  });

  it("shares the Spec 5 night window object", () => {
    expect(ENVIRONMENT_CONFIG.nightWindow).toBe(VISUAL_EVOLUTION_CONFIG.nightWindow);
  });
});

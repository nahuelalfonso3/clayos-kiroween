// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Block } from "../../core/genome";
import type { Clock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { EndCondition, KitEvent, KitPieceProps, PieceState } from "../types";
import { Timer } from "./Timer";

const t = createTranslator(en);

const STEPS = [
  { label: "Jumping jacks", seconds: 10, hint: "Keep a steady pace" },
  { label: "Wall sit", seconds: 5 },
  { label: "Push-ups", seconds: 3 },
];

function block(props: Record<string, unknown> = { steps: STEPS }): Block {
  return { id: "b1", type: "timer", props } as unknown as Block;
}

let nowMs = 0;
const clock: Clock = { now: () => new Date(nowMs) };

function setup(opts: { block?: Block; state?: PieceState; endMessage?: string } = {}) {
  const events: KitEvent[] = [];
  const reportEnd = vi.fn((_c: EndCondition) => undefined);
  const retry = vi.fn();
  const props: KitPieceProps = {
    block: opts.block ?? block(),
    records: [],
    state: opts.state ?? "ready",
    ...(opts.endMessage === undefined ? {} : { endMessage: opts.endMessage }),
    clock,
    random: createRandom(1),
    t,
    emit: (event) => void events.push(event),
    write: () => Promise.resolve({ ok: true as const }),
    reportEnd,
    retry,
  };
  const utils = render(<Timer {...props} />);
  return { ...utils, events, reportEnd, retry, types: () => events.map((e) => e.type) };
}

/** Moves the controllable Clock and the fake timers forward together. */
function advance(ms: number): void {
  nowMs += ms;
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

const press = (name: string): void => {
  act(() => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

beforeEach(() => {
  nowMs = Date.UTC(2025, 0, 10, 12);
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Timer states", () => {
  it("renders the loading skeleton (10.5)", () => {
    setup({ state: "loading" });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
  });

  it("renders the error state with a working retry (10.5)", () => {
    const { retry } = setup({ state: "error" });
    press("Retry");
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("renders the empty state when the state is empty (10.5)", () => {
    setup({ state: "empty" });
    expect(screen.getByText(en["kit.empty.timer"])).toBeTruthy();
  });

  it("renders the end message in the ended state (10.5)", () => {
    setup({ state: "ended", endMessage: "Workout done." });
    expect(screen.getByText("Workout done.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
  });

  it("renders the first step in the ready state (17.1)", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Jumping jacks" })).toBeTruthy();
    expect(screen.getByText("0:10")).toBeTruthy();
    expect(screen.getByText("Keep a steady pace")).toBeTruthy();
    expect(screen.getByText("Exercise 1 of 3")).toBeTruthy();
    expect(screen.getByText("Next: Wall sit")).toBeTruthy();
    expect(screen.getByText("0:18 remaining in total")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
  });
});

describe("Timer rests", () => {
  it("counts only exercises and shows Rest without a number", () => {
    const steps = [
      { label: "Squats", seconds: 5 },
      { label: "Rest", seconds: 3 },
      { label: "Lunges", seconds: 5 },
    ];
    setup({ block: block({ steps }) });
    expect(screen.getByText("Exercise 1 of 2")).toBeTruthy();
    press("Start");
    advance(5000);
    expect(screen.getByText(en["kit.timer.rest"], { selector: "p" })).toBeTruthy();
    expect(screen.queryByText(/Exercise \d/)).toBeNull();
    expect(screen.getByText("Next: Lunges")).toBeTruthy();
    advance(3000);
    expect(screen.getByText("Exercise 2 of 2")).toBeTruthy();
  });
});
describe("Timer invalid steps", () => {
  it.each([
    ["no steps", { steps: [] }],
    ["missing steps", {}],
    ["blank label", { steps: [{ label: " ", seconds: 5 }] }],
    ["zero seconds", { steps: [{ label: "A", seconds: 0 }] }],
    ["fractional seconds", { steps: [{ label: "A", seconds: 1.5 }] }],
    ["negative seconds", { steps: [{ label: "A", seconds: -3 }] }],
    ["string seconds", { steps: [{ label: "A", seconds: "5" }] }],
  ])("draws empty for %s (17.7)", (_name, props) => {
    setup({ block: block(props) });
    expect(screen.getByText(en["kit.empty.timer"])).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
  });

  it("drops invalid steps and keeps the valid ones (17.7)", () => {
    setup({ block: block({ steps: [{ label: "", seconds: 5 }, { label: "Plank", seconds: 20 }] }) });
    expect(screen.getByRole("heading", { name: "Plank" })).toBeTruthy();
    expect(screen.getByText("Exercise 1 of 1")).toBeTruthy();
  });
});

describe("Timer countdown", () => {
  it("starts the task and counts down from the Clock (17.2)", () => {
    const { types } = setup();
    press("Start");
    expect(types()).toEqual(["taskStarted", "step"]);
    advance(4000);
    expect(screen.getByText("0:06")).toBeTruthy();
    expect(screen.getByText("0:14 remaining in total")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });

  it("shows time within 1 second of the Clock (17.2)", () => {
    setup();
    press("Start");
    advance(2500);
    // 7.5 s left rounds up to 8 s.
    expect(screen.getByText("0:08")).toBeTruthy();
  });

  it("auto-advances to the next step by default (17.3)", () => {
    setup();
    press("Start");
    advance(10_000);
    expect(screen.getByRole("heading", { name: "Wall sit" })).toBeTruthy();
    expect(screen.getByText("Exercise 2 of 3")).toBeTruthy();
    expect(screen.getByText("0:05")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });

  it("carries overshoot into the next step (17.3)", () => {
    setup();
    press("Start");
    advance(12_000);
    expect(screen.getByRole("heading", { name: "Wall sit" })).toBeTruthy();
    expect(screen.getByText("0:03")).toBeTruthy();
  });

  it("waits for a press between steps when autoAdvance is false (17.3)", () => {
    setup({ block: block({ steps: STEPS, autoAdvance: false }) });
    press("Start");
    advance(10_000);
    expect(screen.getByRole("heading", { name: "Wall sit" })).toBeTruthy();
    expect(screen.getByText("0:05")).toBeTruthy();
    advance(3000);
    expect(screen.getByText("0:05")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
  });
});

describe("Timer pause, resume and skip", () => {
  it("pauses and keeps the remaining time (17.4)", () => {
    setup();
    press("Start");
    advance(3000);
    press("Pause");
    advance(5000);
    expect(screen.getByText("0:07")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
  });

  it("resumes from the paused time (17.4)", () => {
    const { types } = setup();
    press("Start");
    advance(3000);
    press("Pause");
    advance(5000);
    press("Resume");
    advance(2000);
    expect(screen.getByText("0:05")).toBeTruthy();
    expect(types().filter((type) => type === "step")).toHaveLength(3);
  });

  it("skips to the next step while running and keeps running (17.5)", () => {
    setup();
    press("Start");
    advance(1000);
    press("Skip");
    expect(screen.getByRole("heading", { name: "Wall sit" })).toBeTruthy();
    expect(screen.getByText("0:05")).toBeTruthy();
    advance(1000);
    expect(screen.getByText("0:04")).toBeTruthy();
  });

  it("skips to the next step while idle without starting it (17.5)", () => {
    setup();
    press("Skip");
    expect(screen.getByRole("heading", { name: "Wall sit" })).toBeTruthy();
    advance(3000);
    expect(screen.getByText("0:05")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
  });
});

describe("Timer end", () => {
  it("reports timerDone and emits taskFinished after the last step (17.6)", () => {
    const { reportEnd, types } = setup({ endMessage: "Well done." });
    press("Start");
    advance(18_000);
    expect(reportEnd).toHaveBeenCalledTimes(1);
    expect(reportEnd).toHaveBeenCalledWith("timerDone");
    expect(types()).toContain("taskFinished");
    expect(types()).not.toContain("abandoned");
    expect(screen.getByText("Well done.")).toBeTruthy();
  });

  it("reports the end when the last step is skipped (17.6)", () => {
    const { reportEnd, types } = setup({ block: block({ steps: [{ label: "Only", seconds: 30 }] }) });
    press("Start");
    press("Skip");
    expect(reportEnd).toHaveBeenCalledWith("timerDone");
    expect(types().at(-1)).toBe("taskFinished");
  });

  it("emits abandoned on unmount while a task is open", () => {
    const { unmount, types } = setup();
    press("Start");
    unmount();
    expect(types().at(-1)).toBe("abandoned");
  });
});

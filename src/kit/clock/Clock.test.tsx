// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Block } from "../../core/genome";
import type { Clock as TimeClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { KitEvent, PieceState } from "../types";
import { Clock } from "./Clock";
import { deviceZone } from "./clock-face";

const t = createTranslator(en);
// With fake timers, Date follows the fake time, so this clock moves with advanceTimersByTime.
const fakeClock: TimeClock = { now: () => new Date() };
const START = new Date("2026-01-14T12:00:30.000Z");

function draw(
  props: Record<string, unknown>,
  extra: { visible?: boolean; locale?: string; state?: PieceState; emit?: (e: KitEvent) => void } = {},
) {
  const block = { id: "clock", type: "clock", props } as unknown as Block;
  const make = (visible: boolean | undefined) => (
    <Clock
      block={block}
      records={[]}
      state={extra.state ?? "ready"}
      endMessage="Done."
      clock={fakeClock}
      random={createRandom(1)}
      t={t}
      emit={extra.emit ?? vi.fn()}
      write={vi.fn(() => Promise.resolve({ ok: true as const }))}
      reportEnd={vi.fn()}
      retry={vi.fn()}
      visible={visible}
      locale={extra.locale}
    />
  );
  const utils = render(make(extra.visible));
  return { ...utils, setVisible: (v: boolean) => utils.rerender(make(v)) };
}

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const MVD_NY = { zones: ["America/Montevideo", "America/New_York"], labels: ["Montevideo", "New York"] };

describe("Clock piece", () => {
  it("shows each zone's time from the injected clock, with accessible names", () => {
    draw(MVD_NY);
    expect(screen.getByText("9:00")).toBeTruthy();
    expect(screen.getByText("7:00")).toBeTruthy();
    expect(screen.getByLabelText("Montevideo: 9:00")).toBeTruthy();
    expect(screen.getByLabelText("New York: 7:00")).toBeTruthy();
    expect(screen.getAllByRole("group").length).toBe(3);
  });

  it("ticks every minute without showSeconds", () => {
    draw(MVD_NY);
    advance(29_000);
    expect(screen.getByText("9:00")).toBeTruthy();
    advance(1_000);
    expect(screen.getByText("9:01")).toBeTruthy();
    advance(60_000);
    expect(screen.getByText("9:02")).toBeTruthy();
  });

  it("ticks every second with showSeconds", () => {
    draw({ ...MVD_NY, showSeconds: true });
    expect(screen.getByText("9:00:30")).toBeTruthy();
    advance(1_000);
    expect(screen.getByText("9:00:31")).toBeTruthy();
    advance(2_000);
    expect(screen.getByText("9:00:33")).toBeTruthy();
  });

  it("pauses while visible is false and catches up when shown", () => {
    const view = draw(MVD_NY, { visible: false });
    advance(5 * 60_000);
    expect(screen.getByText("9:00")).toBeTruthy();
    view.setVisible(true);
    expect(screen.getByText("9:05")).toBeTruthy();
  });

  it("stops ticking when it becomes hidden", () => {
    const view = draw(MVD_NY);
    view.setVisible(false);
    advance(3 * 60_000);
    expect(screen.getByText("9:00")).toBeTruthy();
  });

  it("uses labels, else the zone's own label", () => {
    draw({ zones: ["America/Montevideo", "Asia/Tokyo"], labels: ["Home"] });
    expect(screen.getByText("Home")).toBeTruthy();
    expect(screen.queryByText("Montevideo")).toBeNull();
    expect(screen.getByText("Tokyo")).toBeTruthy();
  });

  it("shows the device zone when there are no zones", () => {
    draw({});
    const rows = screen.getAllByRole("group").filter((el) => el.hasAttribute("aria-label"));
    expect(rows).toHaveLength(1);
    expect(deviceZone()).toBeTruthy();
  });

  it("formats in Spanish and honours hour12", () => {
    draw({ zones: ["America/Montevideo"], labels: ["MVD"], hour12: true }, { locale: "es" });
    expect(screen.getByText(/^9:00\s*a\.\s?m\.$/)).toBeTruthy();
  });

  it("formats 12-hour time in English", () => {
    draw({ zones: ["America/New_York"], labels: ["NY"], hour12: true }, { locale: "en-US" });
    expect(screen.getByText(/^7:00\s?AM$/)).toBeTruthy();
  });

  it("emits taskStarted and taskFinished once on mount, and not again on ticks", () => {
    const emit = vi.fn();
    draw(MVD_NY, { emit });
    advance(3 * 60_000);
    const types = emit.mock.calls.map(([e]) => (e as KitEvent).type);
    expect(types.filter((x) => x === "taskStarted")).toHaveLength(1);
    expect(types.filter((x) => x === "taskFinished")).toHaveLength(1);
  });

  it("draws loading, error, ended and empty states", () => {
    draw(MVD_NY, { state: "loading" });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
    cleanup();
    draw(MVD_NY, { state: "error" });
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    cleanup();
    draw(MVD_NY, { state: "ended" });
    expect(screen.getByText("Done.")).toBeTruthy();
    cleanup();
    draw(MVD_NY, { state: "empty" });
    expect(screen.getByText("No clock to show yet.")).toBeTruthy();
  });
});

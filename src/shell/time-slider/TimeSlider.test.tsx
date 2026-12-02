// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import gsap from "gsap";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createInMemoryStore } from "../../core/store";
import { buildFixtureWeek } from "../../core/simulation/testing/fixture-week";
import type { SimulatedWeek } from "../../core/simulation/types";
import { TimeSlider } from "./TimeSlider";

const SPECIES = "dev-news";
const EXTINCTION_AT = "2026-11-25T12:26:00.000Z";
const JUST_AFTER = "2026-11-25T13:00:00.000Z";

let week: SimulatedWeek;
beforeAll(async () => {
  week = await buildFixtureWeek();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, "matchMedia");
  Reflect.deleteProperty(window, "matchMedia");
});

function stubMatchMedia(reduce: boolean): void {
  const fn = (query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  });
  Object.defineProperty(window, "matchMedia", { value: fn, configurable: true, writable: true });
  Object.defineProperty(globalThis, "matchMedia", { value: fn, configurable: true, writable: true });
}

const range = (): HTMLInputElement => screen.getByRole("slider") as HTMLInputElement;
const valueText = (): string => range().getAttribute("aria-valuetext") ?? "";
const selections = (): number => screen.queryAllByTestId("event-icon-selection").length;
const drag = (iso: string): void => void fireEvent.change(range(), { target: { value: String(Date.parse(iso)) } });

describe("TimeSlider", () => {
  it("renders the title, label, subtitle, a range, play, ticks and events", () => {
    render(<TimeSlider week={week} species={SPECIES} />);
    expect(screen.getAllByText("Simulated week").length).toBeGreaterThan(0);
    expect(screen.getByTestId("simulated-label").textContent).toBe("Simulated week");
    expect(screen.getByText("Simulated week: the real engine, run on simulated use.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play the week" })).toBeTruthy();
    expect(screen.getByTestId("week-events").children.length).toBeGreaterThan(0);
    expect(range().getAttribute("aria-label")).toBe("Simulated week");
    expect(range().getAttribute("list")).toBeTruthy();
  });

  it("starts at the end of the week (13.13)", () => {
    render(<TimeSlider week={week} species={SPECIES} />);
    expect(Number(range().value)).toBe(Date.parse(week.end));
    expect(range().max).toBe(String(Date.parse(week.end)));
    expect(selections()).toBe(3);
  });

  it("Home shows no Selection and End shows them all (13.5, 13.11)", () => {
    render(<TimeSlider week={week} species={SPECIES} />);
    fireEvent.keyDown(range(), { key: "Home" });
    expect(Number(range().value)).toBe(Date.parse(week.start));
    expect(selections()).toBe(0);
    fireEvent.keyDown(range(), { key: "End" });
    expect(Number(range().value)).toBe(Date.parse(week.end));
    expect(selections()).toBe(3);
  });

  it("ArrowLeft moves the value text back an hour, with no leading zero (13.2, 13.11)", () => {
    const short = { ...week, end: "2026-11-25T12:05:00.000Z" } as SimulatedWeek;
    render(<TimeSlider week={short} species={SPECIES} />);
    expect(valueText()).toBe("Day 3, 9:05");
    expect(screen.getAllByText("Day 3, 9:05").length).toBeGreaterThan(0);
    fireEvent.keyDown(range(), { key: "ArrowLeft" });
    expect(valueText()).toBe("Day 3, 8:05");
    fireEvent.keyDown(range(), { key: "ArrowRight" });
    expect(valueText()).toBe("Day 3, 9:05");
  });

  it("runs the extinction motion once when the instant crosses the extinction", () => {
    stubMatchMedia(false);
    render(<TimeSlider week={week} species={SPECIES} />);
    drag("2026-11-25T10:00:00.000Z");
    const timeline = vi.spyOn(gsap, "timeline");
    drag(JUST_AFTER);
    expect(timeline).toHaveBeenCalledTimes(1);
    drag("2026-11-25T14:00:00.000Z");
    drag(JUST_AFTER);
    expect(timeline).toHaveBeenCalledTimes(1);
    expect(Date.parse(JUST_AFTER)).toBeGreaterThan(Date.parse(EXTINCTION_AT));
  });

  it("only fades under Reduced_Motion (13.12)", () => {
    stubMatchMedia(true);
    render(<TimeSlider week={week} species={SPECIES} />);
    drag("2026-11-25T10:00:00.000Z");
    const timeline = vi.spyOn(gsap, "timeline");
    const to = vi.spyOn(gsap, "to");
    drag(JUST_AFTER);
    expect(timeline).not.toHaveBeenCalled();
    const fade = to.mock.calls.map((c) => c[1] as gsap.TweenVars).find((v) => v.opacity === 0);
    expect(fade).toBeTruthy();
    expect(fade?.scale).toBeUndefined();
    expect(fade?.x).toBeUndefined();
  });

  it("renders a Hypothesis as plain text, never as markup (13.5)", () => {
    const hostile = {
      ...week,
      events: week.events.map((e) =>
        e.kind === "mutation" ? { ...e, values: { ...e.values, hypothesis: "<img src=x>" } } : e,
      ),
    } as SimulatedWeek;
    const { container } = render(<TimeSlider week={hostile} species={SPECIES} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByTestId("event-hypothesis")[0]?.textContent).toBe("One mutation: <img src=x>");
  });

  it("changes no store record, emits no Kit_Event and leaves the theme alone while dragging (13.10)", async () => {
    const real = createInMemoryStore().store;
    const store = { ...real, put: vi.fn(real.put), remove: vi.fn(real.remove), defineCollection: vi.fn(real.defineCollection) };
    const spies = [store.put, store.remove, store.defineCollection];
    const kitEvents = vi.fn();
    document.addEventListener("clay-kit-event", kitEvents);
    document.documentElement.style.setProperty("--clay-color-ink", "#111111");
    const styleBefore = document.documentElement.getAttribute("style");
    const weekBefore = JSON.stringify(week);
    render(<TimeSlider week={week} species={SPECIES} />);
    for (const key of ["Home", "ArrowRight", "PageUp", "End", "ArrowLeft"]) fireEvent.keyDown(range(), { key });
    drag(JUST_AFTER);
    fireEvent.click(screen.getByRole("button", { name: "Play the week" }));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(kitEvents).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute("style")).toBe(styleBefore);
    expect(JSON.stringify(week)).toBe(weekBefore);
    document.documentElement.removeAttribute("style");
    document.removeEventListener("clay-kit-event", kitEvents);
  });
});

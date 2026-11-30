// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Block } from "../../core/genome";
import { createRandom } from "../../core/time/random";
import { fixedClock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { KitEvent, KitPieceProps, KitRecord, PieceState } from "../types";
import { Calendar } from "./Calendar";

const t = createTranslator(en);

function block(props: Record<string, unknown> = {}): Block {
  return { id: "b1", type: "calendar", props, reads: "events" } as unknown as Block;
}

/** A local-time instant (month is 1-based) as an ISO string. */
const at = (month: number, day: number, hour = 10): string => new Date(2025, month - 1, day, hour).toISOString();

const rec = (id: string, extra: Record<string, unknown> = {}): KitRecord => ({ id, ...extra });

/** The fixed Clock is Friday, 10 January 2025 (local). */
function setup(
  records: readonly KitRecord[],
  opts: { block?: Block; state?: PieceState; endMessage?: string } = {},
) {
  const events: KitEvent[] = [];
  const retry = vi.fn();
  const props: KitPieceProps = {
    block: opts.block ?? block(),
    records,
    state: opts.state ?? "ready",
    ...(opts.endMessage === undefined ? {} : { endMessage: opts.endMessage }),
    clock: fixedClock(new Date(2025, 0, 10, 12)),
    random: createRandom(1),
    t,
    emit: (event: KitEvent) => void events.push(event),
    write: () => Promise.resolve({ ok: true as const }),
    reportEnd: vi.fn(),
    retry,
  };
  const utils = render(<Calendar {...props} />);
  return { ...utils, events, retry };
}

const cells = (container: HTMLElement): string[] =>
  Array.from(container.querySelectorAll("[data-day]")).map((el) => el.getAttribute("data-day") ?? "");

afterEach(cleanup);

describe("Calendar states", () => {
  it("renders the loading skeleton (10.5)", () => {
    setup([], { state: "loading" });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
  });

  it("renders the error state with a working retry (10.5)", () => {
    const { retry } = setup([], { state: "error" });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("draws the grid with the empty line when no record is in the period (16.6)", () => {
    const { container } = setup([rec("a", { title: "far", at: at(3, 1) })]);
    expect(cells(container)).toHaveLength(7);
    expect(screen.getByText(en["kit.empty.calendar"])).toBeTruthy();
  });

  it("renders the end message in the ended state (10.5)", () => {
    const { container } = setup([rec("a", { title: "x", at: at(1, 10) })], {
      state: "ended",
      endMessage: "You're up to date.",
    });
    expect(screen.getByText("You're up to date.")).toBeTruthy();
    expect(cells(container)).toHaveLength(0);
  });

  it("renders the grid and records in the ready state (10.5)", () => {
    setup([rec("a", { title: "Dentist", at: at(1, 8) })]);
    expect(screen.getByText("Dentist")).toBeTruthy();
    expect(screen.queryByText(en["kit.empty.calendar"])).toBeNull();
  });
});

describe("Calendar grids", () => {
  it("shows the Monday-to-Sunday week holding the Clock's day by default (16.1, 16.2)", () => {
    const { container } = setup([]);
    expect(cells(container)).toEqual([
      "2025-01-06",
      "2025-01-07",
      "2025-01-08",
      "2025-01-09",
      "2025-01-10",
      "2025-01-11",
      "2025-01-12",
    ]);
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });

  it("shows the month as whole Monday-start weeks (16.1, 16.2)", () => {
    const { container } = setup([], { block: block({ view: "month" }) });
    const days = cells(container);
    expect(days).toHaveLength(35);
    expect(days[0]).toBe("2024-12-30");
    expect(days[34]).toBe("2025-02-02");
    expect(days).toContain("2025-01-31");
  });

  it("marks today only (16.3)", () => {
    const { container } = setup([], { block: block({ view: "month" }) });
    const marked = container.querySelectorAll('[data-today="true"]');
    expect(marked).toHaveLength(1);
    expect(marked[0]?.getAttribute("data-day")).toBe("2025-01-10");
    expect(marked[0]?.getAttribute("aria-current")).toBe("date");
  });
});

describe("Calendar records", () => {
  it("places records on their local day and shows label, else title (16.4)", () => {
    const { container } = setup([
      rec("a", { label: "Standup", title: "ignored", at: at(1, 7) }),
      rec("b", { title: "Dentist", at: at(1, 9, 23) }),
    ]);
    const mon = container.querySelector('[data-day="2025-01-07"]') as HTMLElement;
    const thu = container.querySelector('[data-day="2025-01-09"]') as HTMLElement;
    expect(within(mon).getByText("Standup")).toBeTruthy();
    expect(within(mon).queryByText("ignored")).toBeNull();
    expect(within(thu).getByText("Dentist")).toBeTruthy();
  });

  it("lists a pressed day's records below the grid and emits a step (16.5)", () => {
    const { container, events } = setup([
      rec("a", { title: "One", at: at(1, 8, 9) }),
      rec("b", { label: "Two", at: at(1, 8, 15) }),
      rec("c", { title: "Other", at: at(1, 9) }),
    ]);
    expect(screen.queryByRole("list")).toBeNull();
    act(() => {
      fireEvent.click(container.querySelector('[data-day="2025-01-08"]') as HTMLElement);
    });
    const items = within(screen.getByRole("list"))
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(items).toEqual(["One", "Two"]);
    expect(screen.getByText("Entries on 2025-01-08")).toBeTruthy();
    expect(events.map((e) => e.type)).toEqual(["taskStarted", "step"]);
  });

  it("says so when the pressed day has no records (16.5)", () => {
    const { container } = setup([rec("a", { title: "One", at: at(1, 8) })]);
    act(() => {
      fireEvent.click(container.querySelector('[data-day="2025-01-11"]') as HTMLElement);
    });
    expect(screen.getByText(en["kit.calendar.day-empty"])).toBeTruthy();
  });
});

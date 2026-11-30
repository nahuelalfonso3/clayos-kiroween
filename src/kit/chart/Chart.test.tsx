// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Block } from "../../core/genome";
import { createRandom } from "../../core/time/random";
import { fixedClock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { KitPieceProps, KitRecord, PieceState } from "../types";
import { Chart } from "./Chart";

const t = createTranslator(en);

function block(props: Record<string, unknown> = {}): Block {
  return { id: "b1", type: "chart", props, reads: "items" } as unknown as Block;
}

/** A local-time instant as an ISO string, so day keys do not depend on the host zone. */
const at = (day: number, hour = 10): string => new Date(2025, 0, day, hour).toISOString();

const rec = (id: string, extra: Record<string, unknown> = {}): KitRecord => ({ id, ...extra });

function setup(records: readonly KitRecord[], opts: { block?: Block; state?: PieceState; endMessage?: string } = {}) {
  const retry = vi.fn();
  const props: KitPieceProps = {
    block: opts.block ?? block(),
    records,
    state: opts.state ?? "ready",
    ...(opts.endMessage === undefined ? {} : { endMessage: opts.endMessage }),
    clock: fixedClock(new Date(2025, 0, 10, 12)),
    random: createRandom(1),
    t,
    emit: vi.fn(),
    write: vi.fn(() => Promise.resolve({ ok: true as const })),
    reportEnd: vi.fn(),
    retry,
  };
  return { ...render(<Chart {...props} />), retry };
}

const label = (): string => screen.getByRole("img").getAttribute("aria-label") ?? "";

afterEach(cleanup);

describe("Chart states", () => {
  it("renders the loading skeleton (10.5)", () => {
    setup([], { state: "loading" });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
  });

  it("renders the error state with a working retry (10.5)", () => {
    const { retry } = setup([], { state: "error" });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("renders the empty message when every bar is zero (15.5)", () => {
    setup([rec("a", { at: at(1), amount: 5 })]);
    expect(screen.getByText(en["kit.empty.chart"])).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("renders the end message in the ended state (10.5)", () => {
    setup([rec("a", { at: at(10), amount: 5 })], { state: "ended", endMessage: "You're up to date." });
    expect(screen.getByText("You're up to date.")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("renders seven bars in the ready state (15.1)", () => {
    const { container } = setup([rec("a", { at: at(10), amount: 5 })]);
    expect(container.querySelectorAll("rect")).toHaveLength(7);
  });
});

describe("Chart sums and colors", () => {
  it("sums the field per local day over the last 7 days ending today (15.1, 15.2)", () => {
    setup([
      rec("a", { at: at(10, 8), amount: 5 }),
      rec("b", { at: at(10, 20), amount: 7 }),
      rec("c", { at: at(8), amount: 3 }),
      rec("d", { at: at(3), amount: 100 }),
      rec("e", { amount: 50 }),
    ]);
    const text = label();
    expect(text).toContain("2025-01-04: 0");
    expect(text).toContain("2025-01-08: 3");
    expect(text).toContain("2025-01-10: 12");
    expect(text).not.toContain("2025-01-03");
    expect(text).not.toContain("100");
  });

  it("honors the days and field props (15.1, 15.2)", () => {
    const { container } = setup([rec("a", { at: at(10), cost: 4, amount: 9 })], {
      block: block({ days: 3, field: "cost" }),
    });
    expect(container.querySelectorAll("rect")).toHaveLength(3);
    expect(label()).toContain("2025-01-10: 4");
  });

  it("draws today's bar with accent and the others with accent-soft (15.3)", () => {
    const { container } = setup([rec("a", { at: at(10), amount: 5 }), rec("b", { at: at(9), amount: 2 })]);
    const rects = Array.from(container.querySelectorAll("rect"));
    const today = rects.filter((r) => r.getAttribute("data-today") === "true");
    expect(today).toHaveLength(1);
    expect(today[0]).toBe(rects[rects.length - 1]);
    expect((today[0] as SVGElement).style.fill).toBe("var(--clay-color-accent)");
    for (const r of rects.slice(0, -1)) {
      expect((r as SVGElement).style.fill).toBe("var(--clay-color-accent-soft)");
    }
  });

  it("skips non-finite values (15.2)", () => {
    setup([
      rec("a", { at: at(10), amount: 5 }),
      rec("b", { at: at(10), amount: Number.NaN }),
      rec("c", { at: at(10), amount: Number.POSITIVE_INFINITY }),
      rec("d", { at: at(10), amount: "9" }),
    ]);
    expect(label()).toContain("2025-01-10: 5");
  });
});

describe("Chart text alternative", () => {
  it("lists each day and its sum (15.4)", () => {
    setup([rec("a", { at: at(9), amount: 2 })]);
    const text = label();
    expect(text).toContain("last 7 days");
    for (let day = 4; day <= 10; day += 1) {
      expect(text).toContain(`2025-01-${String(day).padStart(2, "0")}: ${day === 9 ? 2 : 0}`);
    }
  });
});

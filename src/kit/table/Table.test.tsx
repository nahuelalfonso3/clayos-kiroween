// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Block } from "../../core/genome";
import { createRandom } from "../../core/time/random";
import { fixedClock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { KitEvent, KitPieceProps, KitRecord, PieceState } from "../types";
import { Table } from "./Table";

const t = createTranslator(en);

function block(props: Record<string, unknown> = {}): Block {
  return { id: "b1", type: "table", props, reads: "items" } as unknown as Block;
}

const rec = (id: string, extra: Record<string, unknown> = {}): KitRecord => ({ id, ...extra });

function setup(
  records: readonly KitRecord[],
  opts: { block?: Block; state?: PieceState; endMessage?: string } = {},
) {
  const events: KitEvent[] = [];
  const emit = vi.fn((event: KitEvent) => void events.push(event));
  const retry = vi.fn();
  const props: KitPieceProps = {
    block: opts.block ?? block(),
    records,
    state: opts.state ?? "ready",
    ...(opts.endMessage === undefined ? {} : { endMessage: opts.endMessage }),
    clock: fixedClock(new Date(2025, 0, 10, 12)),
    random: createRandom(1),
    t,
    emit,
    write: vi.fn(() => Promise.resolve({ ok: true as const })),
    reportEnd: vi.fn(),
    retry,
  };
  const utils = render(<Table {...props} />);
  return { ...utils, events, retry };
}

const many = (n: number): KitRecord[] =>
  Array.from({ length: n }, (_, i) => rec(`r${i}`, { name: `item ${i}`, qty: i }));

/** The text of the first cell of every body row. */
const firstColumn = (): string[] =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.querySelector("td")?.textContent ?? "");

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Table states", () => {
  it("renders the loading skeleton (10.5)", () => {
    setup([], { state: "loading" });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
  });

  it("renders the error state with a working retry (10.5)", () => {
    const { retry } = setup([], { state: "error" });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("renders the empty prop, or the catalog line, for no records (14.5)", () => {
    setup([], { block: block({ empty: "Nothing logged." }) });
    expect(screen.getByText("Nothing logged.")).toBeTruthy();
    cleanup();
    setup([]);
    expect(screen.getByText(en["kit.empty.table"])).toBeTruthy();
  });

  it("renders the end message with the rows in the ended state (10.5)", () => {
    setup(many(2), { state: "ended", endMessage: "You're up to date." });
    expect(screen.getByText("You're up to date.")).toBeTruthy();
    expect(screen.getByText("item 0")).toBeTruthy();
  });

  it("renders header and rows in the ready state (10.5)", () => {
    setup(many(2));
    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
    expect(screen.getByText("item 1")).toBeTruthy();
  });
});

describe("Table columns", () => {
  it("defaults to the first record's fields other than id, in key order (14.1)", () => {
    setup([rec("a", { name: "Milk", price: 3, note: "cold" })]);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["name", "price", "note"]);
  });

  it("uses the columns prop when given (14.1)", () => {
    setup([rec("a", { name: "Milk", price: 3, note: "cold" })], { block: block({ columns: ["note", "name"] }) });
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["note", "name"]);
  });

  it("right-aligns numbers in mono (14.3)", () => {
    setup([rec("a", { name: "Milk", price: 3 })]);
    const cell = screen.getByText("3");
    expect(cell.className).toContain("font-mono");
    expect(cell.className).toContain("text-right");
    expect(screen.getByText("Milk").className).not.toContain("text-right");
  });
});

describe("Table sort", () => {
  it("sorts ascending on the first press, then descending on the next (14.2)", () => {
    setup([rec("a", { name: "b" }), rec("b", { name: "c" }), rec("c", { name: "a" })]);
    expect(firstColumn()).toEqual(["b", "c", "a"]);
    const header = screen.getByRole("button", { name: "name" });
    fireEvent.click(header);
    expect(firstColumn()).toEqual(["a", "b", "c"]);
    expect(screen.getByRole("columnheader").getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(header);
    expect(firstColumn()).toEqual(["c", "b", "a"]);
    expect(screen.getByRole("columnheader").getAttribute("aria-sort")).toBe("descending");
  });

  it("sorts numbers numerically, not as text (14.2)", () => {
    setup([rec("a", { qty: 10 }), rec("b", { qty: 9 }), rec("c", { qty: 100 })]);
    fireEvent.click(screen.getByRole("button", { name: "qty" }));
    expect(firstColumn()).toEqual(["9", "10", "100"]);
  });
});

describe("Table find", () => {
  it("shows no find field with 8 records, and one with 9 (14.6)", () => {
    setup(many(8));
    expect(screen.queryByRole("textbox")).toBeNull();
    cleanup();
    setup(many(9));
    expect(screen.getByRole("textbox")).toBeTruthy();
  });

  it("filters rows by the shown columns (14.6)", () => {
    vi.useFakeTimers();
    setup(many(10));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "item 7" } });
    expect(screen.getByText("item 7")).toBeTruthy();
    expect(screen.queryByText("item 1")).toBeNull();
  });
});

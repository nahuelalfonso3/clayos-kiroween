// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Block } from "../../core/genome";
import { createRandom } from "../../core/time/random";
import { fixedClock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { KitEvent, KitPieceProps, KitRecord, PieceState, WriteRequest } from "../types";
import { List } from "./List";

const t = createTranslator(en);

function block(props: Record<string, unknown> = {}, rest: Record<string, unknown> = {}): Block {
  return { id: "b1", type: "list", props, reads: "items", writes: "items", ...rest } as unknown as Block;
}

/** A local-time instant as an ISO string with an offset, so day keys do not depend on the host zone. */
const at = (day: number, hour = 10): string => new Date(2025, 0, day, hour).toISOString();

const rec = (id: string, extra: Record<string, unknown> = {}): KitRecord => ({ id, ...extra });

function setup(
  records: readonly KitRecord[],
  opts: { block?: Block; state?: PieceState; endMessage?: string } = {},
) {
  const events: KitEvent[] = [];
  const writes: WriteRequest[] = [];
  const emit = vi.fn((event: KitEvent) => void events.push(event));
  const write = vi.fn((req: WriteRequest) => {
    writes.push(req);
    return Promise.resolve({ ok: true as const });
  });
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
    write,
    reportEnd: vi.fn(),
    retry,
  };
  const utils = render(<List {...props} />);
  return { ...utils, events, writes, retry, types: () => events.map((e) => e.type) };
}

const many = (n: number): KitRecord[] =>
  Array.from({ length: n }, (_, i) => rec(`r${i}`, { name: `item ${i}`, qty: i }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("List states", () => {
  it("renders the loading skeleton (11.2)", () => {
    setup([], { state: "loading" });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
  });

  it("renders the error state with a working retry (11.2)", () => {
    const { retry } = setup([], { state: "error" });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("renders the empty message for no records (12.9)", () => {
    setup([]);
    expect(screen.getByText(en["kit.empty.list"])).toBeTruthy();
  });

  it("renders the end message in the ended state (11.2)", () => {
    setup(many(2), { state: "ended", endMessage: "You're up to date." });
    expect(screen.getByText("You're up to date.")).toBeTruthy();
    expect(screen.queryByText("item 0")).toBeNull();
  });

  it("renders rows in the ready state (11.2)", () => {
    setup(many(2));
    expect(screen.getByText("item 0")).toBeTruthy();
    expect(screen.getByText("item 1")).toBeTruthy();
  });
});

describe("List fields and grouping", () => {
  it("defaults to the first two fields other than id and at, second value in mono (12.1)", () => {
    setup([rec("a", { at: at(1), name: "Milk", price: 3, note: "x" })]);
    expect(screen.getByText("Milk")).toBeTruthy();
    const second = screen.getByText("3");
    expect(second.className).toContain("font-mono");
    expect(second.className).toContain("text-right");
    expect(screen.queryByText("x")).toBeNull();
  });

  it("uses the fields prop when given (12.1)", () => {
    setup([rec("a", { name: "Milk", price: 3, note: "cold" })], { block: block({ fields: ["name", "note"] }) });
    expect(screen.getByText("cold")).toBeTruthy();
    expect(screen.queryByText("3")).toBeNull();
  });

  it("groups by day, newest day first, undated last (12.2)", () => {
    setup(
      [
        rec("a", { at: at(3), name: "old" }),
        rec("b", { at: at(5), name: "new" }),
        rec("c", { name: "undated" }),
      ],
      { block: block({ groupBy: "day", fields: ["name"] }) },
    );
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings).toEqual(["Sun 5 Jan", "Fri 3 Jan", en["kit.list.undated"]]);
  });
  it("names today and yesterday in day headings", () => {
    setup(
      [rec("a", { at: at(9), name: "y" }), rec("b", { at: at(10), name: "t" })],
      { block: block({ groupBy: "day", fields: ["name"] }) },
    );
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual([
      en["kit.list.today"],
      en["kit.list.yesterday"],
    ]);
  });

  it("groups by a field, with a fallback heading when missing (12.3)", () => {
    setup(
      [rec("a", { kind: "fruit", name: "pear" }), rec("b", { kind: "veg", name: "kale" }), rec("c", { name: "salt" })],
      { block: block({ groupBy: "kind", fields: ["name"] }) },
    );
    const headings = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(headings).toEqual(["fruit", "veg", "Other"]);
  });
});

describe("List remove and Undo", () => {
  it("emits remove, shows Undo, and Undo puts the record back and emits undo (12.4, 12.5, 12.6)", async () => {
    const record = rec("a", { name: "Milk", price: 3 });
    const { writes, types } = setup([record]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove: Milk" }));
    });
    expect(writes).toEqual([{ op: "remove", id: "a" }]);
    expect(screen.getByText("Removed Milk.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    });
    expect(writes[1]).toEqual({ op: "put", record });
    expect(types()).toContain("undo");
    expect(screen.queryByText("Removed Milk.")).toBeNull();
  });

  it("hides Undo after 10 seconds (12.5)", async () => {
    vi.useFakeTimers();
    setup([rec("a", { name: "Milk", price: 3 })]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove: Milk" }));
    });
    act(() => void vi.advanceTimersByTime(9_999));
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("has no remove control unless writes equals reads (12.4)", () => {
    setup([rec("a", { name: "Milk" })], { block: block({}, { writes: undefined }) });
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
    cleanup();
    setup([rec("a", { name: "Milk" })], { block: block({}, { writes: "other" }) });
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  });
});

describe("List find", () => {
  it("shows no find field with 8 records, and one with 9 (12.7)", () => {
    setup(many(8));
    expect(screen.queryByRole("textbox")).toBeNull();
    cleanup();
    setup(many(9));
    expect(screen.getByRole("textbox")).toBeTruthy();
  });

  it("filters rows by the shown fields and emits one search per burst (12.7, 12.8)", () => {
    vi.useFakeTimers();
    const { types } = setup(many(10));
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "i" } });
    fireEvent.change(input, { target: { value: "item 7" } });
    expect(screen.getByText("item 7")).toBeTruthy();
    expect(screen.queryByText("item 1")).toBeNull();
    expect(types().filter((x) => x === "search")).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(1000));
    expect(types().filter((x) => x === "search")).toHaveLength(1);
  });

  it("says nothing matches when the filter removes every row (12.7)", () => {
    setup(many(10));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "zzz" } });
    expect(screen.getByText(en["kit.list.no-matches"])).toBeTruthy();
  });
});

describe("List task events", () => {
  it("emits taskStarted once then one step per control press (11.6, 11.7)", async () => {
    const { types } = setup([rec("a", { name: "A" }), rec("b", { name: "B" })]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove: A" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove: B" }));
    });
    expect(types()).toEqual(["taskStarted", "step", "step"]);
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Undo" })[0]!);
    });
    expect(types()).toEqual(["taskStarted", "step", "step", "step", "undo"]);
  });

  it("emits nothing before the first interaction and abandoned on unmount after one (11.8)", async () => {
    const { types, unmount } = setup([rec("a", { name: "A" })]);
    expect(types()).toEqual([]);
    unmount();
    expect(types()).toEqual([]);

    const second = setup([rec("a", { name: "A" })]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove: A" }));
    });
    second.unmount();
    expect(second.types()).toEqual(["taskStarted", "step", "abandoned"]);
  });

  it("starts a task on the first find keystroke (11.7)", () => {
    vi.useFakeTimers();
    const { types } = setup(many(10));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "a" } });
    expect(types()).toEqual(["taskStarted"]);
  });
});

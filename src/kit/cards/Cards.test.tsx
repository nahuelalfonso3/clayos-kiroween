// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Block } from "../../core/genome";
import { createRandom } from "../../core/time/random";
import { fixedClock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { KitEvent, KitPieceProps, KitRecord, PieceState, WriteRequest } from "../types";
import { Cards } from "./Cards";

const t = createTranslator(en);

function block(props: Record<string, unknown> = {}): Block {
  return { id: "b1", type: "cards", props, reads: "stories" } as unknown as Block;
}

const rec = (id: string, extra: Record<string, unknown> = {}): KitRecord => ({ id, ...extra });

function setup(
  records: readonly KitRecord[],
  opts: { block?: Block; state?: PieceState; endMessage?: string } = {},
) {
  const events: KitEvent[] = [];
  const emit = vi.fn((event: KitEvent) => void events.push(event));
  const reportEnd = vi.fn();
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
    write: vi.fn((_req: WriteRequest) => Promise.resolve({ ok: true as const })),
    reportEnd,
    retry,
  };
  const utils = render(<Cards {...props} />);
  return { ...utils, events, reportEnd, retry, types: () => events.map((e) => e.type) };
}

const many = (n: number): KitRecord[] =>
  Array.from({ length: n }, (_, i) => rec(`r${i}`, { title: `story ${i}`, summary: `sum ${i}` }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Cards states", () => {
  it("renders the loading skeleton (11.5)", () => {
    setup([], { state: "loading" });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
  });

  it("renders the error state with a working retry (11.5)", () => {
    const { retry } = setup([], { state: "error" });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("renders the empty message for no records (13.8)", () => {
    setup([]);
    expect(screen.getByText(en["kit.empty.cards"])).toBeTruthy();
  });

  it("renders the end message in the ended state (11.5)", () => {
    setup(many(2), { state: "ended", endMessage: "You're up to date." });
    expect(screen.getByText("You're up to date.")).toBeTruthy();
    expect(screen.queryByText("story 0")).toBeNull();
  });

  it("renders cards with title and other fields in the ready state (13.1)", () => {
    setup([rec("a", { title: "Hello", summary: "World", source: "hn" })]);
    expect(screen.getByRole("heading", { name: "Hello" })).toBeTruthy();
    expect(screen.getByText("World")).toBeTruthy();
    expect(screen.getByText("hn")).toBeTruthy();
  });
});

describe("Cards limit and fields", () => {
  it("shows at most 7 cards by default (13.1)", () => {
    setup(many(10));
    expect(screen.getAllByRole("heading")).toHaveLength(7);
  });

  it("honours the limit prop (13.1)", () => {
    setup(many(10), { block: block({ limit: 3 }) });
    expect(screen.getAllByRole("heading")).toHaveLength(3);
  });

  it("takes the title from the first fields entry (13.2)", () => {
    setup([rec("a", { title: "T", name: "N" })], { block: block({ fields: ["name"] }) });
    expect(screen.getByRole("heading", { name: "N" })).toBeTruthy();
  });
});

describe("Cards links", () => {
  it("links an https url with target and rel (13.3)", () => {
    setup([rec("a", { title: "Hello", url: "https://example.com/x" })]);
    const link = screen.getByRole("link", { name: "Hello" });
    expect(link.getAttribute("href")).toBe("https://example.com/x");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("shows a javascript: url as plain text, not a link (13.4)", () => {
    setup([rec("a", { title: "Bad", url: "javascript:alert(1)" })]);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("heading", { name: "Bad" })).toBeTruthy();
  });
});

describe("Cards mark as read", () => {
  it("has no mark control unless markAsRead is true (13.5)", () => {
    setup(many(2));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("reports allRead and emits taskFinished once every card is read (13.5, 13.6)", () => {
    const { reportEnd, types } = setup(many(2), { block: block({ markAsRead: true }) });
    const buttons = screen.getAllByRole("button", { name: "Mark as read" });
    fireEvent.click(buttons[0]!);
    expect(reportEnd).not.toHaveBeenCalled();
    expect(types()).toEqual(["taskStarted", "step"]);
    fireEvent.click(screen.getAllByRole("button", { name: "Mark as read" })[0]!);
    expect(reportEnd).toHaveBeenCalledTimes(1);
    expect(reportEnd).toHaveBeenCalledWith("allRead");
    expect(types()).toEqual(["taskStarted", "step", "step", "taskFinished"]);
    expect(screen.getAllByRole("button", { name: "Read" })).toHaveLength(2);
  });
});

describe("Cards find", () => {
  it("shows no find field at the limit, and one past it (13.7)", () => {
    setup(many(7));
    expect(screen.queryByRole("textbox")).toBeNull();
    cleanup();
    setup(many(8));
    expect(screen.getByRole("textbox")).toBeTruthy();
  });

  it("searches the whole collection, not only the shown cards (13.7)", () => {
    vi.useFakeTimers();
    const { types } = setup(many(12));
    expect(screen.queryByText("story 11")).toBeNull();
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "story 11" } });
    expect(screen.getByText("story 11")).toBeTruthy();
    expect(screen.queryByText("story 0")).toBeNull();
    act(() => void vi.advanceTimersByTime(1000));
    expect(types().filter((x) => x === "search")).toHaveLength(1);
  });

  it("says nothing matches when the filter removes every card (13.7)", () => {
    setup(many(10));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "zzz" } });
    expect(screen.getByText(en["kit.empty.generic"])).toBeTruthy();
  });
});

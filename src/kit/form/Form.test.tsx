// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Block } from "../../core/genome";
import { createRandom } from "../../core/time/random";
import { fixedClock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { KitEvent, KitPieceProps, PieceState, WriteRequest } from "../types";
import { Form } from "./Form";

const t = createTranslator(en);
const NOW = new Date(Date.UTC(2025, 0, 10, 12));

const FREE_TEXT = { name: "entry", kind: "free-text", placeholder: "What did you spend?" };
const NUMBER = { name: "qty", kind: "number", placeholder: "How many?" };
const TEXT = { name: "note", kind: "text", placeholder: "A note" };

function block(fields: readonly unknown[], rest: Record<string, unknown> = {}): Block {
  return { id: "b1", type: "form", props: { fields }, writes: "items", ...rest } as unknown as Block;
}

function setup(opts: { block?: Block; state?: PieceState; endMessage?: string } = {}) {
  const events: KitEvent[] = [];
  const writes: WriteRequest[] = [];
  const emit = vi.fn((event: KitEvent) => void events.push(event));
  const write = vi.fn((req: WriteRequest) => {
    writes.push(req);
    return Promise.resolve({ ok: true as const });
  });
  const retry = vi.fn();
  const props: KitPieceProps = {
    block: opts.block ?? block([FREE_TEXT]),
    records: [],
    state: opts.state ?? "ready",
    ...(opts.endMessage === undefined ? {} : { endMessage: opts.endMessage }),
    clock: fixedClock(NOW),
    random: createRandom(7),
    t,
    emit,
    write,
    reportEnd: vi.fn(),
    retry,
  };
  const utils = render(<Form {...props} />);
  return { ...utils, events, writes, retry, types: () => events.map((e) => e.type) };
}

const type = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

const submit = async (): Promise<void> => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
  });
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Form states", () => {
  it("renders the loading skeleton (11.4)", () => {
    setup({ state: "loading" });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
  });

  it("renders the error state with a working retry (11.4)", () => {
    const { retry } = setup({ state: "error" });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("renders the empty message when there are no fields (18.1)", () => {
    setup({ block: block([]) });
    expect(screen.getByText(en["kit.empty.form"])).toBeTruthy();
  });

  it("renders the end message in the ended state (11.4)", () => {
    setup({ state: "ended", endMessage: "All done." });
    expect(screen.getByText("All done.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("renders one input per field with its placeholder and a submit button (18.1)", () => {
    setup({ block: block([TEXT, NUMBER]) });
    expect(screen.getByPlaceholderText("A note")).toBeTruthy();
    expect(screen.getByPlaceholderText("How many?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("draws the error state when the block has no writes (18.9)", () => {
    setup({ block: block([TEXT], { writes: undefined }) });
    expect(screen.getByText(en["kit.error.generic"])).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });
});

describe("Form submit", () => {
  it("builds the record from the seeded random and the fixed clock (18.2)", async () => {
    const { writes } = setup({ block: block([TEXT, NUMBER]) });
    type("A note", "hello");
    type("How many?", "3");
    await submit();

    const random = createRandom(7);
    const expectedId = `rec-${random.nextU32().toString(36)}${random.nextU32().toString(36)}`;
    expect(writes).toEqual([
      { op: "put", record: { id: expectedId, at: NOW.toISOString(), note: "hello", qty: 3 } },
    ]);
  });

  it('stores "Coffee 180" as label and amount for a free-text field (18.3)', async () => {
    const { writes } = setup();
    type("What did you spend?", "Coffee 180");
    await submit();
    expect(writes).toHaveLength(1);
    const first = writes[0];
    expect(first?.op).toBe("put");
    if (first?.op === "put") {
      expect(first.record["label"]).toBe("Coffee");
      expect(first.record["amount"]).toBe(180);
    }
  });

  it("shows the message for an invalid number and writes nothing (18.4)", async () => {
    const { writes } = setup({ block: block([NUMBER]) });
    type("How many?", "lots");
    await submit();
    expect(writes).toEqual([]);
    expect(screen.getByRole("alert").textContent).toBe(en["form.number-invalid"]);
  });

  it("writes nothing for an all-empty submit (18.5)", async () => {
    const { writes } = setup({ block: block([TEXT, NUMBER]) });
    await submit();
    expect(writes).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Form success and Undo", () => {
  it("finishes the task, clears fields, confirms, and Undo removes and emits undo (18.6, 18.7, 18.8)", async () => {
    const { writes, types } = setup({ block: block([TEXT]) });
    type("A note", "hello");
    await submit();

    expect(types()).toContain("taskFinished");
    expect((screen.getByLabelText("A note") as HTMLInputElement).value).toBe("");
    expect(screen.getByText(en["form.saved"])).toBeTruthy();

    const put = writes[0];
    expect(put?.op).toBe("put");
    const id = put?.op === "put" ? put.record.id : "";

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    });
    expect(writes[1]).toEqual({ op: "remove", id });
    expect(types()).toContain("undo");
    expect(screen.queryByText(en["form.saved"])).toBeNull();
  });

  it("hides the confirmation after 10 seconds (18.7)", async () => {
    vi.useFakeTimers();
    setup({ block: block([TEXT]) });
    type("A note", "hello");
    await submit();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeNull();
    act(() => void vi.advanceTimersByTime(9_999));
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });
});

describe("Form events", () => {
  it("emits taskStarted on the first keystroke and one step per Keystroke_Burst (10.5, 11.4)", () => {
    vi.useFakeTimers();
    const { types } = setup({ block: block([TEXT]) });
    type("A note", "h");
    type("A note", "he");
    type("A note", "hel");
    expect(types()).toEqual(["taskStarted"]);
    act(() => void vi.advanceTimersByTime(1000));
    expect(types()).toEqual(["taskStarted", "step"]);

    type("A note", "hell");
    act(() => void vi.advanceTimersByTime(1000));
    expect(types()).toEqual(["taskStarted", "step", "step"]);
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Block } from "../../core/genome";
import { createRandom } from "../../core/time/random";
import { fixedClock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { KitPieceProps, KitRecord, PieceState } from "../types";
import { Text } from "./Text";

const t = createTranslator(en);

function block(props: Record<string, unknown> = {}, reads: string | undefined = "spending"): Block {
  return { id: "b1", type: "text", props, ...(reads === undefined ? {} : { reads }) } as unknown as Block;
}

// Now = Wednesday 2026-01-14 12:00 local; dates carry no "Z" because periods are local.
const clock = fixedClock(new Date(2026, 0, 14, 12, 0, 0));

const spending: KitRecord[] = [
  { id: "a", amount: 10, at: "2026-01-14T09:00:00" }, // today
  { id: "b", amount: 20, at: "2026-01-12T08:00:00" }, // this week
  { id: "c", amount: 30, at: "2026-01-05T08:00:00" }, // previous week
];

function setup(
  b: Block,
  opts: { records?: readonly KitRecord[]; state?: PieceState; endMessage?: string } = {},
) {
  const retry = vi.fn();
  const props: KitPieceProps = {
    block: b,
    records: opts.records ?? spending,
    state: opts.state ?? "ready",
    ...(opts.endMessage === undefined ? {} : { endMessage: opts.endMessage }),
    clock,
    random: createRandom(1),
    t,
    emit: vi.fn(),
    write: vi.fn(() => Promise.resolve({ ok: true as const })),
    reportEnd: vi.fn(),
    retry,
  };
  return { ...render(<Text {...props} />), retry };
}

afterEach(cleanup);

describe("Text states", () => {
  it("renders the loading skeleton (11.2)", () => {
    setup(block({ template: "x" }), { state: "loading" });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
  });

  it("renders the error state with a working retry (11.2)", () => {
    const { retry } = setup(block({ template: "x" }), { state: "error" });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("renders the empty message when the template is missing or blank (19.1)", () => {
    setup(block({}));
    expect(screen.getByText(en["kit.empty.text"])).toBeTruthy();
    cleanup();
    setup(block({ template: "   " }));
    expect(screen.getByText(en["kit.empty.text"])).toBeTruthy();
  });

  it("renders the end message in the ended state (11.2)", () => {
    setup(block({ template: "Total {{count spending}}" }), { state: "ended", endMessage: "You're up to date." });
    expect(screen.getByText("You're up to date.")).toBeTruthy();
    expect(screen.queryByText("Total 3")).toBeNull();
  });

  it("renders the template in the ready state (11.2)", () => {
    setup(block({ template: "Hello" }));
    expect(screen.getByText("Hello")).toBeTruthy();
  });
});

describe("Text template", () => {
  it("shows the week total from Spending-like records with a fixed Clock (19.1)", () => {
    setup(block({ template: "This week: {{sum spending.amount week}}" }));
    expect(screen.getByText("This week: 30")).toBeTruthy();
  });

  it("shows an em dash for a foreign collection (19.6)", () => {
    setup(block({ template: "Total: {{sum other.amount}}" }));
    expect(screen.getByText("Total: \u2014")).toBeTruthy();
  });

  it("shows a template holding markup as text (10.10, 19.7)", () => {
    const markup = '<img src=x onerror="alert(1)"><b>bold</b>';
    const { container } = setup(block({ template: markup }));
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(screen.getByText(markup)).toBeTruthy();
  });
});

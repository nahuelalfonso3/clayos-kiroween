// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppGenome, Block } from "../../core/genome/schema";
import type { CollectionSchema } from "../../core/store";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { CrossControl, type CrossControlProps } from "./CrossControl";

// Example tests for the Cross_Control (clayos-extras Requirements 4.1 to 4.4, 4.6).
const t = createTranslator(en);
const NOW = new Date("2026-11-30T09:00:00Z");

const block = (id: string, type: Block["type"], extra: Record<string, unknown> = {}): Block =>
  ({ id, type, props: {}, ...extra }) as Block;
const genome = (species: string, blocks: Block[]): AppGenome => ({
  format: 1,
  id: `${species}-v1`,
  species,
  gen: 1,
  parents: [],
  born: "2026-01-01T00:00:00.000Z",
  request: `Request ${species}`,
  purpose: `Purpose ${species}`,
  environments: ["any"],
  blocks,
  locked: [],
  hypothesis: null,
});
const schemas: CollectionSchema[] = [
  { name: "expenses", fields: ["amount", "at"], systemSource: false },
  { name: "news", fields: ["title", "url"], systemSource: true },
  { name: "sets", fields: ["name"], systemSource: false },
];
const spending = genome("spending", [
  block("log", "form", { writes: "expenses" }),
  block("total", "text", { reads: "expenses" }),
  block("list", "list", { reads: "expenses" }),
]);
const devNews = genome("dev-news", [block("cards", "cards", { reads: "news" }), block("note", "text", { reads: "news" })]);
const workout = genome("workout", [block("timer", "timer"), block("sets", "list", { reads: "sets" })]);
// Shares the block id "log" with Spending, so every cut repeats an id.
const clash = genome("clash", [block("log", "text")]);
const single = genome("solo", [block("log", "text")]);

const living = (...gs: AppGenome[]) =>
  gs.map((g) => ({ id: g.id, species: g.species, status: "alive" as const, genome: g }));

function setup(over: Partial<CrossControlProps> = {}) {
  const drawSeed = vi.fn(() => 7);
  const onBorn = vi.fn();
  const props: CrossControlProps = {
    t,
    current: living(spending)[0] as CrossControlProps["current"],
    population: living(spending, devNews, workout),
    schemas,
    drawSeed,
    now: () => NOW,
    onBorn,
    ...over,
  };
  render(<CrossControl {...props} />);
  return { drawSeed, onBorn };
}
const open = () => fireEvent.click(screen.getByRole("button", { name: t("lab.cross.open") }));
const proposalText = () => screen.getByTestId("cross-proposal").textContent;

afterEach(cleanup);

describe("CrossControl", () => {
  it("is hidden when no other living species exists", () => {
    setup({ population: [...living(spending), { ...living(devNews)[0]!, status: "fossil" as const }] });
    expect(screen.queryByTestId("cross-open")).toBeNull();
    expect(screen.queryByRole("button", { name: t("lab.cross.open") })).toBeNull();
  });

  it("lists the other living species by title", () => {
    setup();
    open();
    expect(screen.getByRole("button", { name: "Dev News" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Workout" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Spending" })).toBeNull();
  });

  it("shows each block's parent and the reason before any birth", () => {
    const { onBorn } = setup();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Dev News" }));
    const proposal = screen.getByTestId("cross-proposal");
    const rows = within(proposal).getAllByRole("listitem");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.textContent).toMatch(/From (Spending|Dev News)/);
    }
    expect(proposal.textContent).toMatch(/It took the .* from /);
    expect(screen.getByRole("button", { name: t("lab.cross.accept") })).toBeTruthy();
    expect(onBorn).not.toHaveBeenCalled();
  });

  it("calls onBorn with the proposal on 'Let it be born'", () => {
    const { onBorn } = setup();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Dev News" }));
    fireEvent.click(screen.getByRole("button", { name: t("lab.cross.accept") }));
    expect(onBorn).toHaveBeenCalledTimes(1);
    expect(onBorn.mock.calls[0]?.[0].hybrid.parents).toEqual(["spending-v1", "dev-news-v1"]);
    expect(screen.queryByTestId("cross-control")).toBeNull();
  });

  it("shows one sentence and no birth button for a No_Hybrid", () => {
    const { onBorn } = setup({ population: living(spending, clash) });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Clash" }));
    expect(screen.getByRole("status").textContent).toBe(t("lab.cross.none.no-valid-cut"));
    expect(screen.queryByRole("button", { name: t("lab.cross.accept") })).toBeNull();
    expect(screen.queryByTestId("cross-proposal")).toBeNull();
    expect(onBorn).not.toHaveBeenCalled();
  });

  it("shows the same proposal when the same partner is picked twice", () => {
    const { drawSeed } = setup();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Dev News" }));
    const first = proposalText();
    fireEvent.click(screen.getByRole("button", { name: "Workout" }));
    fireEvent.click(screen.getByRole("button", { name: "Dev News" }));
    expect(proposalText()).toBe(first);
    expect(drawSeed).toHaveBeenCalledTimes(1);
  });

  it("puts every control in the keyboard order as a focusable button", () => {
    setup({ population: living(spending, devNews, single) });
    const opener = screen.getByRole("button", { name: t("lab.cross.open") });
    opener.focus();
    expect(document.activeElement).toBe(opener);
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole("button", { name: "Dev News" }));
    const controls = within(screen.getByTestId("cross-control")).getAllByRole("button");
    // Two partners, the accept button and the dismiss button.
    expect(controls.length).toBe(4);
    for (const control of controls) {
      expect(control.tagName).toBe("BUTTON");
      expect(control.getAttribute("tabindex")).not.toBe("-1");
      control.focus();
      expect(document.activeElement).toBe(control);
    }
  });
});

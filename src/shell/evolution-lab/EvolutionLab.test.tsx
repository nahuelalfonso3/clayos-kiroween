// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EvolutionState, Specimen } from "../../core/evolution/types";
import type { AppGenome } from "../../core/genome/schema";
import { createInMemoryStore } from "../../core/store";
import enCatalog from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { buildFixtureWeek } from "../../core/simulation/testing/fixture-week";
import { DemoWeekContext, NO_DEMO_WEEK, type DemoWeekValue } from "../week/demo-week-context";
import { EvolutionLab, type EvolutionLabProps } from "./EvolutionLab";

const t = createTranslator(enCatalog as Record<string, string>);
const PROFILE = "p1";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function genome(species: string, version: number, gen: number, parents: string[]): AppGenome {
  return {
    format: 1,
    id: `${species}-v${version}`,
    species,
    gen,
    parents,
    born: "2026-11-24T09:12:00.000Z",
    request: "Track what I spend",
    purpose: "Log",
    environments: ["any"],
    blocks: [{ id: "log", type: "text", props: { template: "hello" } }],
    locked: [],
    hypothesis: null,
  } as AppGenome;
}

function specimen(
  species: string,
  version: number,
  gen: number,
  parents: string[],
  status: Specimen["status"],
  extra: Partial<Specimen> = {},
): Specimen {
  return {
    id: `${species}-v${version}`,
    species,
    genome: genome(species, version, gen, parents),
    status,
    number: version,
    version,
    nickname: `Nick${version}`,
    enteredAt: "2026-11-24T09:12:00.000Z",
    incumbentSince: null,
    askFrom: null,
    askAfter: 0,
    ...(status === "fossil" ? { diedAt: "2026-11-25T10:00:00.000Z" } : {}),
    ...extra,
  };
}

function stateOf(specimens: Specimen[]): EvolutionState {
  return {
    specimens,
    tasks: [],
    openTasks: {},
    selections: [],
    pilotMode: false,
    nextSpecimenNumber: 10,
    lastClosed: {},
    pendingAsk: {},
  };
}

const settled = stateOf([
  specimen("spending", 1, 1, [], "fossil"),
  specimen("spending", 2, 2, ["spending-v1"], "alive"),
  specimen("workout", 1, 1, [], "alive"),
]);

const dividingState = stateOf([
  specimen("spending", 1, 1, [], "alive"),
  specimen("spending", 2, 2, ["spending-v1"], "on trial", {
    trial: {
      id: "trial-1",
      mode: "live",
      incumbentId: "spending-v1",
      candidateId: "spending-v2",
      startedAt: "2026-11-26T10:00:00.000Z",
      hypothesis: "Show the total first.",
    },
  }),
]);

function setup(overrides: Partial<EvolutionLabProps> = {}) {
  const { store } = createInMemoryStore();
  const handlers = {
    onRevive: vi.fn(),
    onRevert: vi.fn(),
    onLock: vi.fn(),
    onStop: vi.fn(),
    onRequest: vi.fn(),
  };
  const props: EvolutionLabProps = {
    t,
    state: settled,
    species: "spending",
    installedOrder: ["workout", "spending"],
    now: () => new Date("2026-11-27T00:00:00Z"),
    store,
    profileId: PROFILE,
    ...handlers,
    ...overrides,
  };
  const view = render(<EvolutionLab {...props} />);
  return { store, ...handlers, ...view };
}

describe("EvolutionLab Visual DNA control (clayos-visual-dna 1.3)", () => {
  it("calls onOpenVisualDna from the 'Visual DNA' button", () => {
    const onOpenVisualDna = vi.fn();
    setup({ onOpenVisualDna });
    fireEvent.click(screen.getByRole("button", { name: "Visual DNA" }));
    expect(onOpenVisualDna).toHaveBeenCalledTimes(1);
  });

  it("shows no 'Visual DNA' button without the callback", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Visual DNA" })).toBeNull();
  });
});

describe("EvolutionLab Time_Slider (clayos-judges 13.1, 14.1)", () => {
  const active: DemoWeekValue = { active: true, seed: null, records: [] };

  function withWeek(value: DemoWeekValue, props: Partial<EvolutionLabProps> = {}) {
    const { store } = createInMemoryStore();
    return render(
      <DemoWeekContext.Provider value={value}>
        <EvolutionLab
          t={t}
          state={settled}
          species="spending"
          installedOrder={["workout", "spending"]}
          now={() => new Date("2026-11-27T00:00:00Z")}
          store={store}
          profileId={PROFILE}
          onRevive={vi.fn()}
          onRevert={vi.fn()}
          onLock={vi.fn()}
          onStop={vi.fn()}
          onRequest={vi.fn()}
          {...props}
        />
      </DemoWeekContext.Provider>,
    );
  }

  it("shows the label once and the slider while the demo week is active", async () => {
    const week = await buildFixtureWeek();
    withWeek(active, { week: week as unknown as EvolutionLabProps["week"] });
    expect(screen.getByTestId("time-slider")).toBeTruthy();
    expect(screen.getAllByTestId("simulated-label")).toHaveLength(1);
    expect(screen.getByText("Simulated week: the real engine, run on simulated use.")).toBeTruthy();
  });

  it("Play selects the Family that goes extinct in the week (clayos-os-layer 23.4)", async () => {
    const base = await buildFixtureWeek();
    const week = {
      ...base,
      events: [
        { at: base.start, kind: "extinction", ids: ["spending"], key: "evolution.extinct.title", values: {} },
      ],
    };
    withWeek(active, { week: week as unknown as EvolutionLabProps["week"], species: "workout" });
    const picker = screen.getByLabelText(t("lab.family-picker")) as HTMLSelectElement;
    expect(picker.value).toBe("workout");
    fireEvent.click(within(screen.getByTestId("time-slider")).getByRole("button", { name: t("slider.play") }));
    expect(picker.value).toBe("spending");
  });

  it("labels the Specimen_Card only for a Simulated_Specimen (14.2)", () => {
    const seed = (genomeIds: string[]) => ({
      id: "week-seed" as const,
      kind: "seed" as const,
      weekId: "w",
      loadedAt: "2026-11-24T00:00:00.000Z",
      shiftDays: 0,
      genomeIds,
    });
    const a = withWeek({ active: true, seed: seed(["spending-v1", "spending-v2"]), records: [] });
    // One label beside the lab title, plus the card's labels beside Born and "Why it survived".
    const withCard = a.getAllByTestId("simulated-label").length;
    expect(withCard).toBeGreaterThan(1);
    a.unmount();
    const b = withWeek({ active: true, seed: seed(["other-v1"]), records: [] });
    expect(b.getAllByTestId("simulated-label")).toHaveLength(1);
  });

  it("shows neither the label nor the slider otherwise", () => {
    withWeek(NO_DEMO_WEEK);
    expect(screen.queryByTestId("time-slider")).toBeNull();
    expect(screen.queryByTestId("simulated-label")).toBeNull();
    expect(screen.queryByText("Simulated week")).toBeNull();
  });
});

describe("EvolutionLab", () => {
  it("shows the plate and counts, and the genome JSON as plain text (16.4, 19.2)", () => {
    setup();
    expect(screen.getByText("PLATE II · THE SPENDING FAMILY")).toBeTruthy();
    expect(screen.getByText("1 alive · 1 fossil · 0 unborn")).toBeTruthy();
    const json = screen.getByTestId("genome-json");
    expect(json.tagName).toBe("PRE");
    expect(JSON.parse(json.textContent ?? "")).toMatchObject({ id: "spending-v2", species: "spending" });
  });

  it("selects a node from the tree and shows its card", () => {
    setup();
    fireEvent.click(screen.getByTestId("tree-node-spending-v1"));
    const card = screen.getByTestId("specimen-card");
    expect(within(card).getByText("Spending v1")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Revive" })).toBeTruthy();
  });

  it("Lock a gene lists the lockable paths and sends the chosen one (17.8, 17.9)", () => {
    const { onLock } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Lock a gene" }));
    const list = screen.getByRole("list", { name: "Genes you can lock" });
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "blocks.log",
      "blocks.log.props.template",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Lock blocks.log.props.template" }));
    expect(onLock).toHaveBeenCalledWith("spending-v2", "blocks.log.props.template");
  });

  it("Revert dispatches for the Incumbent whose parent is a Fossil, and Revive for a Fossil (17.10, 17.11)", () => {
    const { onRevert, onRevive } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Revert to v1" }));
    expect(onRevert).toHaveBeenCalledWith("spending");
    fireEvent.click(screen.getByRole("button", { name: "Revive Spending v1 · Nick1" }));
    expect(onRevive).toHaveBeenCalledWith("spending-v1");
  });

  it("the Dividing_Panel shows progress, folds on Let it compete and stops (17.12 to 17.14)", () => {
    const { onStop } = setup({ state: dividingState });
    const panel = screen.getByTestId("dividing-panel");
    expect(within(panel).getByText(/NOW DIVIDING · 0 of 3 tasks/)).toBeTruthy();
    expect(within(panel).getByText("v1 is dividing into v2")).toBeTruthy();
    expect(within(panel).getByText("Show the total first.")).toBeTruthy();

    fireEvent.click(within(panel).getByRole("button", { name: "Let it compete" }));
    expect(within(panel).queryByText("Show the total first.")).toBeNull();
    expect(onStop).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "Let it compete" }));
    expect(within(panel).getByText("Show the total first.")).toBeTruthy();

    fireEvent.click(within(panel).getByRole("button", { name: "Stop the mutation" }));
    expect(onStop).toHaveBeenCalledWith("spending");
  });

  it("shows the Fossil_Record empty line when nothing died (18.1)", () => {
    setup({ state: stateOf([specimen("spending", 1, 1, [], "alive")]) });
    expect(screen.getByText("No fossils yet. Everything you grew is still alive.")).toBeTruthy();
  });

  it("the unborn button sends a suggestion Request_Event (18.3)", async () => {
    const { store, onRequest } = setup();
    store.defineCollection(PROFILE, { name: "unborn", fields: ["request", "closest", "needs"], systemSource: false });
    await act(async () => {
      await store.put(PROFILE, "unborn", {
        id: "u1",
        request: "A messaging app",
        closest: "A contact list",
        needs: "a messaging piece",
      });
    });
    const button = await screen.findByRole("button", { name: "Grow the closest one: A contact list" });
    fireEvent.click(button);
    expect(onRequest).toHaveBeenCalledTimes(1);
    expect(onRequest.mock.calls[0]?.[0]).toMatchObject({ text: "A contact list", source: "suggestion" });
    await waitFor(() => expect(screen.getByText("1 alive · 1 fossil · 1 unborn")).toBeTruthy());
  });

  it("shows 'Try growing it' on every Unborn_Species and a failure line on its card (11.1, 11.4)", async () => {
    const onGrow = vi.fn(async () => "piece.grow.failed.offline");
    const { store } = setup({ onGrow });
    store.defineCollection(PROFILE, { name: "unborn", fields: ["request", "closest", "needs"], systemSource: false });
    await act(async () => {
      await store.put(PROFILE, "unborn", { id: "u1", request: "A sketch pad", closest: "", needs: "a drawing piece" });
      await store.put(PROFILE, "unborn", { id: "u2", request: "A mood board", closest: "", needs: "an image piece" });
    });
    const buttons = await screen.findAllByRole("button", { name: t("piece.grow") });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]!);
    await screen.findByText(t("piece.grow.failed.offline"));
    expect(onGrow).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("button", { name: t("piece.grow") })).toHaveLength(2);
  });

  it("shows the piece-written line only on a card whose genome has a custom block (11.5)", () => {
    const withPiece = specimen("sketch", 1, 1, [], "alive");
    withPiece.genome = {
      ...withPiece.genome,
      blocks: [{ id: "piece", type: "custom", piece: "sketch-pad", props: {} }],
    } as unknown as AppGenome;
    setup({ state: stateOf([withPiece]), species: "sketch", installedOrder: ["sketch"] });
    expect(screen.getByTestId("piece-written").textContent).toBe(t("lab.card.piece-written"));
  });

  it("stacks the card under the tree below 1300px and uses two otherwise (16.7)", () => {
    const widths = { value: 500 };
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => widths.value);
    const first = setup();
    expect(screen.getByTestId("evolution-lab").getAttribute("data-layout")).toBe("one-column");
    first.unmount();
    widths.value = 1400;
    setup();
    expect(screen.getByTestId("evolution-lab").getAttribute("data-layout")).toBe("two-column");
  });

  it("the family picker switches the Family (16.5)", () => {
    setup();
    const picker = screen.getByRole("combobox", { name: "Choose a family" }) as HTMLSelectElement;
    expect(Array.from(picker.options).map((o) => o.value)).toEqual(["workout", "spending"]);
    fireEvent.change(picker, { target: { value: "workout" } });
    expect(screen.getByText("PLATE I · THE WORKOUT FAMILY")).toBeTruthy();
  });

  it("scrolls the Fossil_Record into view when opened with scrollTo fossils (16.3)", () => {
    const scroll = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { value: scroll, configurable: true });
    setup({ scrollTo: "fossils" });
    expect(scroll).toHaveBeenCalledTimes(1);
    expect((scroll.mock.instances[0] as HTMLElement).id).toBe("fossils");
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  });
});

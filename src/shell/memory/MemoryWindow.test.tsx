// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MEMORY_COLLECTIONS } from "../../core/memory";
import { buildProfile, OPTIONS } from "../../core/memory/testing/profile-fixture";
import { InMemoryStore } from "../../core/store/memory-store";
import type { VisualLineage } from "../../core/visual";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { DemoWeekContext, NO_DEMO_WEEK, type DemoWeekValue } from "../week/demo-week-context";
import { defineShellCollections } from "../profile/shell-collections";
import { MemoryWindow } from "./MemoryWindow";

const t = createTranslator(en);
const PROFILE = "p1";
const lineage = { generations: [], currentId: "", proposals: [] } as unknown as VisualLineage;
const lookHost = { getState: () => lineage, subscribe: () => () => {} };

async function makeStore(withFacts: boolean): Promise<InMemoryStore> {
  const store = new InMemoryStore({ systemSources: [] });
  defineShellCollections(store, PROFILE);
  if (withFacts) {
    const records = buildProfile();
    for (const collection of MEMORY_COLLECTIONS) {
      for (const record of records[collection]) await store.put(PROFILE, collection, record);
    }
  }
  return store;
}

async function renderWindow(opts: { withFacts?: boolean; appTitle?: (s: string) => string } = {}) {
  const store = await makeStore(opts.withFacts ?? true);
  const actions = {
    deleteFact: vi.fn(async () => ({ kind: "done" }) as const),
    editFact: vi.fn(async () => ({ kind: "done" }) as const),
  };
  const view = render(
    <MemoryWindow
      t={t}
      locale="en"
      store={store}
      profileId={PROFILE}
      actions={actions}
      options={() => OPTIONS}
      appTitle={opts.appTitle ?? ((s) => s)}
      lookHost={lookHost}
      timeZone="UTC"
    />,
  );
  await act(async () => {});
  return { ...view, actions };
}

const section = (kind: string) => screen.getByRole("region", { name: t(`memory.group.${kind}`) });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MemoryWindow", () => {
  it("shows the title and the intro (8.1, 8.2)", async () => {
    await renderWindow();
    expect(screen.getByRole("heading", { name: t("memory.title") })).toBeTruthy();
    expect(screen.getByText(t("memory.intro"))).toBeTruthy();
    expect(screen.queryByText(t("memory.empty"))).toBeNull();
  });

  it("shows the simulated-week line only while the demo week is active (14.5)", async () => {
    const store = await makeStore(true);
    const mount = (value: DemoWeekValue) =>
      render(
        <DemoWeekContext.Provider value={value}>
          <MemoryWindow
            t={t}
            locale="en"
            store={store}
            profileId={PROFILE}
            actions={{ deleteFact: vi.fn(), editFact: vi.fn() } as never}
            options={() => OPTIONS}
            appTitle={(s) => s}
            lookHost={lookHost}
            timeZone="UTC"
          />
        </DemoWeekContext.Provider>,
      );
    const a = mount({ active: true, seed: null, records: [] });
    await act(async () => {});
    expect(screen.getByText(en["simulated.memory"])).toBeTruthy();
    a.unmount();
    mount(NO_DEMO_WEEK);
    await act(async () => {});
    expect(screen.queryByText(en["simulated.memory"])).toBeNull();
  });

  it("shows the empty state with no facts (8.7)", async () => {
    await renderWindow({ withFacts: false });
    expect(screen.getByText(t("memory.empty"))).toBeTruthy();
  });

  it("offers Edit on app-habit facts and never on signals, proposals or fitness patterns (9.1)", async () => {
    await renderWindow();
    expect(within(section("app-habit")).getAllByRole("button", { name: t("memory.edit") }).length).toBeGreaterThan(0);
    for (const kind of ["look-signal", "look-proposal", "fitness-pattern"]) {
      const s = section(kind);
      expect(within(s).queryByRole("button", { name: t("memory.edit") })).toBeNull();
      expect(within(s).getAllByRole("button", { name: t("memory.delete") }).length).toBeGreaterThan(0);
    }
  });

  it("'Keep it' changes nothing (10.2)", async () => {
    const { actions } = await renderWindow();
    const row = section("fitness-pattern");
    fireEvent.click(within(row).getByRole("button", { name: t("memory.delete") }));
    fireEvent.click(within(row).getByRole("button", { name: t("memory.confirm.no") }));
    expect(actions.deleteFact).not.toHaveBeenCalled();
    expect(within(row).getByRole("button", { name: t("memory.delete") })).toBeTruthy();
    expect(screen.queryByText(t("memory.gone"))).toBeNull();
  });

  it("'Forget it' deletes and shows 'Forgotten for good.' (10.1)", async () => {
    const { actions } = await renderWindow();
    const row = section("fitness-pattern");
    fireEvent.click(within(row).getByRole("button", { name: t("memory.delete") }));
    await act(async () => {
      fireEvent.click(within(row).getByRole("button", { name: t("memory.confirm.yes") }));
    });
    expect(actions.deleteFact).toHaveBeenCalledWith("fitness-pattern:spending");
    expect(screen.getByText("Forgotten for good.")).toBeTruthy();
  });

  it("renders a species named <img src=x> as text (8.4)", async () => {
    const { container } = await renderWindow({ appTitle: () => "<img src=x>" });
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img src=x>");
  });

  it("is one column below 640 px and a row above (20.5)", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get");
    width.mockReturnValue(500);
    const narrow = await renderWindow();
    const rowOf = (el: HTMLElement) => el.closest("li")!.firstElementChild as HTMLElement;
    const sentence = within(narrow.container).getAllByRole("button", { name: t("memory.delete") })[0]!;
    expect(rowOf(sentence).className).toContain("flex-col");
    expect(rowOf(sentence).className).not.toContain("flex-row");
    cleanup();
    width.mockReturnValue(900);
    const wide = await renderWindow();
    const button = within(wide.container).getAllByRole("button", { name: t("memory.delete") })[0]!;
    expect(rowOf(button).className).toContain("flex-row");
  });
});

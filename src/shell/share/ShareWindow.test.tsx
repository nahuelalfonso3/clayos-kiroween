// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EvolutionState } from "../../core/evolution/types";
import { InMemoryStore } from "../../core/store/memory-store";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { ShareJsonSchema } from "../../core/evolution/week-summary";
import { DemoWeekContext } from "../week/demo-week-context";
import { ShareWindow } from "./ShareWindow";

const t = createTranslator(en);
const state: EvolutionState = {
  specimens: [],
  tasks: [],
  openTasks: {},
  selections: [],
  pilotMode: false,
  nextSpecimenNumber: 1,
  lastClosed: {},
  pendingAsk: {},
};

function renderWindow() {
  return render(
    <ShareWindow
      t={t}
      locale="en"
      state={state}
      store={new InMemoryStore({ systemSources: [] })}
      profileId="p1"
      now={() => new Date("2025-11-26T10:00:00Z")}
      timeZone="UTC"
    />,
  );
}

const press = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
});

describe("ShareWindow", () => {
  it("shows the text, the JSON block and the never-sent line (17.1, 17.6)", async () => {
    const { container } = renderWindow();
    await act(async () => {});
    expect(container.textContent).toContain("Week of Nov 24 to Nov 30");
    expect(container.textContent).toContain("(estimate)");
    const json = JSON.parse(container.querySelector("pre")?.textContent ?? "");
    expect(json).toMatchObject({ format: 1, weekStart: "2025-11-24", weekEnd: "2025-11-30", timeRecoveredIsEstimate: true });
    expect(screen.getByText(en["share.never-sent"])).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy text" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy JSON" })).toBeTruthy();
  });

  it("labels the simulated week: line, Share_Text prefix, unchanged Share_JSON (14.6)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { container } = render(
      <DemoWeekContext.Provider value={{ active: true, seed: null, records: [] }}>
        <ShareWindow
          t={t}
          locale="en"
          state={state}
          store={new InMemoryStore({ systemSources: [] })}
          profileId="p1"
          now={() => new Date("2025-11-26T10:00:00Z")}
          timeZone="UTC"
        />
      </DemoWeekContext.Provider>,
    );
    await act(async () => {});
    expect(screen.getByText(en["simulated.share"])).toBeTruthy();
    await press("Copy text");
    expect((writeText.mock.calls[0]?.[0] as string).startsWith("Simulated week")).toBe(true);
    const json = JSON.parse(container.querySelector("pre")?.textContent ?? "");
    expect(ShareJsonSchema.safeParse(json).success).toBe(true);
    expect(JSON.stringify(json)).not.toContain("Simulated");
  });

  it("shows no simulated line or prefix in an Own_Profile (14.6)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWindow();
    await act(async () => {});
    expect(screen.queryByText(en["simulated.share"])).toBeNull();
    await press("Copy text");
    expect((writeText.mock.calls[0]?.[0] as string).startsWith("Simulated week")).toBe(false);
  });

  it("writes the Share_JSON to the clipboard and shows Copied. (17.4)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { container } = renderWindow();
    await act(async () => {});
    const json = container.querySelector("pre")?.textContent;
    await press("Copy JSON");
    expect(writeText).toHaveBeenCalledWith(json);
    expect(screen.getByText("Copied.")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows a selected read-only field when the write rejects (17.5)", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { container } = renderWindow();
    await act(async () => {});
    await press("Copy JSON");
    const field = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(field.readOnly).toBe(true);
    expect(field.value).toBe(container.querySelector("pre")?.textContent);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(field.value.length);
    expect(screen.getByText(en["share.copy-manual"])).toBeTruthy();
    expect(screen.queryByText("Copied.")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows the same fallback when the Clipboard API is missing (17.5, 17.7)", async () => {
    const { container } = renderWindow();
    await act(async () => {});
    await press("Copy text");
    const field = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(field.readOnly).toBe(true);
    expect(field.value).toContain("Week of Nov 24 to Nov 30");
    expect(screen.getByText(en["share.copy-manual"])).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

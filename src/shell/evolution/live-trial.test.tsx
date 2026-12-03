// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FitnessSummary, Selection } from "../../core/evolution/types";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { EarlyResultCard } from "./EarlyResultCard";
import { LiveTrialBanner } from "./LiveTrialBanner";
import { MutateNowButton } from "./MutateNowButton";
import { TrialMeter, regretCount } from "./TrialMeter";
import type { EvolutionState, Trial } from "../../core/evolution/types";
import es from "../../i18n/es.json";

const t = createTranslator(en);
afterEach(cleanup);

const summary = (over: Partial<FitnessSummary>): FitnessSummary => ({
  taskCount: 3,
  medianSeconds: 6,
  medianSteps: 2,
  abandonRate: 0,
  undoRate: 0,
  reopenRate: 0,
  searchRate: 0,
  ...over,
});

describe("MutateNowButton", () => {
  it("presses when ready and is a 44px control", () => {
    const onPress = vi.fn();
    render(<MutateNowButton t={t} availability="ready" onPress={onPress} />);
    const button = screen.getByRole("button", { name: "Mutate now" });
    expect(button.className).toContain("h-11");
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it("is unavailable with its reason during a Trial and shows the waiting line when pending", () => {
    const onPress = vi.fn();
    const { rerender } = render(<MutateNowButton t={t} availability="trial" onPress={onPress} />);
    const button = screen.getByTestId("mutate-now");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("title")).toBe("Already dividing.");
    fireEvent.click(button);
    expect(onPress).not.toHaveBeenCalled();
    rerender(<MutateNowButton t={t} availability="pending" onPress={onPress} />);
    expect(screen.getAllByText("Looking for one small change…").length).toBeGreaterThan(0);
  });
});

describe("LiveTrialBanner", () => {
  it("shows the banner line and the Hypothesis as text", () => {
    render(<LiveTrialBanner t={t} hypothesis="Show the total first." />);
    expect(screen.getByText(en["evolution.live.banner"])).toBeTruthy();
    expect(screen.getByText("Show the total first.")).toBeTruthy();
  });
});

describe("EarlyResultCard", () => {
  const selection: Selection = {
    id: "s1",
    species: "spending",
    mode: "live",
    at: "2026-11-24T09:00:00.000Z",
    incumbentId: "spending-v1",
    candidateId: "spending-v2",
    survivorId: "spending-v2",
    fossilId: "spending-v1",
    incumbentSummary: summary({ medianSteps: 5 }),
    candidateSummary: summary({ medianSteps: 2, undoRate: 1 / 3 }),
    fitnessMode: "focused",
    reason: { metric: "steps", survivor: 2, other: 5 },
    sentence: "This version survived: 2 steps instead of 5.",
  };

  it("shows the label, both versions' numbers, the sentence and an Undo", () => {
    const onUndo = vi.fn();
    render(<EarlyResultCard t={t} selection={selection} versions={{ incumbent: 1, candidate: 2 }} onUndo={onUndo} />);
    expect(screen.getByText("Early result (3 tasks each)", { selector: "p" })).toBeTruthy();
    expect(screen.getByText("3 tasks · median 6 sec · 5 steps · 0 regrets")).toBeTruthy();
    expect(screen.getByText("3 tasks · median 6 sec · 2 steps · 1 regret")).toBeTruthy();
    expect(screen.getByText(selection.sentence)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledOnce();
  });
});

describe("regretCount", () => {
  it("counts each signal once per Task", () => {
    const base = { id: "a", genomeId: "g", species: "s", startedAt: "", durationMs: 0, steps: 0, outcome: "finished" as const, trialId: null };
    expect(
      regretCount([
        { ...base, undos: 2, reopened: true, searched: false },
        { ...base, undos: 0, reopened: false, searched: true },
      ]),
    ).toBe(3);
  });
});

describe("TrialMeter in es-419", () => {
  it("uses the Spanish catalog and Spanish number formats", () => {
    const state = { tasks: [] } as unknown as EvolutionState;
    const trial = { id: "t1" } as unknown as Trial;
    render(<TrialMeter t={createTranslator(es)} locale="es-419" state={state} trial={trial} genomeId="a" />);
    const text = screen.getByTestId("trial-meter").textContent ?? "";
    expect(text).toContain("Tarea 1 de 3");
    expect(text).toContain("arrepentimientos");
    expect(text).not.toContain("regrets");
  });
});

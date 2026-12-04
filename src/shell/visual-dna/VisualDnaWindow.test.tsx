// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_VISUAL_GENOME, loadLineage, type VisualLineage } from "../../core/visual";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { LookHost } from "./look-host";
import { VisualDnaWindow } from "./VisualDnaWindow";

// Requirements 1.4 to 1.6, 15.1.

const t = createTranslator(en as Record<string, string>);

function fakeHost(lineage: VisualLineage): LookHost {
  return {
    getState: () => lineage,
    subscribe: () => () => {},
    restore: vi.fn(),
    ask: vi.fn(),
  } as unknown as LookHost;
}

function lineageWithReason(reason: string): VisualLineage {
  const base = { ...structuredClone(DEFAULT_VISUAL_GENOME), reason };
  return loadLineage([base], []);
}

afterEach(cleanup);

describe("VisualDnaWindow", () => {
  it("shows the header strings", () => {
    render(<VisualDnaWindow host={fakeHost(lineageWithReason("Plain."))} t={t} locale="en" narrow={false} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Visual DNA");
    expect(screen.getByText(en["visual.eyebrow" as keyof typeof en] as string)).toBeTruthy();
    expect(screen.getByText(en["visual.intro" as keyof typeof en] as string)).toBeTruthy();
  });

  it("uses two columns when wide and one column in the specified order when narrow", () => {
    const host = fakeHost(lineageWithReason("Plain."));
    const wide = render(<VisualDnaWindow host={host} t={t} locale="en" narrow={false} />);
    expect(screen.getByTestId("visual-dna-window").getAttribute("data-layout")).toBe("two-column");
    expect(
      wide.container.querySelector(".grid-cols-\\[minmax\\(0\\,5fr\\)_minmax\\(0\\,6fr\\)\\]"),
    ).not.toBeNull();
    cleanup();

    render(<VisualDnaWindow host={host} t={t} locale="en" narrow />);
    const root = screen.getByTestId("visual-dna-window");
    expect(root.getAttribute("data-layout")).toBe("one-column");
    expect(root.querySelector(".grid-cols-\\[minmax\\(0\\,5fr\\)_minmax\\(0\\,6fr\\)\\]")).toBeNull();
    const parts = [
      screen.getByTestId("live-preview"),
      screen.getByTestId("visual-why"),
      screen.getByLabelText(t("visual.ask.field")),
      screen.getByTestId(`generation-${DEFAULT_VISUAL_GENOME.id}`),
      screen.getByTestId("gene-tile-ground"),
    ];
    for (let i = 0; i < parts.length - 1; i++) {
      const follows = parts[i]!.compareDocumentPosition(parts[i + 1]!) & Node.DOCUMENT_POSITION_FOLLOWING;
      expect(follows, `part ${i} precedes part ${i + 1}`).toBeTruthy();
    }
  });

  it("renders a reason containing <b> as text", () => {
    const reason = "Warmer <b>clay</b> tones.";
    render(<VisualDnaWindow host={fakeHost(lineageWithReason(reason))} t={t} locale="en" narrow={false} />);
    expect(screen.getByTestId("visual-why").textContent).toContain(reason);
    expect(screen.getByTestId("visual-why").querySelector("b")).toBeNull();
    expect(screen.getByTestId(`generation-${DEFAULT_VISUAL_GENOME.id}`).querySelector("b")).toBeNull();
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JudgeTourCard } from "./JudgeTourCard";

afterEach(cleanup);

function setup(needsApp = false) {
  const h = { onAsk: vi.fn(), onMutate: vi.fn(), onVisual: vi.fn(), onDismiss: vi.fn() };
  render(<JudgeTourCard {...h} needsApp={needsApp} />);
  return h;
}

describe("JudgeTourCard", () => {
  it("is a named non-modal region with the title and three steps (6.2)", () => {
    setup();
    const region = screen.getByRole("region", { name: "Try these 3 things" });
    expect(region.getAttribute("aria-modal")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(4);
  });

  it("names the three steps and the dismiss control (6.2)", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Try these 3 things" })).toBeTruthy();
    for (const name of ["Ask for an app", "Press Mutate now", "Change the Visual DNA", "Dismiss the tour"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
  });

  it("uses 16px insets on the narrow layout and a 340px card from 640px (6.9)", () => {
    setup();
    const cls = screen.getByRole("region").className;
    expect(cls).toContain("right-4");
    expect(cls).toContain("left-4");
    expect(cls).toContain("min-[640px]:w-[340px]");
  });

  it("makes nothing outside the card inert or aria-hidden (6.7)", () => {
    const outside = document.createElement("div");
    document.body.appendChild(outside);
    setup();
    const card = screen.getByRole("region");
    for (const el of Array.from(document.body.querySelectorAll("*"))) {
      if (card.contains(el) || el.closest("svg")) continue;
      expect(el.hasAttribute("inert")).toBe(false);
      expect(el.getAttribute("aria-hidden")).not.toBe("true");
    }
    outside.remove();
  });

  it("calls each handler and stays rendered after a step (6.8)", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ask for an app" }));
    fireEvent.click(screen.getByRole("button", { name: "Press Mutate now" }));
    fireEvent.click(screen.getByRole("button", { name: "Change the Visual DNA" }));
    expect(h.onAsk).toHaveBeenCalledTimes(1);
    expect(h.onMutate).toHaveBeenCalledTimes(1);
    expect(h.onVisual).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("region")).toBeTruthy();
  });

  it("dismisses through the named control", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss the tour" }));
    expect(h.onDismiss).toHaveBeenCalledTimes(1);
  });

  it("shows the needs-app line only when asked (6.5)", () => {
    setup();
    expect(screen.queryByText(/Grow an app first/)).toBeNull();
    cleanup();
    setup(true);
    expect(screen.getByText(/Grow an app first/)).toBeTruthy();
  });
});

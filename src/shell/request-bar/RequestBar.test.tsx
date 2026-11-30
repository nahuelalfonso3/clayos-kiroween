// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixedClock } from "../../core/time/clock";
import { RequestBar } from "./RequestBar";

const instant = new Date("2025-11-26T09:00:00Z");

function setup() {
  const onRequest = vi.fn();
  render(<RequestBar clock={fixedClock(instant)} onRequest={onRequest} />);
  const input = screen.getByRole("textbox") as HTMLInputElement;
  return { onRequest, input };
}

afterEach(cleanup);

describe("RequestBar", () => {
  it("emits a typed event with trimmed text and the Clock instant, then clears (9.2)", () => {
    const { onRequest, input } = setup();
    fireEvent.change(input, { target: { value: "  a water tracker  " } });
    fireEvent.submit(input.closest("form")!);
    expect(onRequest).toHaveBeenCalledTimes(1);
    expect(onRequest).toHaveBeenCalledWith({
      text: "a water tracker",
      source: "typed",
      at: instant,
    });
    expect(input.value).toBe("");
  });

  it("emits nothing for empty or space-only submits (9.3)", () => {
    const { onRequest, input } = setup();
    fireEvent.submit(input.closest("form")!);
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.submit(input.closest("form")!);
    expect(onRequest).not.toHaveBeenCalled();
  });

  it("limits the field to 500 characters (9.4)", () => {
    const { input } = setup();
    expect(input.maxLength).toBe(500);
  });

  it("emits a suggestion event for each chip (9.5, 9.6)", () => {
    const { onRequest } = setup();
    const chip = screen.getByRole("button", { name: "A short digest of tech news" });
    fireEvent.click(chip);
    expect(onRequest).toHaveBeenCalledWith({
      text: "A short digest of tech news",
      source: "suggestion",
      at: instant,
    });
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { AskMutation } from "./AskMutation";
import type { AskOutcome } from "./look-host";

const t = createTranslator(en);

function setup(ask: (request: string) => Promise<AskOutcome>) {
  const host = { ask: vi.fn(ask) };
  render(<AskMutation t={t} locale="en" host={host} />);
  const input = screen.getByLabelText(en["visual.ask.field"]) as HTMLInputElement;
  const submit = screen.getByRole("button", { name: "Mutate" });
  return { host, input, submit };
}

afterEach(cleanup);

describe("AskMutation", () => {
  it("shows the placeholder, the 500-character limit, Mutate and the safety line", () => {
    const { input } = setup(async () => ({ kind: "error", code: "failed" }));
    expect(input.placeholder).toBe(en["visual.ask.placeholder"]);
    expect(input.maxLength).toBe(500);
    expect(screen.getByRole("button", { name: "Mutate" })).toBeTruthy();
    expect(screen.getByText(en["visual.ask.safety"])).toBeTruthy();
  });

  it("calls host.ask and shows the waiting line while it is pending", async () => {
    let resolve!: (o: AskOutcome) => void;
    const { host, input, submit } = setup(() => new Promise<AskOutcome>((r) => (resolve = r)));
    fireEvent.change(input, { target: { value: "  warmer please " } });
    fireEvent.click(submit);
    expect(host.ask).toHaveBeenCalledWith("warmer please");
    expect(await screen.findByText(en["visual.ask.waiting"])).toBeTruthy();
    resolve({ kind: "error", code: "failed" });
    expect(await screen.findByText(en["visual.error.failed.title"])).toBeTruthy();
    expect(screen.queryByText(en["visual.ask.waiting"])).toBeNull();
  });

  it("does not call host.ask for an all-space request", () => {
    const { host, input, submit } = setup(async () => ({ kind: "error", code: "failed" }));
    fireEvent.change(input, { target: { value: "     " } });
    fireEvent.click(submit);
    expect(host.ask).not.toHaveBeenCalled();
    expect(screen.queryByText(en["visual.ask.waiting"])).toBeNull();
  });

  it.each(["daily_cap_reached", "cache_only"] as const)("adds the still-works line for %s", async (code) => {
    const { input, submit } = setup(async () => ({ kind: "error", code }));
    fireEvent.change(input, { target: { value: "darker" } });
    fireEvent.click(submit);
    expect(await screen.findByText(en["visual.ask.still-works"])).toBeTruthy();
  });

  it("does not add the still-works line for rate_limited", async () => {
    const { input, submit } = setup(async () => ({ kind: "error", code: "rate_limited" }));
    fireEvent.change(input, { target: { value: "darker" } });
    fireEvent.click(submit);
    expect(await screen.findByText(en["visual.error.rate-limited.title"])).toBeTruthy();
    expect(screen.queryByText(en["visual.ask.still-works"])).toBeNull();
  });
});

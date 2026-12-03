// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixedClock, type Clock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import type { EnvironmentView } from "../environments/environment-host";
import { DemoWeekContext } from "../week/demo-week-context";
import { TopBar } from "./TopBar";

const t = createTranslator(en);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function view(current: "everyday" | "morning" | "study" | "night", pin: "study" | null = null): EnvironmentView {
  return {
    state: {
      current,
      since: "2025-11-26T07:00:00Z",
      pin,
      hold: null,
      homeLook: null,
      lookHabits: {},
      appRules: {},
    },
    blocks: [],
    lastImport: null,
    reason: null,
    featured: [],
  };
}

describe("TopBar environment chip (5.1, 5.2)", () => {
  const at = new Date("2025-11-26T07:42:10Z");
  const props = { clock: fixedClock(at), t, timeZone: "UTC" };

  it("shows the dot variable, the name and 'since 7:00' for the Current_Environment", () => {
    const { getByRole, getByTestId } = render(<TopBar {...props} environment={view("morning")} />);
    const chip = getByRole("button", { name: /Morning environment, since 7:00/ });
    expect(chip.textContent).toContain("Morning");
    expect(chip.textContent).toContain("since 7:00");
    expect(getByTestId("environment-dot").className).toContain("--clay-dot-honey");
    expect(chip.getAttribute("aria-haspopup")).toBe("menu");
  });

  it("shows the pin icon with its accessible name only while pinned", () => {
    const a = render(<TopBar {...props} environment={view("study")} />);
    expect(a.queryByRole("img", { name: "Pinned" })).toBeNull();
    a.unmount();
    const b = render(<TopBar {...props} environment={view("study", "study")} />);
    expect(b.getByRole("img", { name: "Pinned" })).toBeTruthy();
    expect(b.getByTestId("environment-dot").className).toContain("--clay-dot-clay");
  });
});

describe("TopBar", () => {
  it("shows the wordmark, environment chip, date and 24-hour time from the Clock (6.4, 6.5)", () => {
    const at = new Date("2025-11-26T07:42:10Z");
    const { container } = render(
      <TopBar clock={fixedClock(at)} t={t} startedAt={at} timeZone="UTC" />,
    );
    const text = container.textContent ?? "";
    expect(text).toContain("ClayOS");
    expect(text).toContain("Everyday");
    expect(text).toContain("since 7:42");
    expect(text).toContain("Wed 26 Nov");
    expect(text).toContain("7:42");
  });

  it("shows a named 44px search button only when onSearch is given, and presses it (4.6)", () => {
    const at = new Date("2025-11-26T07:42:10Z");
    const props = { clock: fixedClock(at), t, startedAt: at, timeZone: "UTC" };
    const a = render(<TopBar {...props} />);
    expect(a.queryByRole("button", { name: t("topbar.search") })).toBeNull();
    a.unmount();
    const onSearch = vi.fn();
    const b = render(<TopBar {...props} onSearch={onSearch} />);
    const button = b.getByRole("button", { name: t("topbar.search") });
    expect(button.className).toContain("h-11");
    expect(button.className).toContain("w-11");
    button.click();
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("shows the time recovered label only when given", () => {
    const at = new Date("2025-11-26T07:42:10Z");
    const props = { clock: fixedClock(at), t, startedAt: at, timeZone: "UTC" };
    const a = render(<TopBar {...props} />);
    expect(a.queryByTestId("time-recovered")).toBeNull();
    a.unmount();
    const b = render(<TopBar {...props} timeRecovered="~23 min back (estimate)" />);
    expect(b.getByTestId("time-recovered").textContent).toBe("~23 min back (estimate)");
  });

  it("prefixes the estimate with the Simulated_Label only while the demo week is active (14.4)", () => {
    const at = new Date("2025-11-26T07:42:10Z");
    const props = { clock: fixedClock(at), t, startedAt: at, timeZone: "UTC", timeRecovered: "~23 min back (estimate)" };
    const a = render(
      <DemoWeekContext.Provider value={{ active: true, seed: null, records: [] }}>
        <TopBar {...props} />
      </DemoWeekContext.Provider>,
    );
    expect(a.getByTestId("time-recovered").textContent).toBe("Simulated week · ~23 min back (estimate)");
    a.unmount();
    const b = render(<TopBar {...props} />);
    expect(b.getByTestId("time-recovered").textContent).toBe("~23 min back (estimate)");
  });

  it("formats the date in es-419 when given that locale (6.5)", () => {
    const at = new Date("2025-11-26T07:42:10Z");
    const { container } = render(
      <TopBar clock={fixedClock(at)} t={t} startedAt={at} timeZone="UTC" locale="es-419" />,
    );
    expect(container.textContent).toMatch(/mié\.? 26 nov\.?/);
    expect(container.textContent).toContain("7:42");
  });

  describe("with fake timers", () => {
    beforeEach(() => vi.useFakeTimers());

    it("refreshes after the minute changes and not before", () => {
      let current = new Date("2025-11-26T21:04:50Z");
      const clock: Clock = { now: () => new Date(current) };
      const { container } = render(
        <TopBar clock={clock} t={t} startedAt={current} timeZone="UTC" />,
      );
      const timeEl = () => container.querySelector("header > div:last-child > span.font-mono")?.textContent;
      expect(timeEl()).toBe("21:04");

      current = new Date("2025-11-26T21:04:58Z");
      act(() => void vi.advanceTimersByTime(1000));
      expect(timeEl()).toBe("21:04");

      current = new Date("2025-11-26T21:05:01Z");
      act(() => void vi.advanceTimersByTime(1000));
      expect(timeEl()).toBe("21:05");
    });
  });
});

describe("TopBar over the wallpaper (5.3, 5.4)", () => {
  const at = new Date("2025-11-26T07:42:10Z");
  const base = { clock: fixedClock(at), t, startedAt: at, timeZone: "UTC" };

  it("paints the header with the wallpaper plate", () => {
    const { container } = render(<TopBar {...base} />);
    expect(container.querySelector("header")!.className).toContain("bg-(--clay-wallpaper-plate)");
  });

  it("draws the time-recovered label in ink, not muted", () => {
    const { getByTestId } = render(<TopBar {...base} timeRecovered="~23 min back (estimate)" />);
    const cls = getByTestId("time-recovered").className.split(/\s+/);
    expect(cls).toContain("text-ink");
    expect(cls).not.toContain("text-muted");
  });
});

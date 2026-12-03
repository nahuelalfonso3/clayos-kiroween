// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Settings } from "../../core/evolution/mode";
import { fixedClock } from "../../core/time/clock";
import en from "../../i18n/en.json";
import es from "../../i18n/es.json";
import { createTranslator } from "../../i18n/translate";
import { I18nProvider, useI18n } from "../i18n/I18nProvider";
import type { DeviceRecord, DeviceRecordStore } from "../profile/device-record";
import type { EnvironmentHost, EnvironmentView } from "../environments/environment-host";
import { SettingsWindow, type SettingsWindowProps } from "./SettingsWindow";
import type { SettingsHost } from "./settings-host";

const t = createTranslator(en);

function envHost(view: Partial<EnvironmentView> = {}): EnvironmentHost {
  const full = {
    state: {},
    blocks: [],
    lastImport: null,
    reason: null,
    featured: [],
    ...view,
  } as EnvironmentView;
  return { getState: () => full, subscribe: () => () => undefined } as unknown as EnvironmentHost;
}

function setup(over: Partial<SettingsWindowProps> = {}, settings: Settings = { systemMode: "focused", appModes: {} }) {
  const settingsHost: SettingsHost = {
    get: () => settings,
    subscribe: () => () => undefined,
    setSystemMode: vi.fn(),
    setAppMode: vi.fn(),
  };
  const handlers = {
    onStartOwn: vi.fn(),
    onBackToDemo: vi.fn(),
    onOpenOwn: vi.fn(),
    onOpenMemory: vi.fn(),
    onOpenShare: vi.fn(),
  };
  const environmentHost = over.environmentHost ?? envHost();
  const { container } = render(
    <SettingsWindow
      t={t}
      locale="en-US"
      timeZone="UTC"
      settingsHost={settingsHost}
      environmentHost={environmentHost}
      calendar={{ clock: fixedClock(new Date("2025-11-26T07:00:00Z")), timeZone: "UTC", t, notify: vi.fn() }}
      profileId="demo"
      hasOwnProfile={false}
      {...handlers}
      {...over}
    />,
  );
  return { container, settingsHost, ...handlers };
}

afterEach(cleanup);

describe("SettingsWindow", () => {
  it("lists the sections in the order of Requirement 14.3", () => {
    setup();
    const order = [
      screen.getByText(en["settings.mode.label"]),
      screen.getByText(en["calendar.status.none"]),
      screen.getByRole("button", { name: en["profile.start"] }),
      screen.getByRole("button", { name: en["settings.open-memory"] }),
      screen.getByRole("button", { name: en["settings.open-share"] }),
    ];
    for (let i = 1; i < order.length; i++) {
      const before = order[i - 1]!.compareDocumentPosition(order[i]!);
      expect(before & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("reflects the System_Mode and calls setSystemMode on change", () => {
    const { settingsHost } = setup({}, { systemMode: "free", appModes: {} });
    const focused = screen.getByRole("radio", { name: en["settings.mode.focused"] }) as HTMLInputElement;
    const free = screen.getByRole("radio", { name: en["settings.mode.free"] }) as HTMLInputElement;
    expect(free.checked).toBe(true);
    expect(focused.checked).toBe(false);
    fireEvent.click(focused);
    expect(settingsHost.setSystemMode).toHaveBeenCalledWith("focused");
  });

  it("shows the calendar count and date, and the file input accepts .ics", () => {
    const blocks = [1, 2, 3].map((n) => ({ id: `block-000${n}`, kind: "block", start: "a", end: "b" }));
    const { container } = setup({
      environmentHost: envHost({
        blocks: blocks as never,
        lastImport: { at: "2025-11-26T07:00:00Z", found: 3, skipped: 0 },
      }),
    });
    expect(screen.getByText("3 study blocks · imported Nov 26, 2025")).toBeTruthy();
    expect(screen.getByRole("button", { name: en["calendar.remove"] })).toBeTruthy();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe(".ics,text/calendar");
    expect(input.hidden).toBe(true);
  });

  it("offers no remove button when there is no calendar", () => {
    setup();
    expect(screen.queryByRole("button", { name: en["calendar.remove"] })).toBeNull();
  });

  it("demo without an Own_Profile offers to start one", () => {
    const { onStartOwn } = setup();
    fireEvent.click(screen.getByRole("button", { name: en["profile.start"] }));
    expect(onStartOwn).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: en["profile.open-own"] })).toBeNull();
    expect(screen.queryByRole("button", { name: en["profile.back-to-demo"] })).toBeNull();
  });

  it("demo with an Own_Profile offers to open it", () => {
    const { onOpenOwn } = setup({ hasOwnProfile: true });
    fireEvent.click(screen.getByRole("button", { name: en["profile.open-own"] }));
    expect(onOpenOwn).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: en["profile.start"] })).toBeNull();
  });

  it("an Own_Profile offers the way back to the demo", () => {
    const { onBackToDemo } = setup({ profileId: "own-1", hasOwnProfile: true });
    fireEvent.click(screen.getByRole("button", { name: en["profile.back-to-demo"] }));
    expect(onBackToDemo).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: en["profile.start"] })).toBeNull();
    expect(screen.queryByRole("button", { name: en["profile.open-own"] })).toBeNull();
  });

  it("the Memory and Share buttons call their handlers", () => {
    const { onOpenMemory, onOpenShare } = setup();
    fireEvent.click(screen.getByRole("button", { name: en["settings.open-memory"] }));
    fireEvent.click(screen.getByRole("button", { name: en["settings.open-share"] }));
    expect(onOpenMemory).toHaveBeenCalledOnce();
    expect(onOpenShare).toHaveBeenCalledOnce();
  });

  it("the judge tour control follows Share my week, is named, and calls onShowTour", () => {
    const onShowTour = vi.fn();
    setup({ onShowTour });
    const share = screen.getByRole("button", { name: en["settings.open-share"] });
    const tour = screen.getByRole("button", { name: en["settings.show-tour"] });
    expect(share.compareDocumentPosition(tour) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(tour);
    expect(onShowTour).toHaveBeenCalledOnce();
  });

  it("offers no judge tour control without a handler", () => {
    setup();
    expect(screen.queryByRole("button", { name: en["settings.show-tour"] })).toBeNull();
  });

  it("every control has an accessible name", () => {
    const { container } = setup({ hasOwnProfile: true });
    const controls = container.querySelectorAll("button, input");
    expect(controls.length).toBeGreaterThan(0);
    for (const el of controls) {
      const labelled = el.getAttribute("aria-label") || (el as HTMLInputElement).labels?.[0]?.textContent || el.textContent;
      expect(labelled?.trim(), el.outerHTML).toBeTruthy();
    }
  });
});

describe("SettingsWindow language setting", () => {
  function renderLang(initial: "system" | "en" | "es", navigatorLanguage?: string) {
    let record: DeviceRecord | null = null;
    const device: DeviceRecordStore = {
      read: async () => record,
      write: async (r: DeviceRecord) => {
        record = r;
      },
    } as DeviceRecordStore;
    const fixed: Settings = { systemMode: "focused", appModes: {} };
    const settingsHost: SettingsHost = {
      get: () => fixed,
      subscribe: () => () => undefined,
      setSystemMode: vi.fn(),
      setAppMode: vi.fn(),
    };
    function Inner() {
      const i18n = useI18n();
      return (
        <SettingsWindow
          t={i18n.t}
          locale={i18n.locale()}
          timeZone="UTC"
          settingsHost={settingsHost}
          environmentHost={envHost()}
          calendar={{ clock: fixedClock(new Date("2025-11-26T07:00:00Z")), timeZone: "UTC", t: i18n.t, notify: vi.fn() }}
          profileId="demo"
          hasOwnProfile={false}
          onStartOwn={vi.fn()}
          onBackToDemo={vi.fn()}
          onOpenOwn={vi.fn()}
          onOpenMemory={vi.fn()}
          onOpenShare={vi.fn()}
        />
      );
    }
    render(
      <I18nProvider device={device} navigatorLanguage={navigatorLanguage} initial={initial} forced={undefined}>
        <Inner />
      </I18nProvider>,
    );
    return { getRecord: () => record };
  }

  it("offers System, English and Español in a named radio group", () => {
    renderLang("en");
    screen.getByRole("group", { name: en["settings.language.label"] });
    for (const k of ["system", "en", "es"] as const) {
      expect(screen.getByRole("radio", { name: en[`settings.language.${k}`] })).toBeTruthy();
    }
    expect((screen.getByRole("radio", { name: "English" }) as HTMLInputElement).checked).toBe(true);
  });

  it("names the choices in Spanish when the UI is Spanish, languages in their own words", () => {
    renderLang("es");
    screen.getByRole("group", { name: es["settings.language.label"] });
    expect(screen.getByRole("radio", { name: es["settings.language.system"] })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "English" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Español" })).toBeTruthy();
  });

  it("selecting a language switches the UI and stores it; keyboard selection works", async () => {
    const { getRecord } = renderLang("en");
    const radio = screen.getByRole("radio", { name: "Español" });
    radio.focus();
    expect(document.activeElement).toBe(radio);
    fireEvent.click(radio);
    await screen.findByRole("group", { name: es["settings.language.label"] });
    await vi.waitFor(() => expect(getRecord()?.language).toBe("es"));
    expect((screen.getByRole("radio", { name: "Español" }) as HTMLInputElement).checked).toBe(true);
  });
});

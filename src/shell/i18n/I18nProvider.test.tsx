// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import es from "../../i18n/es.json";
import { createDeviceRecordStore, type DeviceRecordStore } from "../profile/device-record";
import { I18nProvider, useI18n } from "./I18nProvider";

function Consumer() {
  const { t, setSetting } = useI18n();
  return (
    <>
      <p data-testid="text">{t("settings.title")}</p>
      <button type="button" onClick={() => void setSetting("es")}>
        go-es
      </button>
    </>
  );
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  document.documentElement.lang = "";
});
afterEach(cleanup);

describe("I18nProvider live switch (Requirements 6.2, 6.3)", () => {
  it("re-renders a consumer, sets <html lang> and writes the Device_Record", async () => {
    const device = createDeviceRecordStore();
    render(
      <I18nProvider device={device} navigatorLanguage="en-US">
        <Consumer />
      </I18nProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("text").textContent).toBe(en["settings.title"]));
    expect(document.documentElement.lang).toBe("en");

    fireEvent.click(screen.getByText("go-es"));

    await waitFor(() => expect(screen.getByTestId("text").textContent).toBe(es["settings.title"]));
    expect(document.documentElement.lang).toBe("es");
    await waitFor(async () => expect((await device.read())?.language).toBe("es"));
  });

  it("keeps Spanish for the session when the write rejects", async () => {
    const device: DeviceRecordStore = {
      read: async () => null,
      write: async () => {
        throw new Error("disk full");
      },
    };
    render(
      <I18nProvider device={device} navigatorLanguage="en-US">
        <Consumer />
      </I18nProvider>,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("go-es"));
    });
    await waitFor(() => expect(screen.getByTestId("text").textContent).toBe(es["settings.title"]));
    expect(document.documentElement.lang).toBe("es");
  });
});

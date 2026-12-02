// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { instructionsFor, isIosSafari, wireInstall, type InstallStrings } from "./install";

const strings: InstallStrings = { button: "Install ClayOS", installed: "Installed.", ios: "iOS steps", other: "Menu steps" };
const IOS_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
const IOS_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/120.0 Mobile/15E148 Safari/604.1";
const DESKTOP_FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0";

function mount(): HTMLElement {
  document.body.innerHTML = `<div id="r"><button data-install-button hidden></button><p data-install-status></p></div>`;
  return document.getElementById("r")!;
}

function setMedia(matching: string[]): void {
  window.matchMedia = ((query: string) => ({ matches: matching.includes(query) })) as unknown as typeof window.matchMedia;
}

describe("install helpers", () => {
  it("detects iOS Safari only", () => {
    expect(isIosSafari(IOS_SAFARI)).toBe(true);
    expect(isIosSafari(IOS_CHROME)).toBe(false);
    expect(isIosSafari(DESKTOP_FIREFOX)).toBe(false);
    expect(isIosSafari("Mozilla/5.0 (Macintosh; Intel Mac OS X) Version/17.0 Safari/605.1.15", 5)).toBe(true);
    expect(isIosSafari("Mozilla/5.0 (Macintosh; Intel Mac OS X) Version/17.0 Safari/605.1.15", 0)).toBe(false);
  });

  it("picks the instructions by browser", () => {
    expect(instructionsFor(strings, IOS_SAFARI)).toBe("iOS steps");
    expect(instructionsFor(strings, DESKTOP_FIREFOX)).toBe("Menu steps");
  });
});

describe("wireInstall", () => {
  beforeEach(() => setMedia([]));
  afterEach(() => vi.restoreAllMocks());

  it("shows the browser-menu steps and no button without a prompt event", () => {
    const root = mount();
    wireInstall(root, strings);
    expect(root.querySelector<HTMLElement>("[data-install-button]")!.hidden).toBe(true);
    expect(root.querySelector("[data-install-status]")!.textContent).toBe("Menu steps");
  });

  it("keeps the prompt event, shows the button and prompts on click", () => {
    const root = mount();
    wireInstall(root, strings);
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: vi.fn().mockResolvedValue(undefined),
    });
    window.dispatchEvent(event);
    const button = root.querySelector<HTMLButtonElement>("[data-install-button]")!;
    expect(event.defaultPrevented).toBe(true);
    expect(button.hidden).toBe(false);
    expect(button.textContent).toBe("Install ClayOS");
    button.click();
    expect(event.prompt).toHaveBeenCalledTimes(1);
  });

  it("replaces the button with the installed line on appinstalled", () => {
    const root = mount();
    wireInstall(root, strings);
    window.dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: vi.fn() }));
    window.dispatchEvent(new Event("appinstalled"));
    expect(root.querySelector<HTMLElement>("[data-install-button]")!.hidden).toBe(true);
    expect(root.querySelector("[data-install-status]")!.textContent).toBe("Installed.");
  });

  it.each(["(display-mode: fullscreen)", "(display-mode: standalone)"])("shows the installed line in %s", (query) => {
    setMedia([query]);
    const root = mount();
    wireInstall(root, strings);
    expect(root.querySelector("[data-install-status]")!.textContent).toBe("Installed.");
  });
});

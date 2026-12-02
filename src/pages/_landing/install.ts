/**
 * Install_Control logic for the Landing_Page (Requirements 2.1 to 2.5).
 * Runs in the browser only. Pure helpers are exported so they can be tested.
 */

export interface InstallStrings {
  /** Text of the Install button. */
  button: string;
  /** Line shown once ClayOS is installed. */
  installed: string;
  /** Install_Instructions for iOS Safari. */
  ios: string;
  /** Install_Instructions for every other browser. */
  other: string;
}

/** The part of the `beforeinstallprompt` event this control uses. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

/** True on iOS Safari (iPhone, iPod, iPad, including iPadOS that reports a Mac UA). */
export function isIosSafari(ua: string, maxTouchPoints = 0): boolean {
  const isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  if (!isIos) return false;
  // Other iOS browsers carry their own token; they are not Safari.
  return !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\//.test(ua);
}

/** The Install_Instructions to show while no install prompt is available. */
export function instructionsFor(strings: InstallStrings, ua: string, maxTouchPoints = 0): string {
  return isIosSafari(ua, maxTouchPoints) ? strings.ios : strings.other;
}

const INSTALLED_MODES = ["(display-mode: fullscreen)", "(display-mode: standalone)"];

export function isInstalledDisplayMode(win: Pick<Window, "matchMedia">): boolean {
  if (typeof win.matchMedia !== "function") return false;
  return INSTALLED_MODES.some((query) => win.matchMedia(query).matches);
}

/**
 * Wires the control inside `root`. Expects `[data-install-button]` (a button)
 * and `[data-install-status]` (a text element) inside it.
 */
export function wireInstall(root: HTMLElement, strings: InstallStrings): void {
  const button = root.querySelector<HTMLButtonElement>("[data-install-button]");
  const status = root.querySelector<HTMLElement>("[data-install-status]");
  if (!button || !status) return;

  const win = root.ownerDocument.defaultView;
  if (!win) return;

  let deferred: InstallPromptEvent | null = null;
  let installed = false;

  const render = (): void => {
    if (installed) {
      button.hidden = true;
      status.textContent = strings.installed;
    } else if (deferred) {
      button.hidden = false;
      button.textContent = strings.button;
      status.textContent = "";
    } else {
      button.hidden = true;
      status.textContent = instructionsFor(strings, win.navigator.userAgent, win.navigator.maxTouchPoints);
    }
  };

  const markInstalled = (): void => {
    installed = true;
    deferred = null;
    render();
  };

  win.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    if (!installed) render();
  });

  win.addEventListener("appinstalled", markInstalled);

  button.addEventListener("click", () => {
    const event = deferred;
    if (!event) return;
    // A prompt event can be used once; the browser fires a new one if the user dismisses it.
    deferred = null;
    render();
    void event.prompt().catch(() => undefined);
  });

  installed = isInstalledDisplayMode(win);
  render();
}

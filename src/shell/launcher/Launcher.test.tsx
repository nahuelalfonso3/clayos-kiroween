// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixedClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { NARROW } from "../desktop/window-manager";
import { Desktop } from "../desktop/Desktop";
import { openLauncher } from "../desktop/testing/launcher";
import { Launcher, type LauncherProps } from "./Launcher";

// Example tests for the Launcher (Requirements 4.1 to 4.7, 5.6).

const t = createTranslator(en);
const clock = fixedClock(new Date("2027-01-10T12:00:00.000Z"));
const field = () => screen.getByLabelText(t("request-bar.label")) as HTMLInputElement;
const dialog = () => screen.getByRole("dialog", { name: t("launcher.label") });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("opening the Launcher from the Desktop (4.1, 4.2, 4.6)", () => {
  const mount = () => render(<Desktop week={null} clock={clock} random={createRandom(5)} />);
  const ready = () => waitFor(() => expect(document.querySelector('[data-store-ready="true"]')).not.toBeNull());
  const closeIt = async () => {
    fireEvent.keyDown(dialog(), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: t("launcher.label") })).toBeNull());
  };

  it("opens from the + tile with focus in the field", async () => {
    mount();
    await ready();
    const input = await openLauncher();
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it.each([
    ["Cmd+K", { metaKey: true }],
    ["Ctrl+K", { ctrlKey: true }],
  ])("opens with %s with focus in the field", async (_name, mods) => {
    mount();
    await ready();
    const notPrevented = fireEvent.keyDown(document, { key: "k", ...mods });
    expect(notPrevented).toBe(false);
    const input = await waitFor(() => field());
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it("opens from the Top_Bar search button with focus in the field", async () => {
    mount();
    await ready();
    fireEvent.click(await screen.findByRole("button", { name: t("topbar.search") }));
    const input = await waitFor(() => field());
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it("closes on Escape and returns focus to the element that opened it", async () => {
    mount();
    await ready();
    const search = await screen.findByRole("button", { name: t("topbar.search") });
    search.focus();
    fireEvent.click(search);
    await waitFor(() => expect(document.activeElement).toBe(field()));
    await closeIt();
    expect(document.activeElement).toBe(search);
  });
});

describe("the Launcher component", () => {
  const apps = [
    { id: "spending-v1", species: "spending", title: "Spending" },
    { id: "dev-news-v1", species: "dev-news", title: "Dev News" },
  ];
  const unborn = [{ id: "u1", request: "A messaging app for my team" }];

  function setup(overrides: Partial<LauncherProps> = {}) {
    const props: LauncherProps = {
      clock,
      apps,
      unborn,
      openApp: vi.fn(),
      openUnborn: vi.fn(),
      onRequest: vi.fn(),
      lookHost: { ask: vi.fn(async () => ({ kind: "born" }) as never) },
      onClose: vi.fn(),
      speech: { start: vi.fn(), stop: vi.fn() },
      ...overrides,
    };
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const view = render(<Launcher {...props} />);
    return { props, opener, ...view };
  }
  const type = (text: string) => fireEvent.change(field(), { target: { value: text } });

  const suggestionLabels = ["request-bar.suggestion-1", "request-bar.suggestion-2", "request-bar.suggestion-3"].map((k) =>
    t(k),
  );

  it("focuses the field and shows the suggestion rows and the Voice_Button", () => {
    setup();
    expect(document.activeElement).toBe(field());
    expect(dialog().getAttribute("aria-modal")).toBe("true");
    const listbox = screen.getByRole("listbox");
    for (const label of suggestionLabels) {
      expect(within(listbox).getByRole("option", { name: label })).not.toBeNull();
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    }
    expect(screen.getByRole("button", { name: t("voice.start") })).not.toBeNull();
  });

  it("carries one focus indicator: no outline class on the input or the form", () => {
    setup();
    const input = field();
    expect(input.className).toMatch(/focus:outline-none/);
    expect(input.className).not.toMatch(/(^|\s)(focus(-visible)?:)?outline-(?!none)/);
    const form = input.closest("form")!;
    expect(form.className).not.toContain("focus-within:outline");
  });

  it("reaches the suggestion rows with the Arrow keys", () => {
    setup();
    const options = () => within(screen.getByRole("listbox")).getAllByRole("option");
    expect(options().some((o) => o.getAttribute("aria-selected") === "true")).toBe(false);
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(options()[0]!.getAttribute("aria-selected")).toBe("true");
    expect(field().getAttribute("aria-activedescendant") ?? options()[0]!.id).toBe(options()[0]!.id);
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(options()[1]!.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    expect(options()[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("sends the English request with source suggestion on Enter over a suggestion row", () => {
    const { props } = setup();
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(props.onRequest).toHaveBeenCalledTimes(1);
    expect(props.onRequest).toHaveBeenCalledWith(
      expect.objectContaining({ text: en["request-bar.suggestion-1" as keyof typeof en], source: "suggestion" }),
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape and returns focus to the opener", () => {
    const { props, opener } = setup();
    fireEvent.keyDown(field(), { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);
  });

  it("closes on a press on the scrim and not on the dialog itself", () => {
    const { props, opener } = setup();
    fireEvent.click(dialog());
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(dialog().parentElement!);
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);
  });

  it("lists matching apps and unborn species above the action", () => {
    setup();
    type("s");
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(options.map((o) => o.querySelector("span.truncate")?.textContent)).toEqual([
      "Spending",
      t("launcher.grow", { text: "s" }),
      t("launcher.ask", { text: "s" }),
    ]);
    type("mess");
    const unbornOptions = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(unbornOptions.map((o) => o.querySelector("span.truncate")?.textContent)).toEqual([
      t("launcher.unborn", { request: "A messaging app for my team" }),
      t("launcher.grow", { text: "mess" }),
      t("launcher.ask", { text: "mess" }),
    ]);
  });

  it("opens an app from the list and closes", () => {
    const { props } = setup();
    type("dev");
    fireEvent.click(screen.getByRole("option", { name: "Dev News" }));
    expect(props.openApp).toHaveBeenCalledWith("dev-news-v1");
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("opens the unborn species in the Evolution lab and closes", () => {
    const { props } = setup();
    type("messaging");
    fireEvent.click(screen.getByRole("option", { name: /Unborn species/ }));
    expect(props.openUnborn).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("sends an app request to birth and closes", () => {
    const { props } = setup();
    type("a reading log");
    fireEvent.click(screen.getByRole("button", { name: t("request-bar.submit") }));
    expect(props.onRequest).toHaveBeenCalledTimes(1);
    expect(props.onRequest).toHaveBeenCalledWith(expect.objectContaining({ text: "a reading log", source: "typed" }));
    expect(props.lookHost.ask).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("sends a look request to the Look_Host and not to birth", async () => {
    const { props } = setup();
    type("dark mode wallpaper");
    expect(screen.getByRole("option", { name: t("launcher.look", { text: "dark mode wallpaper" }) })).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("request-bar.submit") }));
    expect(props.lookHost.ask).toHaveBeenCalledWith("dark mode wallpaper");
    expect(props.onRequest).not.toHaveBeenCalled();
    expect(screen.getByText(t("launcher.looking"))).not.toBeNull();
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });

  it("keeps the Launcher open with the sentence when the look fails", async () => {
    const ask = vi.fn(async () => ({ kind: "error", code: "failed" }) as never);
    const { props } = setup({ lookHost: { ask } });
    type("dark mode wallpaper");
    fireEvent.click(screen.getByRole("button", { name: t("request-bar.submit") }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(t("visual.error.failed.title"));
    expect(alert.textContent).toContain(t("visual.error.failed.reason"));
    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: t("launcher.label") })).not.toBeNull();
    expect(screen.queryByText(t("launcher.looking"))).toBeNull();
  });

  it("keeps the sentence when the Look_Host rejects", async () => {
    const ask = vi.fn(async () => {
      throw new Error("boom");
    });
    const { props } = setup({ lookHost: { ask } });
    type("dark mode wallpaper");
    fireEvent.click(screen.getByRole("button", { name: t("request-bar.submit") }));
    expect((await screen.findByRole("alert")).textContent).toContain(t("visual.error.failed.title"));
    expect(props.onClose).not.toHaveBeenCalled();
  });

  describe("conversation", () => {
    const replyFor = (reply: string) => ({ reply, suggestApp: true });
    const stub = (...replies: string[]) => {
      const requestChat = vi.fn(async () => replyFor(replies.shift() ?? "..."));
      return { requestChat, chat: { client: { requestChat }, profileId: "own-0123456789abcdef" } };
    };

    it("shows the person's message and the reply from the client", async () => {
      const { requestChat, chat } = stub("Clay is soft.");
      setup({ chat });
      type("what is clay?");
      fireEvent.keyDown(field(), { key: "Enter" });
      fireEvent.submit(field().closest("form")!);
      expect(await screen.findByText("Clay is soft.")).not.toBeNull();
      expect(screen.getByText("what is clay?")).not.toBeNull();
      expect(requestChat).toHaveBeenCalledTimes(1);
      expect(requestChat).toHaveBeenCalledWith(
        expect.objectContaining({ lang: "en", messages: [{ role: "user", content: "what is clay?" }] }),
      );
    });

    it("keeps the thread on a follow-up", async () => {
      const { requestChat, chat } = stub("First answer.", "Second answer.");
      setup({ chat });
      type("what is clay?");
      fireEvent.submit(field().closest("form")!);
      await screen.findByText("First answer.");
      type("and why?");
      fireEvent.submit(field().closest("form")!);
      await screen.findByText("Second answer.");
      expect(screen.getByText("what is clay?")).not.toBeNull();
      expect(screen.getByText("First answer.")).not.toBeNull();
      expect(screen.getByText("and why?")).not.toBeNull();
      expect(requestChat).toHaveBeenLastCalledWith(
        expect.objectContaining({
          messages: [
            { role: "user", content: "what is clay?" },
            { role: "assistant", content: "First answer." },
            { role: "user", content: "and why?" },
          ],
        }),
      );
    });

    it("sends the last message to birth with Make it an app and closes", async () => {
      const { chat } = stub("Try a tracker.");
      const { props } = setup({ chat });
      type("how do I track water?");
      fireEvent.submit(field().closest("form")!);
      await screen.findByText("Try a tracker.");
      fireEvent.click(screen.getByRole("button", { name: t("launcher.make-app") }));
      expect(props.onRequest).toHaveBeenCalledWith(
        expect.objectContaining({ text: "how do I track water?", source: "typed" }),
      );
      expect(props.onClose).toHaveBeenCalledTimes(1);
    });
  });

  it(`lays out as a bottom sheet below ${NARROW}px`, () => {
    setup();
    const scrim = dialog().parentElement!;
    expect(NARROW).toBe(640);
    expect(scrim.className).toContain("max-[639px]:items-end");
    expect(dialog().className).toContain("max-[639px]:w-full");
    expect(dialog().className).toContain("env(safe-area-inset-bottom)");
    expect(dialog().className).toContain("w-[min(640px,calc(100vw-32px))]");
    expect(scrim.className).toContain("pt-[18vh]");
  });
});

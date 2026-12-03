// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const pieceFlag = vi.hoisted(() => ({ ready: false }));
vi.mock("../../ai/bundled-cache", () => ({
  get PIECE_DEMO_READY() {
    return pieceFlag.ready;
  },
}));
import { fixedClock } from "../../core/time/clock";
import { I18nProvider } from "../i18n/I18nProvider";
import { RequestBar } from "./RequestBar";
import type { SpeechAdapter, VoiceEvent } from "./voice-session";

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

describe("RequestBar piece chip (12.4)", () => {
  const label = "A sketch pad I can draw on with my finger";

  it("is absent when PIECE_DEMO_READY is false", () => {
    pieceFlag.ready = false;
    setup();
    expect(screen.queryByRole("button", { name: label })).toBeNull();
  });

  it("is present, and sends the English request, when PIECE_DEMO_READY is true", () => {
    pieceFlag.ready = true;
    const { onRequest } = setup();
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(onRequest).toHaveBeenCalledWith({ text: label, source: "suggestion", at: instant });
    pieceFlag.ready = false;
  });
});

function fakeSpeech() {
  let emit: (e: VoiceEvent) => void = () => {};
  const adapter: SpeechAdapter = {
    start: vi.fn((_lang: string, on: (e: VoiceEvent) => void) => {
      emit = on;
    }),
    stop: vi.fn(() => emit({ kind: "end" })),
  };
  return { adapter, send: (e: VoiceEvent) => act(() => emit(e)) };
}

function setupVoice(lang: "en" | "es" = "en") {
  const speech = fakeSpeech();
  const onRequest = vi.fn();
  const device = { read: async () => null, write: async () => {} };
  render(
    <I18nProvider device={device} navigatorLanguage="en" forced={lang}>
      <RequestBar clock={fixedClock(instant)} onRequest={onRequest} speech={speech.adapter} />
    </I18nProvider>,
  );
  return { ...speech, onRequest, input: screen.getByRole("textbox") as HTMLInputElement };
}

describe("RequestBar voice", () => {
  it("shows no voice button when the browser has no Speech_API (7.1)", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Speak your request" })).toBeNull();
  });

  it("is a native 44px button, so Enter and Space press it, and starts and stops (7.2, 7.4, 7.7)", () => {
    const { adapter } = setupVoice();
    const button = screen.getByRole("button", { name: "Speak your request" });
    expect(button.tagName).toBe("BUTTON");
    expect(button.className).toContain("size-11");
    expect(button.getAttribute("title")).toBe("Your browser turns speech into text. ClayOS keeps no audio.");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(adapter.start).toHaveBeenCalledWith("en", expect.any(Function));
    const stop = screen.getByRole("button", { name: "Stop listening" });
    expect(stop.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("voice-ring").className).toContain("motion-safe:animate-pulse");
    expect(screen.getByRole("status").textContent).toBe("Listening…");
    fireEvent.click(stop);
    expect(adapter.stop).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Speak your request" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("puts recognized text in the field and sends nothing (7.2, 7.3)", () => {
    const { send, input, onRequest } = setupVoice();
    fireEvent.change(input, { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "Speak your request" }));
    send({ kind: "result", transcript: "water tracker" });
    expect(input.value).toBe("a water tracker");
    send({ kind: "end" });
    expect(input.value).toBe("a water tracker");
    expect(onRequest).not.toHaveBeenCalled();
  });

  it("shows one error line in English and Spanish and keeps the text (7.5)", () => {
    const en = setupVoice("en");
    fireEvent.change(en.input, { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Speak your request" }));
    en.send({ kind: "error", code: "not-allowed" });
    expect(screen.getByRole("status").textContent).toBe("The microphone is blocked. Allow it in your browser, or just type.");
    expect(en.input.value).toBe("hello");
    cleanup();
    const es = setupVoice("es");
    fireEvent.click(screen.getByRole("button", { name: "Dilo en voz alta" }));
    es.send({ kind: "error", code: "no-speech" });
    expect(screen.getByRole("status").textContent).toBe("No oí nada. Inténtalo otra vez, o escríbelo.");
  });
});

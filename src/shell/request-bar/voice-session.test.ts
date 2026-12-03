import { describe, expect, it } from "vitest";
import {
  VOICE_IDLE,
  createSpeechAdapter,
  detectSpeech,
  voiceReducer,
  type SpeechRecognitionLike,
  type VoiceEvent,
  type VoiceState,
} from "./voice-session";

const listening = (base: string, heard = ""): VoiceState => ({ phase: "listening", base, heard });

describe("voiceReducer", () => {
  it("press starts listening and results fill the field after the existing text", () => {
    const p = voiceReducer(VOICE_IDLE, { kind: "press", field: "a tracker" });
    expect(p.command).toBe("start");
    expect(p.state).toEqual(listening("a tracker"));
    const r1 = voiceReducer(p.state, { kind: "result", transcript: "for water" });
    expect(r1.field).toBe("a tracker for water");
    const r2 = voiceReducer(r1.state, { kind: "result", transcript: "for water and tea" });
    expect(r2.field).toBe("a tracker for water and tea");
  });

  it("uses no separator when the field was empty", () => {
    const p = voiceReducer(VOICE_IDLE, { kind: "press", field: "" });
    expect(voiceReducer(p.state, { kind: "result", transcript: "hello" }).field).toBe("hello");
  });

  it("press while listening sends stop and keeps the text", () => {
    const s = listening("x", "y");
    const step = voiceReducer(s, { kind: "press", field: "x y" });
    expect(step.command).toBe("stop");
    expect(step.field).toBeUndefined();
    expect(step.state).toBe(s);
  });

  it("end returns to idle and leaves the field", () => {
    const step = voiceReducer(listening("x", "y"), { kind: "end" });
    expect(step.state).toEqual(VOICE_IDLE);
    expect(step.field).toBeUndefined();
  });

  it.each([
    ["not-allowed", "denied"],
    ["service-not-allowed", "denied"],
    ["no-speech", "no-speech"],
    ["audio-capture", "no-mic"],
    ["network", "network"],
    ["language-not-supported", "language"],
    ["aborted", null],
    ["bad-grammar", "other"],
    ["other", "other"],
  ])("error %s maps to %s and keeps the field", (code, error) => {
    const step = voiceReducer(listening("x", "y"), { kind: "error", code });
    expect(step.state).toEqual({ phase: "idle", error });
    expect(step.field).toBeUndefined();
  });

  it("no event sequence produces a submit", () => {
    const events: VoiceEvent[] = [
      { kind: "press", field: "a" },
      { kind: "result", transcript: "b" },
      { kind: "press", field: "a b" },
      { kind: "end" },
      { kind: "error", code: "network" },
    ];
    for (const first of events) {
      for (const second of events) {
        for (const third of events) {
          let state: VoiceState = VOICE_IDLE;
          for (const e of [first, second, third]) {
            const step = voiceReducer(state, e);
            expect(Object.keys(step).every((k) => ["state", "field", "command"].includes(k))).toBe(true);
            expect([undefined, "start", "stop"]).toContain(step.command);
            state = step.state;
          }
        }
      }
    }
  });
});

describe("detectSpeech", () => {
  it("finds the prefixed constructor", () => {
    class Fake {}
    expect(detectSpeech({ webkitSpeechRecognition: Fake } as unknown as typeof globalThis)).toBe(Fake);
  });
  it("finds the unprefixed constructor", () => {
    class Fake {}
    expect(detectSpeech({ SpeechRecognition: Fake } as unknown as typeof globalThis)).toBe(Fake);
  });
  it("returns null without one", () => {
    expect(detectSpeech({} as typeof globalThis)).toBeNull();
  });
});

describe("createSpeechAdapter", () => {
  class FakeRec implements SpeechRecognitionLike {
    static last: FakeRec;
    lang = "";
    interimResults = false;
    continuous = true;
    maxAlternatives = 0;
    onresult: SpeechRecognitionLike["onresult"] = null;
    onend: SpeechRecognitionLike["onend"] = null;
    onerror: SpeechRecognitionLike["onerror"] = null;
    started = false;
    stopped = false;
    constructor() {
      FakeRec.last = this;
    }
    start() {
      this.started = true;
    }
    stop() {
      this.stopped = true;
    }
  }

  it.each([
    ["en", "en-US"],
    ["es", "es-419"],
  ])("configures %s as %s with the four settings", (lang, locale) => {
    const adapter = createSpeechAdapter(FakeRec);
    adapter.start(lang, () => {});
    const rec = FakeRec.last;
    expect(rec.lang).toBe(locale);
    expect(rec.interimResults).toBe(true);
    expect(rec.continuous).toBe(false);
    expect(rec.maxAlternatives).toBe(1);
    expect(rec.started).toBe(true);
    adapter.stop();
    expect(rec.stopped).toBe(true);
  });

  it("forwards results, errors and end as events", () => {
    const seen: VoiceEvent[] = [];
    createSpeechAdapter(FakeRec).start("en", (e) => seen.push(e));
    const rec = FakeRec.last;
    rec.onresult?.({ results: { length: 2, 0: { length: 1, 0: { transcript: "hi " } }, 1: { length: 1, 0: { transcript: "there" } } } });
    rec.onerror?.({ error: "network" });
    rec.onend?.();
    expect(seen).toEqual([
      { kind: "result", transcript: "hi there" },
      { kind: "error", code: "network" },
      { kind: "end" },
    ]);
  });
});

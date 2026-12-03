import { localeFor } from "../../i18n";

// Voice requests: a pure reducer plus a thin seam over the browser's speech recognition.
// The reducer never submits; the adapter records nothing and sends nothing itself.

export type VoiceError = "denied" | "no-speech" | "no-mic" | "network" | "language" | "other";

export type VoiceState =
  | { phase: "idle"; error: VoiceError | null }
  | { phase: "listening"; base: string; heard: string };

export type VoiceEvent =
  | { kind: "press"; field: string }
  | { kind: "result"; transcript: string }
  | { kind: "end" }
  | { kind: "error"; code: string };

export interface VoiceStep {
  state: VoiceState;
  /** New text for the request field, when the step changes it. */
  field?: string;
  command?: "start" | "stop";
}

export const VOICE_IDLE: VoiceState = { phase: "idle", error: null };

/** Maps a Web Speech error code to a VoiceError; `aborted` maps to none. */
export function voiceErrorFor(code: string): VoiceError | null {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "denied";
    case "no-speech":
      return "no-speech";
    case "audio-capture":
      return "no-mic";
    case "network":
      return "network";
    case "language-not-supported":
      return "language";
    case "aborted":
      return null;
    default:
      return "other";
  }
}

export function voiceReducer(state: VoiceState, event: VoiceEvent): VoiceStep {
  switch (event.kind) {
    case "press":
      if (state.phase === "listening") return { state, command: "stop" };
      return {
        state: { phase: "listening", base: event.field, heard: "" },
        command: "start",
      };
    case "result":
      if (state.phase !== "listening") return { state };
      return {
        state: { ...state, heard: event.transcript },
        field: state.base + (state.base ? " " : "") + event.transcript,
      };
    case "end":
      return { state: VOICE_IDLE };
    case "error":
      return { state: { phase: "idle", error: voiceErrorFor(event.code) } };
  }
}

export interface SpeechAdapter {
  start(lang: string, on: (e: VoiceEvent) => void): void;
  stop(): void;
}

interface SpeechAlternativeLike {
  transcript: string;
}
interface SpeechResultLike {
  readonly length: number;
  [index: number]: SpeechAlternativeLike | undefined;
}
interface SpeechResultListLike {
  readonly length: number;
  [index: number]: SpeechResultLike | undefined;
}

/** The slice of SpeechRecognition ClayOS uses. */
export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: SpeechResultListLike }) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}

export type SpeechConstructor = new () => SpeechRecognitionLike;

/** The recognition constructor (prefixed or not), or null when the browser has none. */
export function detectSpeech(g: typeof globalThis): SpeechConstructor | null {
  const scope = g as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  const ctor = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  return typeof ctor === "function" ? (ctor as SpeechConstructor) : null;
}

export function createSpeechAdapter(ctor: SpeechConstructor): SpeechAdapter {
  let current: SpeechRecognitionLike | null = null;
  return {
    start(lang, on) {
      const rec = new ctor();
      rec.lang = lang === "es" ? localeFor("es") : localeFor("en", "us");
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        let transcript = "";
        for (let i = 0; i < event.results.length; i += 1) {
          transcript += event.results[i]?.[0]?.transcript ?? "";
        }
        on({ kind: "result", transcript: transcript.trim() });
      };
      rec.onerror = (event) => on({ kind: "error", code: event.error });
      rec.onend = () => {
        if (current === rec) current = null;
        on({ kind: "end" });
      };
      current = rec;
      try {
        rec.start();
      } catch {
        current = null;
        on({ kind: "error", code: "other" });
      }
    },
    stop() {
      current?.stop();
    },
  };
}

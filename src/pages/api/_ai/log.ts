import type { AnswerOrigin } from "../_birth/birth-answer";
import { redact } from "./redact";

export type LogSink = (line: string) => void;

export interface LogFields {
  endpoint: string;
  outcome: string;
  origin?: AnswerOrigin;
  model?: string;
  durationMs?: number;
  /** Decoded ciphertext length; only the sync endpoint sets it. */
  bytes?: number;
}

export const consoleSink: LogSink = (line) => console.info(line);

/** Writes one line with only the allowed fields, passed through redact. */
export function logLine(sink: LogSink = consoleSink, fields: LogFields, key: string): void {
  const safe: LogFields = {
    endpoint: fields.endpoint,
    outcome: fields.outcome,
    ...(fields.origin !== undefined ? { origin: fields.origin } : {}),
    ...(fields.model !== undefined ? { model: fields.model } : {}),
    ...(fields.durationMs !== undefined ? { durationMs: fields.durationMs } : {}),
    ...(fields.bytes !== undefined ? { bytes: fields.bytes } : {}),
  };
  sink(redact(JSON.stringify(safe), key));
}

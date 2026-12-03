import {
  SYNC_MAX_BODY_BYTES,
  SYNC_ROOM_CHARS,
  SyncEnvelopeSchema,
  decodedLength,
} from "../../../core/sync/envelope";
import type { Clock } from "../../../core/time/clock";
import { readCapped, respond, typedError } from "../_ai/http";
import { logLine, type LogSink } from "../_ai/log";
import { checkRateLimit } from "../_guard/rate-limiter";
import type { UsageStore } from "../_guard/usage-store";
import type { RoomStore } from "./room-store";

/** Sync requests allowed per IP per rolling hour (its own bucket, never the AI one). */
export const SYNC_IP_HOURLY_LIMIT = 360;

export const SYNC_ERROR_CODES = [
  "method_not_allowed",
  "sync_not_configured",
  "too_large",
  "invalid_input",
  "rate_limited",
  "sync_conflict",
  "sync_unavailable",
] as const;
export type SyncErrorCode = (typeof SYNC_ERROR_CODES)[number];

export interface SyncHandlerDeps {
  /** BLOB_READ_WRITE_TOKEN; empty means sync is off. Also the redaction key. */
  token: string;
  rooms: RoomStore | null;
  /** The sync bucket, separate from the AI Usage_Store. */
  usage: UsageStore;
  clock: Clock;
  log: LogSink;
  ip: string;
}

const MESSAGES: Record<SyncErrorCode, string> = {
  method_not_allowed: "Sync uses GET and POST.",
  sync_not_configured: "Live phone sync isn't switched on for this ClayOS.",
  too_large: "That sync message is too big.",
  invalid_input: "I couldn't read that sync message.",
  rate_limited: "Too many sync requests from here for now. Try again in a little while.",
  sync_conflict: "The other device has a newer copy. Pull, merge and try again.",
  sync_unavailable: "Sync storage isn't answering right now. Your data is safe on this device.",
};

const ROOM_QUERY = new RegExp(`^[A-Za-z0-9_-]{${SYNC_ROOM_CHARS}}$`);

export function readSyncToken(
  source: Record<string, string | undefined> = process.env,
): string {
  return source["BLOB_READ_WRITE_TOKEN"]?.trim() ?? "";
}

/** GET and POST /api/sync, with every dependency injected. Never decrypts. */
export async function handleSync(request: Request, deps: SyncHandlerDeps): Promise<Response> {
  const key = deps.token;
  const finish = (response: Response, outcome: string, bytes?: number): Response => {
    logLine(
      deps.log,
      { endpoint: "sync", outcome, ...(bytes !== undefined ? { bytes } : {}) },
      key,
    );
    return response;
  };
  const fail = (
    code: SyncErrorCode,
    status: number,
    headers: Record<string, string> = {},
  ): Response => typedError(code, MESSAGES[code], status, key, headers);

  const rooms = deps.rooms;
  if (!key || !rooms) return finish(fail("sync_not_configured", 503), "sync_not_configured");

  const method = request.method;
  if (method !== "GET" && method !== "POST") {
    return finish(fail("method_not_allowed", 405, { allow: "GET, POST" }), "method_not_allowed");
  }

  const now = deps.clock.now();
  const decision = checkRateLimit(deps.ip, now, deps.usage, SYNC_IP_HOURLY_LIMIT);
  if (!decision.allowed) {
    return finish(
      fail("rate_limited", 429, { "retry-after": String(decision.retryAfterSeconds) }),
      "rate_limited",
    );
  }
  deps.usage.recordIp(deps.ip, now);

  try {
    if (method === "GET") {
      const room = new URL(request.url).searchParams.get("room");
      if (room === null) return finish(respond({ configured: true }, 200, key), "configured");
      if (!ROOM_QUERY.test(room)) return finish(fail("invalid_input", 400), "invalid_input");
      const stored = await rooms.read(room);
      if (!stored) return finish(new Response(null, { status: 204, headers: { "cache-control": "no-store" } }), "empty");
      return finish(
        respond({ envelope: stored.envelope }, 200, key),
        "pulled",
        decodedLength(stored.envelope.ct) ?? 0,
      );
    }

    const bytes = await readCapped(request, SYNC_MAX_BODY_BYTES);
    if (bytes === null) return finish(fail("too_large", 413), "too_large");

    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return finish(fail("invalid_input", 400), "invalid_input");
    }
    const parsed = SyncEnvelopeSchema.safeParse(json);
    if (!parsed.success) return finish(fail("invalid_input", 400), "invalid_input");
    const envelope = parsed.data;
    const ctBytes = decodedLength(envelope.ct) ?? 0;

    const conflict = (storedVersion: number): Response =>
      respond(
        { code: "sync_conflict", message: MESSAGES.sync_conflict, storedVersion },
        409,
        key,
      );

    const current = await rooms.read(envelope.room);
    if (current && envelope.version <= current.envelope.version) {
      return finish(conflict(current.envelope.version), "sync_conflict", ctBytes);
    }
    const outcome = await rooms.write(
      envelope.room,
      envelope,
      current ? { ifMatch: current.etag } : { ifAbsent: true },
    );
    if (outcome === "conflict") {
      const fresh = await rooms.read(envelope.room);
      return finish(conflict(fresh?.envelope.version ?? current?.envelope.version ?? 0), "sync_conflict", ctBytes);
    }
    return finish(respond({ version: envelope.version }, 200, key), "stored", ctBytes);
  } catch {
    return finish(fail("sync_unavailable", 502), "sync_unavailable");
  }
}

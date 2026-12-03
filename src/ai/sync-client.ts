import { SyncEnvelopeSchema, type SyncEnvelope } from "../core/sync";

/**
 * Browser-side transport over `GET`/`POST /api/sync` (Requirements 14.5, 15.3, 16.4).
 * It only ever sends Sync_Envelopes (ciphertext), and maps every failure to a typed
 * result instead of throwing, so the engine can keep local data and show a status.
 */

export type TransportFailure = "offline" | "server" | "rate-limited";

export type PullResult =
  | { kind: "ok"; envelope: SyncEnvelope }
  | { kind: "empty" }
  | { kind: "failed"; reason: TransportFailure };

export type PushResult =
  | { kind: "ok"; version: number }
  | { kind: "conflict"; storedVersion: number }
  | { kind: "failed"; reason: TransportFailure };

export interface SyncTransport {
  get(room: string): Promise<PullResult>;
  post(envelope: SyncEnvelope): Promise<PushResult>;
}

function failureFor(status: number): TransportFailure {
  return status === 429 ? "rate-limited" : "server";
}

async function json(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export function createSyncTransport(fetchImpl: typeof fetch = fetch): SyncTransport {
  return {
    async get(room) {
      let response: Response;
      try {
        response = await fetchImpl(`/api/sync?room=${encodeURIComponent(room)}`, {
          headers: { accept: "application/json" },
          cache: "no-store",
        });
      } catch {
        return { kind: "failed", reason: "offline" };
      }
      if (response.status === 204) return { kind: "empty" };
      if (response.status !== 200) return { kind: "failed", reason: failureFor(response.status) };
      const body = (await json(response)) as { envelope?: unknown } | null;
      const parsed = SyncEnvelopeSchema.safeParse(body?.envelope);
      return parsed.success ? { kind: "ok", envelope: parsed.data } : { kind: "failed", reason: "server" };
    },

    async post(envelope) {
      let response: Response;
      try {
        response = await fetchImpl("/api/sync", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(envelope),
        });
      } catch {
        return { kind: "failed", reason: "offline" };
      }
      const body = (await json(response)) as { version?: unknown; storedVersion?: unknown } | null;
      if (response.status === 200) {
        return typeof body?.version === "number"
          ? { kind: "ok", version: body.version }
          : { kind: "failed", reason: "server" };
      }
      if (response.status === 409) {
        const stored = body?.storedVersion;
        return typeof stored === "number" && Number.isInteger(stored) && stored >= 0
          ? { kind: "conflict", storedVersion: stored }
          : { kind: "failed", reason: "server" };
      }
      return { kind: "failed", reason: failureFor(response.status) };
    },
  };
}

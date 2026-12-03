import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SYNC_CT_MAX_BYTES, SyncEnvelopeSchema, type SyncEnvelope } from "../../../core/sync/envelope";
import { fixedClock } from "../../../core/time/clock";
import { InMemoryUsageStore } from "../_guard/usage-store";
import { handleSync, type SyncErrorCode } from "./handle-sync";
import { createMemoryRoomStore } from "./room-store";

const TOKEN = "tok-secret-Zq81xV";
const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64url");
const bytesOf = (min: number, max: number) => fc.uint8Array({ minLength: min, maxLength: max });

const envelopeArb: fc.Arbitrary<SyncEnvelope> = fc.record({
  v: fc.constant(1 as const),
  alg: fc.constant("A256GCM" as const),
  room: bytesOf(16, 16).map(b64),
  iv: bytesOf(12, 12).map(b64),
  ct: bytesOf(16, 200).map(b64),
  version: fc.integer({ min: 1, max: 20 }),
});

type Json = Record<string, unknown>;

const mutationArb = (base: SyncEnvelope): fc.Arbitrary<Json> =>
  fc.oneof(
    fc.constant<Json>({ ...base, v: 2 }),
    fc.constant<Json>({ ...base, alg: "A128GCM" }),
    fc.constant<Json>({ ...base, room: base.room.slice(1) }),
    fc.constant<Json>({ ...base, room: `${base.room}A` }),
    fc.constant<Json>({ ...base, room: `${base.room.slice(1)}+` }),
    fc.constant<Json>({ ...base, iv: `${base.iv}=` }),
    bytesOf(0, 11).map((b): Json => ({ ...base, iv: b64(b) })),
    bytesOf(13, 20).map((b): Json => ({ ...base, iv: b64(b) })),
    bytesOf(0, 15).map((b): Json => ({ ...base, ct: b64(b) })),
    fc.constant<Json>({ ...base, ct: `${base.ct}$` }),
    fc.constantFrom<unknown>(0, -1, 1.5, "3", null, 1e21).map((version): Json => ({ ...base, version })),
    fc.string({ minLength: 1, maxLength: 6 }).map((k): Json => ({ ...base, [`x${k}`]: 1 })),
    fc.constantFrom("v", "alg", "room", "iv", "ct", "version").map((k): Json => {
      const copy: Json = { ...base };
      delete copy[k];
      return copy;
    }),
  );

const tooBigCt = b64(new Uint8Array(SYNC_CT_MAX_BYTES + 1));

const bodyArb = (priors: readonly SyncEnvelope[]): fc.Arbitrary<Uint8Array> => {
  const enc = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
  const base = fc
    .tuple(envelopeArb, fc.option(fc.nat(Math.max(priors.length - 1, 0)), { nil: undefined }))
    .map(([e, i]) => (i !== undefined && priors[i] ? { ...e, room: priors[i].room } : e));
  return fc.oneof(
    { weight: 4, arbitrary: base.map(enc) },
    { weight: 6, arbitrary: base.chain(mutationArb).map(enc) },
    { weight: 1, arbitrary: base.map((e) => enc({ ...e, ct: tooBigCt })) },
    { weight: 2, arbitrary: fc.jsonValue().map(enc) },
    { weight: 2, arbitrary: fc.uint8Array({ maxLength: 300 }) },
  );
};

const scenarioArb = fc
  .array(envelopeArb, { maxLength: 4 })
  .chain((priors) => fc.tuple(fc.constant(priors), bodyArb(priors)));

const ALLOWED = new Set<SyncErrorCode>(["invalid_input", "too_large", "sync_conflict"]);

describe("handleSync property", () => {
  // Feature: clayos-extras, Property 4: The relay stores nothing but strict AES-GCM envelopes
  it("stores only strict envelopes with a greater version, and rejects the rest untouched", async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ([priors, body]) => {
        const rooms = createMemoryRoomStore();
        for (const p of priors) await rooms.write(p.room, p, { ifAbsent: true });
        const before = rooms.snapshot();

        const response = await handleSync(
          new Request("http://localhost/api/sync", { method: "POST", body: body as BodyInit }),
          {
            token: TOKEN,
            rooms,
            usage: new InMemoryUsageStore(),
            clock: fixedClock(new Date("2026-11-30T12:00:00Z")),
            log: () => undefined,
            ip: "203.0.113.7",
          },
        );
        const text = await response.text();
        const after = rooms.snapshot();

        let parsed: SyncEnvelope | null = null;
        try {
          const json: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
          const r = SyncEnvelopeSchema.safeParse(json);
          if (r.success) parsed = r.data;
        } catch {
          parsed = null;
        }
        const stored = parsed ? before.get(parsed.room) : undefined;
        const shouldStore = parsed !== null && (!stored || parsed.version > stored.envelope.version);

        if (shouldStore && parsed) {
          expect(response.status).toBe(200);
          expect(after.get(parsed.room)?.envelope).toEqual(parsed);
          for (const [room, value] of before) {
            if (room !== parsed.room) expect(after.get(room)).toEqual(value);
          }
        } else {
          expect(after).toEqual(before);
          const payload = JSON.parse(text) as { code?: SyncErrorCode };
          expect(ALLOWED.has(payload.code as SyncErrorCode)).toBe(true);
          expect(text).not.toContain(TOKEN);
          expect(text).not.toMatch(/\bat\s+\S+\s*\(|stack|\.ts:\d+/i);
        }
      }),
      { numRuns: 200 },
    );
  });
});

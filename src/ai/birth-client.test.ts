import type { BornAnswer } from "../pages/api/_birth/birth-answer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixedClock } from "../core/time/clock";
import type { CollectionSchema } from "../core/store";
import { FIXTURE_CACHE } from "../pages/api/_birth/testing/fixture-cache";
import { createBirthClient } from "./birth-client";

const NOW = new Date("2026-02-03T10:00:00.000Z");
const SPENDING = FIXTURE_CACHE[1]!;
const BORN = FIXTURE_CACHE[0]!.answer;

const COLLECTIONS: CollectionSchema[] = [
  { name: "apps", fields: ["id"] },
  { name: "unborn", fields: ["id"] },
  { name: "expenses", fields: ["amount", "note"] },
] as unknown as CollectionSchema[];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function make(fetchImpl: typeof fetch) {
  return createBirthClient({
    fetch: fetchImpl,
    clock: fixedClock(NOW),
    bundled: { responses: FIXTURE_CACHE },
  });
}

function input(text: string, installedIds: string[] = []) {
  return {
    text,
    source: "typed" as const,
    profileId: "demo",
    collections: COLLECTIONS,
    installedIds,
  };
}

describe("birth client", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("posts the text, the profile id and the schema without internal collections", async () => {
    const fetchMock = vi.fn(async () => json(BORN));
    await make(fetchMock as unknown as typeof fetch).requestBirth(input("a 7-minute workout"));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/birth");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body as string);
    expect(body.text).toBe("a 7-minute workout");
    expect(body.profileId).toBe("demo");
    expect(body.collections.map((c: { name: string }) => c.name)).toEqual(["expenses"]);
  });

  it("aborts after 50 seconds and, for a non-demo request, stays failed", async () => {
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const pending = make(fetchMock as unknown as typeof fetch).requestBirth(input("a garden planner for my cat"));
    await vi.advanceTimersByTimeAsync(49_999);
    const signal = (fetchMock.mock.calls[0]![1] as RequestInit).signal!;
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
    await expect(pending).resolves.toEqual({ kind: "failed" });
  });

  it("treats an answer that passes neither schema as a failed call", async () => {
    const fetchMock = vi.fn(async () => json({ hello: "world" }));
    const result = await make(fetchMock as unknown as typeof fetch).requestBirth(input("a garden planner for my cat"));
    expect(result).toEqual({ kind: "failed" });
  });

  it("answers a demo request from the bundled entry, stamped with the Clock, on a 503", async () => {
    const fetchMock = vi.fn(async () => json({ code: "cache_only", message: "Resting." }, 503));
    const result = await make(fetchMock as unknown as typeof fetch).requestBirth(input("Track what I spend."));
    expect(result).toMatchObject({ classification: "buildable", origin: "cache" });
    if (!("genome" in result)) throw new Error("expected a genome");
    expect(result.genome.born).toBe(NOW.toISOString());
    expect(result.genome.request).toBe("Track what I spend.");
    expect(result.genome.id).toBe((SPENDING.answer as BornAnswer).genome.id);
  });

  it("stays failed for a non-demo request after a failed call", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    const result = await make(fetchMock as unknown as typeof fetch).requestBirth(input("a garden planner for my cat"));
    expect(result).toEqual({ kind: "failed" });
  });

  it("returns the Typed_Error the server sent for a non-demo request", async () => {
    const error = { code: "daily_cap_reached", message: "Enough for today." };
    const fetchMock = vi.fn(async () => json(error, 429));
    const result = await make(fetchMock as unknown as typeof fetch).requestBirth(input("a garden planner for my cat"));
    expect(result).toEqual(error);
  });

  it("gives the lowest free species number when the id is installed", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    const client = make(fetchMock as unknown as typeof fetch);

    const second = await client.requestBirth(input("Track what I spend", ["spending-v1"]));
    if (!("genome" in second)) throw new Error("expected a genome");
    expect(second.genome.id).toBe("spending-2-v1");
    expect(second.genome.species).toBe("spending-2");

    const third = await client.requestBirth(input("Track what I spend", ["spending-v1", "spending-2-v1"]));
    if (!("genome" in third)) throw new Error("expected a genome");
    expect(third.genome.id).toBe("spending-3-v1");
  });
  it("returns a bundled Not_Yet_Answer as it is when the network fails", async () => {
    const notYet = {
      classification: "not yet" as const,
      explanation: "I can't grow that one yet.",
      needs: "a drawing piece",
      closest: "a checklist",
      origin: "model" as const,
    };
    const client = createBirthClient({
      fetch: (async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
      clock: fixedClock(NOW),
      bundled: {
        responses: [
          { requests: ["Let me sketch"], answer: notYet, recordedWith: "m", recordedAt: "2026-01-01T00:00:00.000Z" },
        ],
      },
    });
    expect(await client.requestBirth(input("Let me sketch"))).toEqual({ ...notYet, origin: "cache" });
  });
});

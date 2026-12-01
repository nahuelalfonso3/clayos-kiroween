import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_VISUAL_GENOME } from "../core/visual/default";
import type { VisualGenome } from "../core/visual/schema";
import { FIXTURE_VISUAL_CACHE } from "../pages/api/_visual/testing/fixture-visual-cache";
import { VISUAL_DEMO_REQUEST } from "../pages/api/_visual/visual-cache";
import { createVisualClient, VISUAL_TIMEOUT_MS } from "./visual-client";

// Requirements 9.10, 10.2, 10.3.

const TAKEN: ReadonlySet<string> = new Set(["visual-arcilla-viva", "visual-dusk", "visual-library"]);
const OTHER_REQUEST = "make it neon";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function make(fetchImpl: typeof fetch) {
  return createVisualClient({
    fetch: fetchImpl,
    bundled: { visuals: FIXTURE_VISUAL_CACHE },
    takenIds: () => TAKEN,
  });
}

function input(request: string, current: VisualGenome = DEFAULT_VISUAL_GENOME) {
  return { profileId: "demo", current, request };
}

const UNAVAILABLE = { code: "cache_only", message: "Resting." };

describe("visual client", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("posts exactly profileId, genome and the trimmed request", async () => {
    const fetchMock = vi.fn(async () => json({ kind: "none" }));
    await make(fetchMock as unknown as typeof fetch).requestVisual(input(`  ${OTHER_REQUEST}  `));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/visual");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body as string);
    expect(Object.keys(body).sort()).toEqual(["genome", "profileId", "request"]);
    expect(body.profileId).toBe("demo");
    expect(body.genome.id).toBe(DEFAULT_VISUAL_GENOME.id);
    expect(body.request).toBe(OTHER_REQUEST);
  });

  it("aborts after 50 seconds and, for another text, stays failed", async () => {
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    expect(VISUAL_TIMEOUT_MS).toBe(50_000);
    const pending = make(fetchMock as unknown as typeof fetch).requestVisual(input(OTHER_REQUEST));
    await vi.advanceTimersByTimeAsync(49_999);
    const signal = (fetchMock.mock.calls[0]![1] as RequestInit).signal!;
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
    await expect(pending).resolves.toEqual({ kind: "failed" });
  });

  it("treats an answer that passes neither schema as a failed call", async () => {
    const fetchMock = vi.fn(async () => json({ hello: "world" }));
    const result = await make(fetchMock as unknown as typeof fetch).requestVisual(input(OTHER_REQUEST));
    expect(result).toEqual({ kind: "failed" });
  });

  it("answers the demo text from the bundled entry as mutated on a 503", async () => {
    const fetchMock = vi.fn(async () => json(UNAVAILABLE, 503));
    const result = await make(fetchMock as unknown as typeof fetch).requestVisual(input(VISUAL_DEMO_REQUEST));
    if (!("kind" in result) || result.kind !== "mutated") throw new Error("expected mutated");
    expect(result.origin).toBe("cache");
    expect(result.candidate.parents).toEqual([DEFAULT_VISUAL_GENOME.id]);
    expect(result.candidate.name).toBe("Library at night");
  });

  it("answers the demo text as rejected with locked when colors.ground is locked", async () => {
    const genome = structuredClone(DEFAULT_VISUAL_GENOME) as VisualGenome;
    genome.locked = [...genome.locked, "colors.ground"];
    const fetchMock = vi.fn(async () => json(UNAVAILABLE, 503));
    const result = await make(fetchMock as unknown as typeof fetch).requestVisual(
      input(VISUAL_DEMO_REQUEST, genome),
    );
    if (!("kind" in result) || result.kind !== "rejected") throw new Error("expected rejected");
    expect(result.reason.kind).toBe("locked");
  });

  it("answers the demo text from the bundled entry when the call itself fails", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    const result = await make(fetchMock as unknown as typeof fetch).requestVisual(input(VISUAL_DEMO_REQUEST));
    expect("kind" in result && result.kind).toBe("mutated");
  });

  it("keeps a failed call on another text failed", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    const result = await make(fetchMock as unknown as typeof fetch).requestVisual(input(OTHER_REQUEST));
    expect(result).toEqual({ kind: "failed" });
  });

  it("returns a Typed_Error as is when no bundled entry matches", async () => {
    const fetchMock = vi.fn(async () => json(UNAVAILABLE, 503));
    const result = await make(fetchMock as unknown as typeof fetch).requestVisual(input(OTHER_REQUEST));
    expect(result).toEqual(UNAVAILABLE);
  });
});

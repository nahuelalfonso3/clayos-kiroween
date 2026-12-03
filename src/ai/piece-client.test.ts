import { describe, expect, it, vi } from "vitest";
import type { PieceCacheEntry } from "../core/pieces";
import { PASSING_PIECE } from "../core/pieces/testing";
import type { CollectionSchema } from "../core/store";
import { BUNDLED_PIECES, PIECE_DEMO_READY } from "./bundled-cache";
import { createPieceClient } from "./piece-client";

// Example tests for the piece client (Requirements 11.2, 12.4). No network: `fetch` is a stub.

const HIT: PieceCacheEntry = {
  requests: ["A sketch pad I can draw on with my finger"],
  piece: { ...PASSING_PIECE, recordedWith: "m", recordedAt: "2026-01-01T00:00:00.000Z" },
};
const COLLECTIONS: CollectionSchema[] = [{ name: "sketch-pad", fields: ["value", "at"], systemSource: false }];
const input = (text: string) => ({ text, needs: "A canvas", profileId: "demo", collections: COLLECTIONS });
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

describe("piece client", () => {
  it("answers a bundled hit from the cache and makes no fetch", async () => {
    const fetchMock = vi.fn();
    const client = createPieceClient({ fetch: fetchMock as unknown as typeof fetch, bundled: { pieces: [HIT] } });
    const result = await client.requestPiece(input("a sketch pad i can draw on with my finger"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ origin: "cache", piece: { id: PASSING_PIECE.id, html: PASSING_PIECE.html } });
  });

  it("posts a miss to /api/piece and returns the answer", async () => {
    const answer = { piece: PASSING_PIECE, origin: "model" };
    const fetchMock = vi.fn(async () => json(answer));
    const client = createPieceClient({ fetch: fetchMock as unknown as typeof fetch, bundled: { pieces: [HIT] } });
    const result = await client.requestPiece(input("a habit wheel"));
    expect(result).toEqual(answer);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/piece");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      profileId: "demo",
      text: "a habit wheel",
      needs: "A canvas",
      collections: COLLECTIONS,
    });
  });

  it("returns a typed error body as it is", async () => {
    const error = { code: "daily_cap_reached", message: "That's all for today." };
    const client = createPieceClient({ fetch: (async () => json(error, 429)) as typeof fetch, bundled: { pieces: [] } });
    expect(await client.requestPiece(input("a habit wheel"))).toEqual(error);
  });

  it("returns failed when the network fails", async () => {
    const client = createPieceClient({
      fetch: (async () => {
        throw new Error("offline");
      }) as typeof fetch,
      bundled: { pieces: [] },
    });
    expect(await client.requestPiece(input("a habit wheel"))).toEqual({ kind: "failed" });
  });
});

describe("bundled piece cache", () => {
  it("PIECE_DEMO_READY is true only when a recorded piece exists", () => {
    // No Piece is recorded in the repository until `npm run record-cache -- --only=pieces` runs.
    if (BUNDLED_PIECES.length === 0) expect(PIECE_DEMO_READY).toBe(false);
    else expect(typeof PIECE_DEMO_READY).toBe("boolean");
  });
});

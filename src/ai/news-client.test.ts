import { describe, expect, it, vi } from "vitest";
import { fetchNews } from "./news-client";

const ANSWER = {
  stories: [
    {
      id: "hn-1",
      title: "A fixture story",
      summary: "10 points · 2 comments",
      source: "example.com",
      url: "https://example.com/a",
    },
  ],
  fetchedAt: "2026-02-03T10:00:00.000Z",
  source: "live",
};

describe("news client", () => {
  it("returns a valid answer from /api/news", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(ANSWER), { status: 200 }));
    await expect(fetchNews(fetchMock as unknown as typeof fetch)).resolves.toEqual(ANSWER);
    expect(fetchMock).toHaveBeenCalledWith("/api/news");
  });

  it("returns null on a non-200 status", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 503 }));
    await expect(fetchNews(fetchMock as unknown as typeof fetch)).resolves.toBeNull();
  });

  it("returns null when the body is not a valid answer", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ stories: "no" }), { status: 200 }));
    await expect(fetchNews(fetchMock as unknown as typeof fetch)).resolves.toBeNull();
  });

  it("returns null when the call throws", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(fetchNews(fetchMock as unknown as typeof fetch)).resolves.toBeNull();
  });
});

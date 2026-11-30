import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NewsSnapshotSchema } from "../src/pages/api/_news/news-schema";
import { main } from "./capture-news-snapshot";

// Example tests for `npm run capture-news` (Requirements 15.5, 16.4, 20.2).
// A fake fetch and a temp output file: no network, no src/demo/cache.

const NOW = new Date("2026-02-03T10:00:00.000Z");
const SENTINEL = '{"sentinel":true}\n';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/** A fake Hacker News: `count` live stories with ids 1..count. */
function fakeFetch(count: number, topStatus = 200): typeof fetch {
  const ids = Array.from({ length: count }, (_, i) => i + 1);
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/topstories.json")) return topStatus === 200 ? json(ids) : json({}, topStatus);
    const id = Number(/item\/(\d+)\.json/.exec(url)?.[1]);
    return json({ id, type: "story", title: `Story ${id}`, url: `https://example.com/${id}`, score: id, descendants: 2 });
  }) as typeof fetch;
}

let dir: string;
let outFile: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "capture-news-"));
  outFile = join(dir, "news-snapshot.json");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function run(fetchFn: typeof fetch) {
  const lines: string[] = [];
  const promise = main({
    fetch: fetchFn,
    now: () => NOW,
    outFile,
    log: (line) => lines.push(line),
  });
  return { promise, lines };
}

describe("capture-news-snapshot main", () => {
  it("writes a schema-valid snapshot from fake items", async () => {
    const { promise } = run(fakeFetch(12));
    expect(await promise).toBe(0);
    const snapshot = NewsSnapshotSchema.parse(JSON.parse(await readFile(outFile, "utf8")));
    expect(snapshot.fetchedAt).toBe(NOW.toISOString());
    expect(snapshot.stories).toHaveLength(7);
    expect(snapshot.stories[0]?.title).toBe("Story 1");
  });

  it("leaves the existing file untouched when the fetch fails", async () => {
    await writeFile(outFile, SENTINEL, "utf8");
    const { promise, lines } = run(fakeFetch(12, 503));
    expect(await promise).toBe(1);
    expect(await readFile(outFile, "utf8")).toBe(SENTINEL);
    expect(lines.join("\n")).toContain("untouched");
  });

  it("leaves the existing file untouched when fewer than 7 stories come back", async () => {
    await writeFile(outFile, SENTINEL, "utf8");
    const { promise } = run(fakeFetch(3));
    expect(await promise).toBe(1);
    expect(await readFile(outFile, "utf8")).toBe(SENTINEL);
    expect(await readdir(dir)).toEqual(["news-snapshot.json"]);
  });
});

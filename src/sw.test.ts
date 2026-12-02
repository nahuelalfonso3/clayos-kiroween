import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";

type Handler = (event: any) => void;

function makeWorker(files: string[], preCaches: Record<string, string[]> = {}) {
  const source = readFileSync(new URL("./sw.ts", import.meta.url), "utf8")
    .replace("__CLAYOS_SHELL_CACHE__", "clayos-shell-new")
    .replace("/* __CLAYOS_APP_SHELL__ */", files.map((f) => JSON.stringify(f)).join(","));
  const js = transformSync(source, { loader: "ts" }).code;

  const store = new Map<string, Map<string, Response>>(
    Object.entries(preCaches).map(([n, urls]) => [n, new Map(urls.map((u) => [u, new Response("old")]))]),
  );
  const fetched: string[] = [];
  const handlers: Record<string, Handler> = {};
  let online = true;
  const keyOf = (r: string | Request) => {
    const u = typeof r === "string" ? r : r.url;
    return u.startsWith("http") ? new URL(u).pathname : u;
  };
  const cachesFake = {
    async open(name: string) {
      if (!store.has(name)) store.set(name, new Map());
      const c = store.get(name)!;
      return { addAll: async (urls: string[]) => urls.forEach((u) => c.set(u, new Response("shell " + u))) };
    },
    keys: async () => [...store.keys()],
    delete: async (n: string) => store.delete(n),
    async match(r: string | Request) {
      for (const c of store.values()) {
        const hit = c.get(keyOf(r));
        if (hit) return hit.clone();
      }
      return undefined;
    },
  };
  const fetchFake = async (r: Request) => {
    fetched.push(new URL(r.url).pathname + (new URL(r.url).origin === "https://clay.test" ? "" : "@other"));
    if (!online) throw new TypeError("offline");
    return new Response("net");
  };
  const self = {
    location: { origin: "https://clay.test" },
    addEventListener: (t: string, h: Handler) => (handlers[t] = h),
  };
  new Function("self", "caches", "fetch", js)(self, cachesFake, fetchFake);

  const lifecycle = async (type: string) => {
    let p: Promise<unknown> = Promise.resolve();
    handlers[type]({ waitUntil: (x: Promise<unknown>) => (p = x) });
    await p;
  };
  const request = async (path: string, mode = "no-cors", origin = "https://clay.test") => {
    let answer: Promise<Response> | undefined;
    handlers.fetch({
      request: { url: origin + path, method: "GET", mode },
      respondWith: (p: Promise<Response>) => (answer = p),
    });
    return answer ? (await answer).text() : undefined;
  };
  return { store, fetched, lifecycle, request, setOnline: (v: boolean) => (online = v) };
}

describe("service worker", () => {
  it("install caches every listed file", async () => {
    const w = makeWorker(["/", "/os", "/_astro/a.js"]);
    await w.lifecycle("install");
    expect([...w.store.get("clayos-shell-new")!.keys()]).toEqual(["/", "/os", "/_astro/a.js"]);
  });

  it("activate deletes old clayos caches and keeps others", async () => {
    const w = makeWorker([], { "clayos-shell-old": ["/"], "clayos-shell-new": ["/"], other: ["/"] });
    await w.lifecycle("activate");
    expect([...w.store.keys()].sort()).toEqual(["clayos-shell-new", "other"]);
  });

  it("answers a failing navigation to /os from the cache", async () => {
    const w = makeWorker(["/os"]);
    await w.lifecycle("install");
    w.setOnline(false);
    expect(await w.request("/os", "navigate")).toBe("shell /os");
  });

  it("serves App_Shell files cache-first, and fetches missing ones", async () => {
    const w = makeWorker(["/_astro/a.js", "/_astro/b.js"]);
    await w.lifecycle("install");
    expect(await w.request("/_astro/a.js")).toBe("shell /_astro/a.js");
    expect(w.fetched).toEqual([]);
    w.store.get("clayos-shell-new")!.delete("/_astro/b.js");
    expect(await w.request("/_astro/b.js")).toBe("net");
    expect(w.fetched).toEqual(["/_astro/b.js"]);
  });

  it("leaves /api/ and cross-origin requests to the browser", async () => {
    const w = makeWorker(["/os"]);
    await w.lifecycle("install");
    expect(await w.request("/api/health")).toBeUndefined();
    expect(await w.request("/_astro/a.js", "no-cors", "https://evil.test")).toBeUndefined();
    expect(w.fetched).toEqual([]);
    expect([...w.store.get("clayos-shell-new")!.keys()]).not.toContain("/api/health");
  });
  it("navigates network-first when online, and tolerates a trailing slash offline", async () => {
    const w = makeWorker(["/os"]);
    await w.lifecycle("install");
    expect(await w.request("/os", "navigate")).toBe("net");
    w.setOnline(false);
    expect(await w.request("/os/", "navigate")).toBe("shell /os");
  });
  it("never fetches a cross-origin navigation", async () => {
    const w = makeWorker(["/os"]);
    await w.lifecycle("install");
    expect(await w.request("/os", "navigate", "https://evil.test")).toBeUndefined();
    expect(w.fetched).toEqual([]);
  });
});

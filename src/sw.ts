// ClayOS Service_Worker. Hand-written, imports nothing, compiled to the site root as sw.js.
// The build integration replaces the two placeholders below (see scripts/pwa-integration.ts).
(() => {
  const SHELL_CACHE = "__CLAYOS_SHELL_CACHE__"; // replaced at build with `clayos-shell-<hash>`
  const APP_SHELL: string[] = [/* __CLAYOS_APP_SHELL__ */]; // replaced at build with the emitted file list
  const CACHE_PREFIX = "clayos-";
  const PAGES = ["/", "/os"];

  // Minimal worker typings, so this file needs no lib or import.
  interface Evt {
    request: Request;
    waitUntil(p: Promise<unknown>): void;
    respondWith(p: Promise<Response>): void;
  }
  const sw = self as unknown as {
    location: { origin: string };
    addEventListener(type: string, listener: (event: Evt) => void): void;
    skipWaiting?: () => Promise<void>;
    clients?: { claim(): Promise<void> };
  };

  sw.addEventListener("install", (event) => {
    event.waitUntil(
      caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL)).then(() => sw.skipWaiting?.()),
    );
  });

  sw.addEventListener("activate", (event) => {
    event.waitUntil(
      caches
        .keys()
        .then((names) =>
          Promise.all(
            names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== SHELL_CACHE).map((n) => caches.delete(n)),
          ),
        )
        .then(() => sw.clients?.claim()),
    );
  });

  sw.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    // Other origins and the API are left to the browser: never requested or stored by the worker.
    if (url.origin !== sw.location.origin) return;
    if (url.pathname.startsWith("/api/")) return;

    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
    if (request.mode === "navigate" && PAGES.includes(path)) {
      event.respondWith(
        fetch(request).catch(() =>
          caches.match(path).then((cached) => cached ?? Response.error()),
        ),
      );
      return;
    }
    if (APP_SHELL.includes(url.pathname)) {
      event.respondWith(caches.match(request).then((cached) => cached ?? fetch(request)));
    }
  });
})();

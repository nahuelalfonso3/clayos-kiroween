import type { APIRoute } from "astro";
import { systemClock } from "../../core/time/clock";
import { handleNews } from "./_news/handle-news";
import { createNewsStore } from "./_news/news-cache";
import { NEWS_SNAPSHOT } from "./_news/snapshot-file";

export const prerender = false;

/** One in-instance copy, shared by every request this instance serves. */
const store = createNewsStore();

export const GET: APIRoute = ({ request }) =>
  handleNews(request, {
    clock: systemClock,
    fetch: (input, init) => fetch(input, init),
    store,
    snapshot: NEWS_SNAPSHOT,
  });

export const ALL: APIRoute = ({ request }) =>
  handleNews(request, {
    clock: systemClock,
    fetch: (input, init) => fetch(input, init),
    store,
    snapshot: NEWS_SNAPSHOT,
  });

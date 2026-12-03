import type { APIRoute } from "astro";
import { systemClock } from "../../core/time/clock";
import { createAnthropicAdapter } from "./_ai/anthropic-adapter";
import { consoleSink } from "./_ai/log";
import { readServerEnv } from "./_ai/server-env";
import { instanceUsage } from "./_guard/instance";
import { PIECE_CACHE_ENTRIES } from "./_piece/cache-files";
import { handlePiece } from "./_piece/handle-piece";

export const prerender = false;

export const POST: APIRoute = ({ request, clientAddress }) => {
  const env = readServerEnv();
  let ip = "unknown";
  try {
    ip = clientAddress || ip;
  } catch {
    // No client address available (for example under a local preview): share one bucket.
  }
  return handlePiece(request, {
    env,
    clock: systemClock,
    usage: instanceUsage,
    ai: createAnthropicAdapter({ env }),
    cache: PIECE_CACHE_ENTRIES,
    log: consoleSink,
    ip,
  });
};

export const ALL: APIRoute = () =>
  new Response(
    JSON.stringify({ code: "method_not_allowed", message: "Pieces are requested with POST." }),
    {
      status: 405,
      headers: { "content-type": "application/json; charset=utf-8", allow: "POST" },
    },
  );

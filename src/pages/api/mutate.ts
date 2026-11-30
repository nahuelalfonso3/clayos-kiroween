import type { APIRoute } from "astro";
import { systemClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import { createAnthropicAdapter } from "./_ai/anthropic-adapter";
import { consoleSink } from "./_ai/log";
import { readServerEnv } from "./_ai/server-env";
import { instanceUsage } from "./_guard/instance";
import { MUTATION_CACHE_ENTRIES } from "./_mutate/cache-files";
import { handleMutate } from "./_mutate/handle-mutate";

export const prerender = false;

export const POST: APIRoute = ({ request, clientAddress }) => {
  const env = readServerEnv();
  const clock = systemClock;
  let ip = "unknown";
  try {
    ip = clientAddress || ip;
  } catch {
    // No client address available (for example under a local preview): share one bucket.
  }
  return handleMutate(request, {
    env,
    clock,
    random: createRandom(clock.now().getTime()),
    usage: instanceUsage,
    ai: createAnthropicAdapter({ env }),
    cache: MUTATION_CACHE_ENTRIES,
    log: consoleSink,
    ip,
  });
};

export const ALL: APIRoute = () =>
  new Response(
    JSON.stringify({ code: "method_not_allowed", message: "Mutations are requested with POST." }),
    {
      status: 405,
      headers: { "content-type": "application/json; charset=utf-8", allow: "POST" },
    },
  );

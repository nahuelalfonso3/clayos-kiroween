import Anthropic from "@anthropic-ai/sdk";
import type { APIRoute } from "astro";
import { systemClock } from "../../core/time/clock";
import { readServerEnv } from "./_ai/server-env";
import { instanceUsage } from "./_guard/instance";
import {
  handleHealth,
  ReachabilityCache,
  type ModelLookup,
} from "./_health/handle-health";

export const prerender = false;

/** The 60-second reachability results of this server instance. */
const reachability = new ReachabilityCache();

export const GET: APIRoute = ({ request }) => {
  const env = readServerEnv();
  const lookup: ModelLookup = async (model) => {
    const client = new Anthropic({ apiKey: env.apiKey, maxRetries: 0, timeout: 8_000 });
    await client.models.retrieve(model);
    return true;
  };
  return handleHealth(request, {
    env,
    clock: systemClock,
    usage: instanceUsage,
    lookup,
    reachability,
  });
};

export const ALL: APIRoute = ({ request }) =>
  handleHealth(request, {
    env: readServerEnv(),
    clock: systemClock,
    usage: instanceUsage,
    lookup: () => Promise.resolve(false),
    reachability,
  });

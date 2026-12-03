import { lookupPieceCache, type PieceCache } from "../../../core/pieces";
import type { Clock } from "../../../core/time/clock";
import type { AiProvider } from "../_ai/ai-provider";
import { readCapped, respond, typedError } from "../_ai/http";
import { logLine, type LogSink } from "../_ai/log";
import type { ServerEnv } from "../_ai/server-env";
import { checkModelBound } from "../_guard/spend-guard";
import type { UsageStore } from "../_guard/usage-store";
import {
  PieceAnswerSchema,
  type PieceAnswer,
  type PieceErrorCode,
} from "./piece-answer";
import { runPiece } from "./piece-pipeline";
import { PIECE_MAX_BODY_BYTES, PieceRequestSchema } from "./piece-request";
import { PIECE_FIXED_PROMPT } from "./piece-prompt";

export interface PieceHandlerDeps {
  env: ServerEnv;
  clock: Clock;
  usage: UsageStore;
  ai: AiProvider;
  cache: PieceCache;
  log: LogSink;
  /** The caller's address, used only for the rate limit. */
  ip: string;
  fixedPrompt?: string;
}

const MESSAGES: Record<PieceErrorCode, string> = {
  method_not_allowed: "Pieces are requested with POST.",
  too_large: "That request is too big. Try a shorter one.",
  invalid_input: "I couldn't read that request. Try asking again in a sentence.",
  rate_limited: "Too many pieces from here for now. Try again in a little while.",
  daily_cap_reached: "That's today's new pieces for this profile. The pieces you already have keep working.",
  cache_only: "I'm resting my model for now. The pieces I already know still grow.",
  piece_rejected: "I couldn't grow a safe piece for that one this time. Your idea is kept.",
  model_unavailable: "My model isn't answering right now. Your idea is kept; try again later.",
};

const STATUS: Partial<Record<PieceErrorCode, number>> = {
  piece_rejected: 502,
  model_unavailable: 502,
};

function pieceError(code: PieceErrorCode, status: number, key: string, headers: Record<string, string> = {}): Response {
  return typedError(code, MESSAGES[code], status, key, headers);
}

/**
 * POST /api/piece, with every dependency injected. Fixed order: method, size cap, strict
 * parse, Piece_Cache (any profile), guards, Cache_Only_Mode, usage, then the model.
 */
export async function handlePiece(request: Request, deps: PieceHandlerDeps): Promise<Response> {
  const key = deps.env.apiKey;
  const startedAt = deps.clock.now().getTime();
  const finish = (response: Response, outcome: string, extra: { origin?: PieceAnswer["origin"] } = {}): Response => {
    logLine(
      deps.log,
      {
        endpoint: "piece",
        outcome,
        ...extra,
        durationMs: Math.max(0, deps.clock.now().getTime() - startedAt),
      },
      key,
    );
    return response;
  };

  if (request.method !== "POST") {
    return finish(pieceError("method_not_allowed", 405, key, { allow: "POST" }), "method_not_allowed");
  }

  const bytes = await readCapped(request, PIECE_MAX_BODY_BYTES);
  if (bytes === null) return finish(pieceError("too_large", 413, key), "too_large");

  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return finish(pieceError("invalid_input", 400, key), "invalid_input");
  }
  const parsed = PieceRequestSchema.safeParse(json);
  if (!parsed.success) return finish(pieceError("invalid_input", 400, key), "invalid_input");
  const input = parsed.data;

  // A cache hit answers for any profile, before anything that could reach the model.
  const hit = lookupPieceCache(deps.cache, input.text);
  if (hit) {
    // Cache files carry recordedWith/recordedAt; the answer does not.
    const { recordedWith: _w, recordedAt: _a, ...piece } = hit.piece;
    const answer = PieceAnswerSchema.safeParse({ piece, origin: "cache" });
    if (answer.success) return finish(respond(answer.data, 200, key), "answered", { origin: "cache" });
  }

  const now = deps.clock.now();
  const decision = checkModelBound({
    kind: "piece",
    profileId: input.profileId,
    ip: deps.ip,
    env: deps.env,
    usage: deps.usage,
    now,
  });
  if (decision.kind === "deny") {
    const code = decision.error.code as PieceErrorCode;
    const headers: Record<string, string> =
      decision.retryAfterSeconds !== undefined ? { "retry-after": String(decision.retryAfterSeconds) } : {};
    return finish(pieceError(code, decision.status, key, headers), code);
  }

  deps.usage.recordModelBound(input.profileId, deps.ip, now, "piece");
  const result = await runPiece(
    { text: input.text, needs: input.needs, collections: input.collections },
    {
      ai: deps.ai,
      clock: deps.clock,
      fixedPrompt: deps.fixedPrompt ?? PIECE_FIXED_PROMPT,
      primaryModel: deps.env.primaryModel,
    },
  );
  if (result.failures.some((reason) => reason === "auth" || reason === "spend_limit")) {
    deps.usage.enterCacheOnlyUntilEndOfDay(deps.clock.now());
  }
  if (!result.ok) {
    return finish(pieceError(result.code, STATUS[result.code] ?? 502, key), result.code);
  }
  const origin = result.answer.origin;
  deps.usage.setLastAnsweredByFallback(origin === "fallback-model");
  return finish(respond(result.answer, 200, key), "answered", { origin });
}

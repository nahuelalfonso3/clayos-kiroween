import { z } from "zod";
import { PieceSchema, pieceCheck, type Piece } from "../../../core/pieces";
import type { CollectionSchema } from "../../../core/store";
import type { Clock } from "../../../core/time/clock";
import type { AiProvider, ProviderFailureReason, ProviderResult } from "../_ai/ai-provider";
import { toSpecies } from "../_birth/species";
import type { PieceAnswer } from "./piece-answer";
import { buildPieceContext, buildPieceRepairContext } from "./piece-prompt";

/**
 * Budget for one piece request: one real call plus the fallback call (2 x PIECE_CALL_MS)
 * with a little room. The client waits longer (see src/ai/piece-client.ts) and
 * `maxDuration` in astro.config.mjs is larger still.
 */
export const PIECE_TIMEOUT_MS = 160_000;
/** Time limit for each model call of a piece. */
export const PIECE_CALL_MS = 75_000;
/** Output cap for a piece (html, css and js), well above the 4096 of other calls. */
export const PIECE_MAX_TOKENS = 16_000;
/** A repair needs at least this much of the budget left. */
export const PIECE_REPAIR_MIN_MS = 25_000;

export interface PieceDeps {
  ai: AiProvider;
  clock: Clock;
  fixedPrompt: string;
  timeoutMs?: number;
  repairMinMs?: number;
  /** The Primary_Model name. A model answering under another name makes the origin `fallback-model`. */
  primaryModel?: string;
}

export type PieceResult =
  | { ok: true; answer: PieceAnswer; failures: ProviderFailureReason[] }
  | { ok: false; code: "piece_rejected" | "model_unavailable"; failures: ProviderFailureReason[] };

/** The model's output schema for one request: `reads`/`writes` are enums of the offered names. */
export function buildPieceOutputSchema(collections: readonly CollectionSchema[]) {
  const names = collections.map((c) => c.name);
  const name = z.string();
  const html = z.string();
  if (names.length === 0) return z.strictObject({ name, html });
  const offered = z.enum(names as [string, ...string[]]);
  return z.strictObject({
    name,
    html,
    reads: offered.exactOptional(),
    writes: offered.exactOptional(),
  });
}

function describeIssues(issues: readonly { path: PropertyKey[]; message: string }[]): string[] {
  return issues.map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`);
}

type Checked = { ok: true; piece: Piece } | { ok: false; problems: string[] };

function check(
  text: string,
  input: { text: string; collections: readonly CollectionSchema[] },
): Checked {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problems: ["not-json"] };
  }
  const parsed = buildPieceOutputSchema(input.collections).safeParse(json);
  if (!parsed.success) return { ok: false, problems: describeIssues(parsed.error.issues).map(() => "bad-shape") };
  const out = parsed.data as { name: string; html: string; reads?: string; writes?: string };

  const problems: string[] = [];
  const byName = new Map(input.collections.map((c) => [c.name, c]));
  if (out.reads !== undefined && !byName.has(out.reads)) problems.push("unoffered-reads");
  if (out.writes !== undefined) {
    const target = byName.get(out.writes);
    if (!target) problems.push("unoffered-writes");
    else if (target.systemSource) problems.push("writes-system-source");
  }
  if (problems.length > 0) return { ok: false, problems };

  const candidate = {
    format: 1 as const,
    id: `${toSpecies(input.text)}-piece`,
    name: out.name,
    html: out.html,
    ...(out.reads !== undefined ? { reads: out.reads } : {}),
    ...(out.writes !== undefined ? { writes: out.writes } : {}),
  };
  const piece = PieceSchema.safeParse(candidate);
  if (!piece.success) return { ok: false, problems: ["bad-piece-shape"] };
  const checked = pieceCheck(piece.data);
  if (!checked.ok) {
    return { ok: false, problems: [...new Set(checked.reasons.map((r) => r.code))] };
  }
  return { ok: true, piece: piece.data };
}

/** Resolves with the provider's result, or `null` once `ms` have passed. */
function withTimeout(promise: Promise<ProviderResult>, ms: number): Promise<ProviderResult | null> {
  if (ms <= 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve({ kind: "failure", reason: "unknown", message: "provider threw" });
      },
    );
  });
}

/**
 * Generate, check, and repair once (only with enough budget left). At most two provider
 * calls. Never returns unchecked output.
 */
export async function runPiece(
  input: { text: string; needs: string; collections: readonly CollectionSchema[] },
  deps: PieceDeps,
): Promise<PieceResult> {
  const timeoutMs = deps.timeoutMs ?? PIECE_TIMEOUT_MS;
  const repairMinMs = deps.repairMinMs ?? PIECE_REPAIR_MIN_MS;
  const startedAt = deps.clock.now().getTime();
  const failures: ProviderFailureReason[] = [];
  const remaining = (): number => timeoutMs - (deps.clock.now().getTime() - startedAt);
  const jsonSchema = z.toJSONSchema(buildPieceOutputSchema(input.collections)) as Record<string, unknown>;

  const base = buildPieceContext(input);
  let context = base;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const budget = remaining();
    if (budget <= 0) {
      failures.push("timeout");
      return { ok: false, code: "model_unavailable", failures };
    }
    const result = await withTimeout(
      deps.ai.complete({
        fixedPrompt: deps.fixedPrompt,
        requestContext: context,
        jsonSchema,
        maxTokens: PIECE_MAX_TOKENS,
        timeoutMs: Math.min(PIECE_CALL_MS, budget),
      }),
      budget,
    );
    if (result === null) {
      failures.push("timeout");
      return { ok: false, code: "model_unavailable", failures };
    }
    if (result.kind === "failure") {
      failures.push(result.reason);
      return { ok: false, code: "model_unavailable", failures };
    }
    const checked = check(result.answer.text, input);
    if (checked.ok) {
      const origin =
        deps.primaryModel !== undefined && result.answer.model !== deps.primaryModel
          ? "fallback-model"
          : "model";
      return { ok: true, answer: { piece: checked.piece, origin }, failures };
    }
    if (attempt === 1 || remaining() < repairMinMs) {
      return { ok: false, code: "piece_rejected", failures };
    }
    context = buildPieceRepairContext(base, result.answer.text, checked.problems);
  }
  return { ok: false, code: "piece_rejected", failures };
}

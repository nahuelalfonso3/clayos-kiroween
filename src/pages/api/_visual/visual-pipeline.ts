import arcillaViva from "../../../../genomes/visual/arcilla-viva.json";
import dusk from "../../../../genomes/visual/dusk.json";
import library from "../../../../genomes/visual/library.json";
import type { Clock } from "../../../core/time/clock";
import type { Random } from "../../../core/time/random";
import { acceptVisual, type RejectionReason } from "../../../core/visual/acceptance";
import { applyGeneChanges } from "../../../core/visual/gene-changes";
import type { VisualGenome } from "../../../core/visual/schema";
import { stampVisual } from "../../../core/visual/stamping";
import type { AiProvider, ProviderFailureReason, ProviderResult } from "../_ai/ai-provider";
import { buildVisualContext } from "./prompt";
import { VisualAnswerSchema, type VisualAnswer } from "./visual-answer";
import { lookupVisualCache, type VisualCache } from "./visual-cache";
import {
  VISUAL_OUTPUT_JSON_SCHEMA,
  VisualWireOutputSchema,
  toModelOutput,
} from "./model-output-schema";

export const DEFAULT_VISUAL_TIMEOUT_MS = 45_000;

/** Ids of the Shipped_Generations; a stamped genome never reuses them. */
export const SHIPPED_GENERATION_IDS: ReadonlySet<string> = new Set([
  arcillaViva.id,
  dusk.id,
  library.id,
]);

export interface VisualInput {
  genome: VisualGenome;
  request: string;
}

export interface VisualDeps {
  ai: AiProvider;
  clock: Clock;
  /** Injected so the pipeline never reaches for global randomness; the ladder itself is deterministic. */
  random: Random;
  cache: VisualCache;
  fixedPrompt: string;
  /** The Primary_Model name. When a model answers under another name, the origin is `fallback-model`. */
  primaryModel?: string;
  /** Whole-answer budget in milliseconds. */
  timeoutMs?: number;
}

export interface VisualResult {
  answer: VisualAnswer;
  /** Every Provider_Failure reason seen, in order, so the endpoint can enter Cache_Only_Mode. */
  failures: ProviderFailureReason[];
}

type Checked =
  | { ok: true; answer: VisualAnswer }
  | { ok: false; errors: string[]; rejection?: RejectionReason };

function describeRejection(reason: RejectionReason): string[] {
  switch (reason.kind) {
    case "invalid":
      return reason.fields.map((f) => `${f.path}: ${f.message}`);
    case "locked":
      return [`These genes are locked and cannot change: ${reason.paths.join(", ")}`];
    case "bounds":
      return [`These genes are out of bounds: ${reason.paths.join(", ")}`];
    case "contrast":
      return reason.failing.map(
        (f) => `${f.pair[0]} on ${f.pair[1]} has contrast ${f.ratio}, below 4.5`,
      );
    case "no-change":
      return ["The changes leave every gene as it was."];
  }
}

function check(
  text: string,
  input: VisualInput,
  origin: "model" | "fallback-model",
): Checked {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["The output is not valid JSON."] };
  }
  const wire = VisualWireOutputSchema.safeParse(json);
  if (!wire.success) {
    return {
      ok: false,
      errors: wire.error.issues.map((i) => `${i.path.map(String).join(".") || "(root)"}: ${i.message}`),
    };
  }
  const output = toModelOutput(wire.data);
  if (!output.ok) return { ok: false, errors: output.errors };

  const verdict = acceptVisual(input.genome, applyGeneChanges(input.genome, output.output.changes));
  if (verdict.kind === "rejected") {
    return { ok: false, errors: describeRejection(verdict.reason), rejection: verdict.reason };
  }
  const candidate = stampVisual(input.genome, verdict.genome, {
    name: output.output.name,
    reason: output.output.reason,
    takenIds: SHIPPED_GENERATION_IDS,
  });
  const answer = VisualAnswerSchema.safeParse({
    kind: "mutated",
    candidate,
    changes: output.output.changes,
    name: output.output.name,
    reason: output.output.reason,
    origin,
  });
  return answer.success
    ? { ok: true, answer: answer.data }
    : {
        ok: false,
        errors: answer.error.issues.map((i) => `${i.path.map(String).join(".") || "(root)"}: ${i.message}`),
      };
}

function repairContext(base: string, previous: string, errors: readonly string[]): string {
  return [
    base,
    "Your previous answer was rejected.",
    `Previous answer:\n${previous}`,
    `Problems:\n${errors.map((e) => `- ${e}`).join("\n")}`,
    "Return a corrected answer that fixes every problem.",
  ].join("\n\n");
}

/** Resolves with the provider's result, or `null` once `ms` have passed. Timer only; no clock read. */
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
 * The visual ladder: generate, validate and accept, one repair, then an accepted
 * Visual_Cache hit, then a Visual_Rejected_Answer. At most two provider calls.
 * Always resolves with a valid Visual_Answer.
 */
export async function runVisual(input: VisualInput, deps: VisualDeps): Promise<VisualResult> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_VISUAL_TIMEOUT_MS;
  const startedAt = deps.clock.now().getTime();
  const failures: ProviderFailureReason[] = [];
  const remaining = (): number => timeoutMs - (deps.clock.now().getTime() - startedAt);
  let lastRejection: RejectionReason | undefined;

  const done = (answer: VisualAnswer): VisualResult => ({
    answer: VisualAnswerSchema.parse(answer),
    failures,
  });
  const ladderEnd = (): VisualResult => {
    const hit = lookupVisualCache(deps.cache, input.request, input.genome, SHIPPED_GENERATION_IDS);
    if (hit && hit.result.kind === "accepted") {
      return done({
        kind: "mutated",
        candidate: hit.result.genome,
        changes: hit.entry.changes,
        name: hit.entry.name,
        reason: hit.entry.reason,
        origin: "cache",
      });
    }
    return done({ kind: "rejected", reason: lastRejection ?? { kind: "no-answer" } });
  };

  const requestContext = buildVisualContext(input);
  let context = requestContext;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const budget = remaining();
    if (budget <= 0) {
      failures.push("timeout");
      return ladderEnd();
    }
    const result = await withTimeout(
      deps.ai.complete({
        fixedPrompt: deps.fixedPrompt,
        requestContext: context,
        jsonSchema: VISUAL_OUTPUT_JSON_SCHEMA as Record<string, unknown>,
      }),
      budget,
    );
    if (result === null) {
      failures.push("timeout");
      return ladderEnd();
    }
    if (result.kind === "failure") {
      failures.push(result.reason);
      return ladderEnd();
    }
    const origin =
      deps.primaryModel !== undefined && result.answer.model !== deps.primaryModel
        ? "fallback-model"
        : "model";
    const checked = check(result.answer.text, input, origin);
    if (checked.ok) return done(checked.answer);
    if (checked.rejection) lastRejection = checked.rejection;
    context = repairContext(requestContext, result.answer.text, checked.errors);
  }
  return ladderEnd();
}

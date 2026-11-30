import { applyMutation } from "../../../core/evolution/mutation-apply";
import type { FitnessSummary } from "../../../core/evolution/types";
import type { AppGenome } from "../../../core/genome";
import type { CollectionSchema } from "../../../core/store";
import type { Clock } from "../../../core/time/clock";
import type { Random } from "../../../core/time/random";
import type { AiProvider, ProviderFailureReason, ProviderResult } from "../_ai/ai-provider";
import { INTERNAL_COLLECTIONS } from "../_birth/bindable";
import { MODEL_PROPOSAL_JSON_SCHEMA, ModelProposalSchema, toProposal } from "./model-proposal-schema";
import { MutationAnswerSchema, type MutationAnswer } from "./mutation-answer";
import { lookupMutationCache, type MutationCache } from "./mutation-cache";
import { buildMutationContext } from "./prompt";

export const DEFAULT_MUTATION_TIMEOUT_MS = 45_000;

export interface MutationInput {
  genome: AppGenome;
  fitness: FitnessSummary;
  collections: readonly CollectionSchema[];
  /** The Version_Number of the Candidate. */
  nextVersion: number;
}

export interface MutationDeps {
  ai: AiProvider;
  clock: Clock;
  /** Injected so the pipeline never reaches for global randomness; the ladder itself is deterministic. */
  random: Random;
  cache: MutationCache;
  fixedPrompt: string;
  /** The Primary_Model name. When a model answers under another name, the origin is `fallback-model`. */
  primaryModel?: string;
  /** Whole-answer budget in milliseconds. Past it, the answer comes from the cache or is `none`. */
  timeoutMs?: number;
}

export interface MutationResult {
  answer: MutationAnswer;
  /** Every Provider_Failure reason seen, in order, so the endpoint can enter Cache_Only_Mode. */
  failures: ProviderFailureReason[];
}

type Checked = { ok: true; answer: MutationAnswer } | { ok: false; errors: string[] };

function describeIssues(issues: readonly { path: PropertyKey[]; message: string }[]): string[] {
  return issues.map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`);
}

/** Parses and validates one model output string into a Mutated_Answer, or lists what is wrong. */
function check(
  text: string,
  input: MutationInput,
  schema: readonly CollectionSchema[],
  origin: "model" | "fallback-model",
  now: Date,
): Checked {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["The output is not valid JSON."] };
  }
  const wire = ModelProposalSchema.safeParse(json);
  if (!wire.success) return { ok: false, errors: describeIssues(wire.error.issues) };

  const proposal = toProposal(wire.data);
  if (!proposal.ok) return { ok: false, errors: proposal.errors };

  const applied = applyMutation(input.genome, proposal.proposal, {
    schema,
    version: input.nextVersion,
    now,
  });
  if (applied.kind === "discarded") {
    return { ok: false, errors: [`The proposal was discarded (${applied.reason}): ${applied.detail}`] };
  }
  const answer = MutationAnswerSchema.safeParse({
    kind: "mutated",
    proposal: proposal.proposal,
    candidate: applied.candidate,
    origin,
  });
  return answer.success
    ? { ok: true, answer: answer.data }
    : { ok: false, errors: describeIssues(answer.error.issues) };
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
 * The mutation ladder: generate, validate and apply, one repair, then an accepted
 * Mutation_Cache hit, then a No_Mutation_Answer. At most two provider calls. Always
 * resolves with a valid Mutation_Answer.
 */
export async function runMutation(input: MutationInput, deps: MutationDeps): Promise<MutationResult> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_MUTATION_TIMEOUT_MS;
  const startedAt = deps.clock.now().getTime();
  const failures: ProviderFailureReason[] = [];
  const remaining = (): number => timeoutMs - (deps.clock.now().getTime() - startedAt);

  const schema = input.collections.filter((c) => !INTERNAL_COLLECTIONS.includes(c.name));

  const done = (answer: MutationAnswer): MutationResult => ({
    answer: MutationAnswerSchema.parse(answer),
    failures,
  });
  const ladderEnd = (): MutationResult => {
    const hit = lookupMutationCache(deps.cache, input.genome, {
      schema,
      version: input.nextVersion,
      now: deps.clock.now(),
    });
    if (!hit) return done({ kind: "none" });
    return done({
      kind: "mutated",
      proposal: hit.entry.proposal,
      candidate: hit.candidate,
      origin: "cache",
    });
  };

  const requestContext = buildMutationContext(input);
  let context = requestContext;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const budget = remaining();
    if (budget <= 0) return ladderEnd();
    const result = await withTimeout(
      deps.ai.complete({
        fixedPrompt: deps.fixedPrompt,
        requestContext: context,
        jsonSchema: MODEL_PROPOSAL_JSON_SCHEMA as Record<string, unknown>,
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
    const checked = check(result.answer.text, input, schema, origin, deps.clock.now());
    if (checked.ok) return done(checked.answer);
    context = repairContext(requestContext, result.answer.text, checked.errors);
  }
  return ladderEnd();
}

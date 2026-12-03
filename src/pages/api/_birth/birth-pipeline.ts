import { fallbackTemplate, parseAppGenome, type AppGenome } from "../../../core/genome";
import type { CollectionSchema } from "../../../core/store";
import type { Clock } from "../../../core/time/clock";
import type { Random } from "../../../core/time/random";
import type { AiProvider, ProviderFailureReason, ProviderResult } from "../_ai/ai-provider";
import { isBindableGenome } from "./bindable";
import { BirthAnswerSchema, type AnswerOrigin, type BirthAnswer } from "./birth-answer";
import { MODEL_OUTPUT_JSON_SCHEMA, ModelOutputSchema } from "./model-output-schema";
import { buildRequestContext } from "./prompt";
import { lookupCache, type ResponseCache } from "./response-cache";
import { closestKitPiece, toSpecies } from "./species";
import { stamp } from "./stamping";

export const DEFAULT_TIMEOUT_MS = 45_000;

export interface BirthDeps {
  ai: AiProvider;
  clock: Clock;
  /** Injected so the pipeline never reaches for global randomness; the ladder itself is deterministic. */
  random: Random;
  cache: ResponseCache;
  fixedPrompt: string;
  /** Whole-answer budget in milliseconds. Past it, the answer comes from the cache or a template. */
  timeoutMs?: number;
  /** The Primary_Model name. When a model answers under another name, the origin is `fallback-model`. */
  primaryModel?: string;
}

export interface BirthResult {
  answer: BirthAnswer;
  /** Every Provider_Failure reason seen, in order, so the endpoint can enter Cache_Only_Mode. */
  failures: ProviderFailureReason[];
}

type Checked = { ok: true; answer: BirthAnswer } | { ok: false; errors: string[] };

function describeIssues(issues: readonly { path: PropertyKey[]; message: string }[]): string[] {
  return issues.map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`);
}

/** Parses and validates one model output string into a Birth_Answer, or lists what is wrong. */
function check(
  text: string,
  input: { text: string; schema: readonly CollectionSchema[] },
  origin: AnswerOrigin,
  now: Date,
): Checked {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["The output is not valid JSON."] };
  }
  const parsed = ModelOutputSchema.safeParse(json);
  if (!parsed.success) return { ok: false, errors: describeIssues(parsed.error.issues) };
  const out = parsed.data;

  if (out.classification === "not yet") {
    const answer = BirthAnswerSchema.safeParse({
      classification: "not yet",
      explanation: out.explanation,
      needs: out.needs,
      closest: out.closest,
      origin,
    });
    return answer.success
      ? { ok: true, answer: answer.data }
      : { ok: false, errors: describeIssues(answer.error.issues) };
  }

  const blocks: unknown[] = [];
  const errors: string[] = [];
  for (const block of out.blocks) {
    let props: unknown;
    try {
      props = JSON.parse(block.propsJson);
    } catch {
      errors.push(`blocks.${block.id}.propsJson: not valid JSON`);
      continue;
    }
    if (typeof props !== "object" || props === null || Array.isArray(props)) {
      errors.push(`blocks.${block.id}.propsJson: must be a JSON object`);
      continue;
    }
    const { propsJson: _omit, ...rest } = block;
    blocks.push({ ...rest, props });
  }
  if (errors.length > 0) return { ok: false, errors };

  const draft = {
    format: 1,
    id: "draft-v1",
    species: out.species,
    gen: 1,
    parents: [],
    born: now.toISOString(),
    request: input.text,
    purpose: out.purpose,
    environments: ["any"],
    blocks,
    ...(out.end ? { end: out.end } : {}),
    ...(out.accent ? { accent: out.accent } : {}),
    locked: [],
    hypothesis: null,
  };
  const genomeResult = parseAppGenome(draft);
  if (!genomeResult.ok) {
    return { ok: false, errors: genomeResult.errors.map((e) => `${e.path}: ${e.message}`) };
  }
  const genome = stamp(genomeResult.value, { request: input.text, now });
  if (!isBindableGenome(genome, input.schema, out.newCollection)) {
    return {
      ok: false,
      errors: [
        "The genome is not bindable: use only the eight kit pieces, bind only to Store_Schema collections or the one newCollection, and never write a systemSource collection.",
      ],
    };
  }
  const answer = BirthAnswerSchema.safeParse({
    classification: out.classification,
    genome,
    ...(out.newCollection ? { newCollection: out.newCollection } : {}),
    ...(out.classification === "partly buildable" ? { missing: out.missing } : {}),
    origin,
  });
  return answer.success
    ? { ok: true, answer: answer.data }
    : { ok: false, errors: describeIssues(answer.error.issues) };
}

function repairContext(
  base: string,
  previous: string,
  errors: readonly string[],
): string {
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

function fromCache(
  input: { text: string },
  deps: BirthDeps,
): BirthAnswer | null {
  const entry = lookupCache(deps.cache, input.text);
  if (!entry) return null;
  const now = deps.clock.now();
  if (entry.answer.classification === "not yet") {
    const notYet = BirthAnswerSchema.safeParse({ ...entry.answer, origin: "cache" });
    return notYet.success ? notYet.data : null;
  }
  const genome: AppGenome = stamp(entry.answer.genome, { request: input.text, now });
  const parsed = BirthAnswerSchema.safeParse({ ...entry.answer, genome, origin: "cache" });
  return parsed.success ? parsed.data : null;
}

function fromTemplate(input: { text: string }, deps: BirthDeps): BirthAnswer {
  const template = fallbackTemplate(closestKitPiece(input.text));
  const genome = stamp(
    { ...template, species: toSpecies(input.text) },
    { request: input.text, now: deps.clock.now() },
  );
  return BirthAnswerSchema.parse({
    classification: "buildable",
    genome,
    origin: "fallback-template",
  });
}

/**
 * The birth ladder: generate, validate, one repair, then the Response_Cache, then the
 * Fallback_Template. At most two provider calls. Always resolves with a valid Birth_Answer.
 */
export async function runBirth(
  input: { text: string; schema: readonly CollectionSchema[] },
  deps: BirthDeps,
): Promise<BirthResult> {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const startedAt = deps.clock.now().getTime();
  const failures: ProviderFailureReason[] = [];
  const remaining = (): number => timeoutMs - (deps.clock.now().getTime() - startedAt);

  const done = (answer: BirthAnswer): BirthResult => ({ answer, failures });
  const ladderEnd = (): BirthResult =>
    done(fromCache(input, deps) ?? fromTemplate(input, deps));

  const requestContext = buildRequestContext(input);
  let context = requestContext;
  let previous = "";

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const budget = remaining();
    if (budget <= 0) return ladderEnd();
    const result = await withTimeout(
      deps.ai.complete({
        fixedPrompt: deps.fixedPrompt,
        requestContext: context,
        jsonSchema: MODEL_OUTPUT_JSON_SCHEMA as Record<string, unknown>,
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
    const origin: AnswerOrigin =
      deps.primaryModel !== undefined && result.answer.model !== deps.primaryModel
        ? "fallback-model"
        : "model";
    const checked = check(result.answer.text, input, origin, deps.clock.now());
    if (checked.ok) return done(checked.answer);
    previous = result.answer.text;
    context = repairContext(requestContext, previous, checked.errors);
  }
  return ladderEnd();
}

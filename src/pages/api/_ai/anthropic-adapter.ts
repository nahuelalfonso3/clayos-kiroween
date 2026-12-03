import Anthropic from "@anthropic-ai/sdk";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import type {
  AiProvider,
  ProviderFailure,
  ProviderFailureReason,
  ProviderInput,
  ProviderResult,
} from "./ai-provider";
import { redact } from "./redact";
import type { ServerEnv } from "./server-env";

export const CALL_TIMEOUT_MS = 20_000;
const MAX_OUTPUT_TOKENS = 4096;

/** The one SDK method the adapter uses, so tests can pass a small mock. */
export interface AnthropicLikeClient {
  messages: { create(body: any, options?: any): Promise<any> };
}

export interface AnthropicAdapterOptions {
  /** Read at call time; the key is never captured at creation. */
  env: ServerEnv | (() => ServerEnv);
  client?: AnthropicLikeClient;
}

const TRANSIENT: ReadonlySet<ProviderFailureReason> = new Set([
  "timeout",
  "overloaded",
  "rate_limited",
  "model_not_found",
  "network",
  "unknown",
]);

const SPEND_CODES = new Set(["enforced_spend_limit_reached", "contract_spend_limit_reached"]);

function failure(reason: ProviderFailureReason, message: string, key: string): ProviderFailure {
  return { kind: "failure", reason, message: redact(message, key) };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Maps an SDK error (or a thrown value) to a Provider_Failure reason. */
export function classifyError(error: unknown): ProviderFailureReason {
  const e = error as {
    name?: string;
    status?: number;
    errorCode?: string | null;
    message?: string;
  } | null;
  if (!e || typeof e !== "object") return "unknown";
  const text = `${e.message ?? ""}`.toLowerCase();
  const spendText = /spend(ing)?[\s_-]*limit|usage limit|credit balance|billing/.test(text);
  if (e.errorCode && SPEND_CODES.has(e.errorCode)) return "spend_limit";
  if (e.status === 401) return "auth";
  if (e.status === 402) return "spend_limit";
  if (e.status === 400 && spendText) return "spend_limit";
  if (e.status === 429) return spendText ? "spend_limit" : "rate_limited";
  if (e.status === 529 || e.name === "OverloadedError") return "overloaded";
  if (e.status === 404) return "model_not_found";
  if (e.name === "APIConnectionTimeoutError" || e.name === "TimeoutError" || e.status === 408) {
    return "timeout";
  }
  if (e.name === "APIUserAbortError" || e.name === "AbortError") return "timeout";
  if (e.name === "APIConnectionError") return "network";
  if (typeof e.status === "number" && e.status >= 500) return "overloaded";
  return "unknown";
}

async function callModel(
  client: AnthropicLikeClient,
  model: string,
  input: ProviderInput,
  schema: Record<string, unknown>,
  key: string,
): Promise<ProviderResult> {
  const callTimeoutMs = input.timeoutMs ?? CALL_TIMEOUT_MS;
  const maxTokens = input.maxTokens ?? MAX_OUTPUT_TOKENS;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ProviderResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(failure("timeout", `The model did not answer within ${callTimeoutMs / 1000}s.`, key));
    }, callTimeoutMs);
  });
  const call = (async (): Promise<ProviderResult> => {
    try {
      const response = await client.messages.create(
        {
          model,
          max_tokens: maxTokens,
          system: [
            { type: "text", text: input.fixedPrompt, cache_control: { type: "ephemeral" } },
          ],
          messages: [{ role: "user", content: input.requestContext }],
          output_config: { format: { type: "json_schema", schema } },
        },
        { timeout: callTimeoutMs, signal: controller.signal },
      );
      if (response?.stop_reason === "refusal" || response?.stop_reason === "max_tokens") {
        return failure("empty_output", `The model stopped with ${response.stop_reason}.`, key);
      }
      const blocks: Array<{ type?: string; text?: string }> = response?.content ?? [];
      const text = blocks
        .filter((b) => b.type === "text" && typeof b.text === "string")
        .map((b) => b.text)
        .join("");
      if (text.trim() === "") return failure("empty_output", "The model returned no text.", key);
      return { kind: "answer", answer: { text, model } };
    } catch (error) {
      if (controller.signal.aborted) {
        return failure("timeout", `The model did not answer within ${callTimeoutMs / 1000}s.`, key);
      }
      return failure(classifyError(error), errorText(error), key);
    }
  })();
  try {
    return await Promise.race([call, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function createAnthropicAdapter(options: AnthropicAdapterOptions): AiProvider {
  return {
    async complete(input: ProviderInput): Promise<ProviderResult> {
      const env = typeof options.env === "function" ? options.env() : options.env;
      const key = env.apiKey;
      let client: AnthropicLikeClient;
      let schema: Record<string, unknown>;
      try {
        client = options.client ?? new Anthropic({ apiKey: key, maxRetries: 0 });
        schema = transformJSONSchema(input.jsonSchema as never) as Record<string, unknown>;
      } catch (error) {
        return failure("unknown", errorText(error), key);
      }

      const primary = await callModel(client, env.primaryModel, input, schema, key);
      if (primary.kind === "answer") return primary;
      if (primary.reason === "auth" || primary.reason === "spend_limit") return primary;
      if (!TRANSIENT.has(primary.reason) && primary.reason !== "empty_output") return primary;
      // A transient failure (or an empty answer) gets one try on the Fallback_Model.
      return callModel(client, env.fallbackModel, input, schema, key);
    },
  };
}

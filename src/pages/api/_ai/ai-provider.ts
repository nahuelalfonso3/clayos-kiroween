/** The only seam through which a server endpoint reaches a model. Types only. */
export interface ModelAnswer {
  text: string;
  model: string;
}

export type ProviderFailureReason =
  | "timeout"
  | "overloaded"
  | "rate_limited"
  | "model_not_found"
  | "network"
  | "auth"
  | "spend_limit"
  | "empty_output"
  | "unknown";

export interface ProviderFailure {
  kind: "failure";
  reason: ProviderFailureReason;
  message: string;
}

export type ProviderResult = { kind: "answer"; answer: ModelAnswer } | ProviderFailure;

export interface ProviderInput {
  fixedPrompt: string;
  requestContext: string;
  jsonSchema: Record<string, unknown>;
  /** Output token cap for each model call. Defaults to the adapter's own cap. */
  maxTokens?: number;
  /** Time limit for each model call, in ms. Defaults to the adapter's own limit. */
  timeoutMs?: number;
}

export interface AiProvider {
  /** Fixed_Prompt (cached prefix) + Request_Context, constrained by a JSON Schema. */
  complete(input: ProviderInput): Promise<ProviderResult>;
}

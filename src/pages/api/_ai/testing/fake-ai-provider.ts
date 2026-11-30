import type { AiProvider, ProviderInput, ProviderResult } from "../ai-provider";

export interface FakeAiProviderOptions {
  /** When set, `complete` throws instead of answering (for "never called" tests). */
  throwOnCall?: boolean;
}

export class FakeAiProvider implements AiProvider {
  readonly calls: ProviderInput[] = [];
  private index = 0;

  constructor(
    private readonly script: readonly ProviderResult[] = [],
    private readonly options: FakeAiProviderOptions = {},
  ) {}

  static throwing(): FakeAiProvider {
    return new FakeAiProvider([], { throwOnCall: true });
  }

  async complete(input: ProviderInput): Promise<ProviderResult> {
    this.calls.push(input);
    if (this.options.throwOnCall) {
      throw new Error("FakeAiProvider was called but should not have been");
    }
    const next = this.script[this.index];
    this.index += 1;
    return (
      next ?? { kind: "failure", reason: "unknown", message: "fake provider script exhausted" }
    );
  }
}

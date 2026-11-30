import fc from "fast-check";
import type { AppGenome } from "../../genome/schema";
import type { MutationSource } from "../types";
import { arbProposal } from "./arbitraries";

/** Test support: a MutationSource that answers from a script or from `arbProposal` and records every call. */

type ProposeInput = Parameters<MutationSource["propose"]>[0];
type Answer = Awaited<ReturnType<MutationSource["propose"]>>;

/** One scripted answer: a fixed answer, or a function of the call. */
export type ScriptedAnswer = Answer | ((input: ProposeInput) => Answer);

export interface FakeMutationSourceOptions {
  /** Answers used in order, one per call. */
  script?: readonly ScriptedAnswer[];
  /** What to answer once the script is used up: a generated proposal (default) or "none". */
  then?: "arbitrary" | "none";
  /** Seed for the generated proposals; the same seed gives the same answers. */
  seed?: number;
}

export class FakeMutationSource implements MutationSource {
  /** Every call, in order. */
  readonly calls: ProposeInput[] = [];
  private readonly script: readonly ScriptedAnswer[];
  private readonly then: "arbitrary" | "none";
  private readonly seed: number;

  constructor(options: FakeMutationSourceOptions = {}) {
    this.script = options.script ?? [];
    this.then = options.then ?? "arbitrary";
    this.seed = options.seed ?? 1;
  }

  async propose(input: ProposeInput): Promise<Answer> {
    const index = this.calls.length;
    this.calls.push(input);
    const scripted = this.script[index];
    if (scripted !== undefined) return typeof scripted === "function" ? scripted(input) : scripted;
    if (this.then === "none") return { proposal: null, why: "none" };
    return { proposal: this.generate(input.incumbent, index), origin: "model" };
  }

  private generate(incumbent: AppGenome, index: number) {
    const [proposal] = fc.sample(arbProposal(incumbent), { numRuns: 1, seed: this.seed + index });
    return proposal as NonNullable<typeof proposal>;
  }
}

import type { FitnessSummary } from "../core/evolution/types";
import { INTERNAL_COLLECTIONS, type AppGenome } from "../core/genome";
import type { Clock } from "../core/time/clock";
import type { CollectionSchema } from "../core/store";
import { TypedErrorSchema, type TypedError } from "../pages/api/_birth/birth-answer";
import { MutationAnswerSchema, type MutationAnswer } from "../pages/api/_mutate/mutation-answer";
import { lookupMutationCache } from "../pages/api/_mutate/mutation-cache";
import type { BundledCache } from "./bundled-cache";
import type { FailedCall } from "./birth-client";

export const MUTATION_TIMEOUT_MS = 50_000;

export interface MutationClient {
  requestMutation(input: {
    profileId: string;
    incumbent: AppGenome;
    fitness: FitnessSummary;
    collections: readonly CollectionSchema[];
    nextVersion: number;
  }): Promise<MutationAnswer | TypedError | FailedCall>;
}

export interface MutationClientDeps {
  fetch: typeof fetch;
  clock: Clock;
  bundled: Pick<BundledCache, "mutations">;
}

export function createMutationClient(deps: MutationClientDeps): MutationClient {
  return {
    async requestMutation(input) {
      const schema = input.collections.filter((c) => !INTERNAL_COLLECTIONS.includes(c.name));
      const body = JSON.stringify({
        profileId: input.profileId,
        genome: input.incumbent,
        fitness: input.fitness,
        collections: schema.map((c) => ({ name: c.name, fields: [...c.fields], systemSource: c.systemSource })),
        nextVersion: input.nextVersion,
      });

      let status = 0;
      let parsedBody: unknown;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), MUTATION_TIMEOUT_MS);
      try {
        const response = await deps.fetch("/api/mutate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          signal: controller.signal,
        });
        status = response.status;
        parsedBody = await response.json();
      } catch {
        status = 0;
      } finally {
        clearTimeout(timer);
      }

      const cached = (): MutationAnswer | null => {
        const hit = lookupMutationCache(deps.bundled.mutations, input.incumbent, {
          schema,
          version: input.nextVersion,
          now: deps.clock.now(),
        });
        if (!hit) return null;
        const answer = MutationAnswerSchema.safeParse({
          kind: "mutated",
          proposal: hit.entry.proposal,
          candidate: hit.candidate,
          origin: "cache",
        });
        return answer.success ? answer.data : null;
      };

      if (status === 200) {
        const answer = MutationAnswerSchema.safeParse(parsedBody);
        if (answer.success) return answer.data;
      } else if (status !== 0) {
        const error = TypedErrorSchema.safeParse(parsedBody);
        if (error.success && cached() === null) return error.data;
      }

      return cached() ?? { kind: "failed" };
    },
  };
}

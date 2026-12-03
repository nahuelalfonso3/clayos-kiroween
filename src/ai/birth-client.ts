import { INTERNAL_COLLECTIONS } from "../core/genome";
import type { Clock } from "../core/time/clock";
import type { CollectionSchema } from "../core/store";
import { BirthAnswerSchema, TypedErrorSchema, type BirthAnswer, type TypedError } from "../pages/api/_birth/birth-answer";
import { lookupCache } from "../pages/api/_birth/response-cache";
import { stamp } from "../pages/api/_birth/stamping";
import type { BundledCache } from "./bundled-cache";

export const BIRTH_TIMEOUT_MS = 50_000;

export type FailedCall = { kind: "failed" };

export interface BirthClient {
  requestBirth(input: {
    text: string;
    source: "typed" | "suggestion";
    profileId: string;
    collections: readonly CollectionSchema[];
    installedIds: readonly string[];
  }): Promise<BirthAnswer | TypedError | FailedCall>;
}

export interface BirthClientDeps {
  fetch: typeof fetch;
  clock: Clock;
  bundled: Pick<BundledCache, "responses">;
}

/** Gives a born answer's genome the lowest free `<species>-<n>-v1` when its id is already installed. */
function dedupe(answer: BirthAnswer, installedIds: readonly string[]): BirthAnswer {
  if (answer.classification === "not yet") return answer;
  const taken = new Set(installedIds);
  if (!taken.has(answer.genome.id)) return answer;
  const base = answer.genome.species;
  let n = 2;
  while (taken.has(`${base}-${n}-v1`)) n += 1;
  const species = `${base}-${n}`;
  return { ...answer, genome: { ...answer.genome, species, id: `${species}-v1` } };
}

export function createBirthClient(deps: BirthClientDeps): BirthClient {
  return {
    async requestBirth(input) {
      const body = JSON.stringify({
        text: input.text,
        profileId: input.profileId,
        collections: input.collections
          .filter((c) => !INTERNAL_COLLECTIONS.includes(c.name))
          .map((c) => ({ name: c.name, fields: [...c.fields], systemSource: c.systemSource })),
      });

      let status = 0;
      let parsedBody: unknown;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), BIRTH_TIMEOUT_MS);
      try {
        const response = await deps.fetch("/api/birth", {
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

      if (status === 200) {
        const answer = BirthAnswerSchema.safeParse(parsedBody);
        if (answer.success) return dedupe(answer.data, input.installedIds);
      } else if (status !== 0) {
        const error = TypedErrorSchema.safeParse(parsedBody);
        if (error.success && !lookupCache(deps.bundled.responses, input.text)) return error.data;
      }

      const hit = lookupCache(deps.bundled.responses, input.text);
      if (hit === null) return { kind: "failed" };
      if (hit.answer.classification === "not yet") return { ...hit.answer, origin: "cache" };
      const genome = stamp(hit.answer.genome, { request: input.text, now: deps.clock.now() });
      return dedupe({ ...hit.answer, genome, origin: "cache" }, input.installedIds);
    },
  };
}

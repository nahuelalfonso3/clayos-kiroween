import type { VisualGenome } from "../core/visual/schema";
import { TypedErrorSchema, type TypedError } from "../pages/api/_birth/birth-answer";
import { VisualAnswerSchema, type VisualAnswer } from "../pages/api/_visual/visual-answer";
import { lookupVisualCache } from "../pages/api/_visual/visual-cache";
import type { BundledCache } from "./bundled-cache";
import type { FailedCall } from "./birth-client";

export const VISUAL_TIMEOUT_MS = 50_000;

export interface VisualClient {
  requestVisual(input: {
    profileId: string;
    current: VisualGenome;
    request: string;
  }): Promise<VisualAnswer | TypedError | FailedCall>;
}

export interface VisualClientDeps {
  fetch: typeof fetch;
  bundled: Pick<BundledCache, "visuals">;
  takenIds: () => ReadonlySet<string>;
}

export function createVisualClient(deps: VisualClientDeps): VisualClient {
  return {
    async requestVisual(input) {
      const request = input.request.trim();
      const body = JSON.stringify({ profileId: input.profileId, genome: input.current, request });

      let status = 0;
      let parsedBody: unknown;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), VISUAL_TIMEOUT_MS);
      try {
        const response = await deps.fetch("/api/visual", {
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

      const cached = (): VisualAnswer | null => {
        const hit = lookupVisualCache(deps.bundled.visuals, request, input.current, deps.takenIds());
        if (!hit) return null;
        const answer = VisualAnswerSchema.safeParse(
          hit.result.kind === "accepted"
            ? {
                kind: "mutated",
                candidate: hit.result.genome,
                changes: hit.entry.changes,
                name: hit.entry.name,
                reason: hit.entry.reason,
                origin: "cache",
              }
            : { kind: "rejected", reason: hit.result.reason },
        );
        return answer.success ? answer.data : null;
      };

      if (status === 200) {
        const answer = VisualAnswerSchema.safeParse(parsedBody);
        if (answer.success) return answer.data;
      } else if (status !== 0) {
        const error = TypedErrorSchema.safeParse(parsedBody);
        if (error.success && cached() === null) return error.data;
      }

      return cached() ?? { kind: "failed" };
    },
  };
}

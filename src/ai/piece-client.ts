import { z } from "zod";
import type { CollectionSchema } from "../core/store";
import { lookupPieceCache } from "../core/pieces";
import { PIECE_ERROR_CODES, PieceAnswerSchema, type PieceAnswer } from "../pages/api/_piece/piece-answer";
import type { BundledCache } from "./bundled-cache";

/** A little longer than the server's own budget (PIECE_TIMEOUT_MS there is 160 s). */
export const PIECE_TIMEOUT_MS = 170_000;

export const PieceTypedErrorSchema = z.strictObject({
  code: z.enum(PIECE_ERROR_CODES),
  message: z.string().min(1),
});
export type PieceTypedError = z.infer<typeof PieceTypedErrorSchema>;

export type PieceFailedCall = { kind: "failed" };

export interface PieceClient {
  requestPiece(input: {
    text: string;
    needs: string;
    profileId: string;
    collections: readonly CollectionSchema[];
  }): Promise<PieceAnswer | PieceTypedError | PieceFailedCall>;
}

export interface PieceClientDeps {
  fetch: typeof fetch;
  bundled: Pick<BundledCache, "pieces">;
}

export function createPieceClient(deps: PieceClientDeps): PieceClient {
  return {
    async requestPiece(input) {
      // The bundled Piece_Cache answers first, so the demo path needs no network.
      const hit = lookupPieceCache(deps.bundled.pieces, input.text);
      if (hit) {
        const { recordedWith: _w, recordedAt: _a, ...piece } = hit.piece;
        const cached = PieceAnswerSchema.safeParse({ piece, origin: "cache" });
        if (cached.success) return cached.data;
      }

      let status = 0;
      let body: unknown;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), PIECE_TIMEOUT_MS);
      try {
        const response = await deps.fetch("/api/piece", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            profileId: input.profileId,
            text: input.text,
            needs: input.needs,
            collections: input.collections.map((c) => ({
              name: c.name,
              fields: [...c.fields],
              systemSource: c.systemSource,
            })),
          }),
          signal: controller.signal,
        });
        status = response.status;
        body = await response.json();
      } catch {
        status = 0;
      } finally {
        clearTimeout(timer);
      }

      if (status === 200) {
        const answer = PieceAnswerSchema.safeParse(body);
        if (answer.success) return answer.data;
      } else if (status !== 0) {
        const error = PieceTypedErrorSchema.safeParse(body);
        if (error.success) return error.data;
      }
      return { kind: "failed" };
    },
  };
}

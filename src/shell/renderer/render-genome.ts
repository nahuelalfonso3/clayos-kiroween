import { parseAppGenome, type AppGenome, type Block } from "../../core/genome";
import { pieceCheck } from "../../core/pieces/check";
import type { Piece } from "../../core/pieces/schema";
import { KIT_PIECES } from "../../kit";
import type { KitPieceComponent } from "../../kit/types";

/** I18n_Catalog keys the renderer shows in place of content. */
export const STILL_FORMING_KEY = "genome.still-forming";
export const STILL_GROWING_KEY = "block.custom.growing";

/** One block, resolved to what draws it. */
export type ResolvedBlock =
  | { readonly kind: "piece"; readonly block: Block; readonly Component: KitPieceComponent }
  | { readonly kind: "custom"; readonly block: Block; readonly messageKey: typeof STILL_GROWING_KEY }
  | { readonly kind: "piece-frame"; readonly block: Block & { type: "custom" }; readonly piece: Piece };

export type ResolvedGenome =
  | { readonly kind: "forming"; readonly messageKey: typeof STILL_FORMING_KEY; readonly blocks: readonly [] }
  | { readonly kind: "ready"; readonly genome: AppGenome; readonly blocks: readonly ResolvedBlock[] };

/**
 * Parses the input and resolves each block, in order, to its kit piece or the
 * `custom` placeholder. Input that fails `parseAppGenome` renders no block
 * (Requirements 20.1, 20.10, 20.13). Never throws.
 */
export function resolveBlocks(input: unknown, pieces: ReadonlyMap<string, Piece> = new Map()): ResolvedGenome {
  const parsed = parseAppGenome(input);
  if (!parsed.ok) return { kind: "forming", messageKey: STILL_FORMING_KEY, blocks: [] };
  const genome = parsed.value;
  const blocks = genome.blocks.map((block): ResolvedBlock => {
    if (block.type !== "custom") return { kind: "piece", block, Component: KIT_PIECES[block.type] };
    const piece = pieces.get(block.piece);
    if (piece !== undefined && pieceCheck(piece).ok) return { kind: "piece-frame", block, piece };
    return { kind: "custom", block, messageKey: STILL_GROWING_KEY };
  });
  return { kind: "ready", genome, blocks };
}

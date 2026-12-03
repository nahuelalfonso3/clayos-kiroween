import { describe, expect, it } from "vitest";
import { pieceGenome } from "../../core/pieces/piece-genome";
import { PASSING_PIECE, REJECTED_PIECES } from "../../core/pieces/testing";
import type { Piece } from "../../core/pieces/schema";
import { resolveBlocks, STILL_GROWING_KEY } from "./render-genome";

const genome = pieceGenome({
  piece: PASSING_PIECE,
  request: "a thing",
  species: "thing",
  version: 1,
  at: new Date("2026-01-01T00:00:00.000Z"),
});

function blockKind(pieces: ReadonlyMap<string, Piece>) {
  const resolved = resolveBlocks(genome, pieces);
  if (resolved.kind !== "ready") throw new Error("expected a ready genome");
  return resolved.blocks[0]!;
}

describe("resolveBlocks with custom blocks (Requirements 9.1, 9.8)", () => {
  it("resolves a custom block whose Piece passes to a piece-frame", () => {
    const resolved = blockKind(new Map([[PASSING_PIECE.id, PASSING_PIECE]]));
    expect(resolved).toMatchObject({ kind: "piece-frame", piece: PASSING_PIECE });
  });

  it("resolves a failing Piece to the still-growing placeholder", () => {
    const bad = { ...REJECTED_PIECES["forbidden-element"], id: PASSING_PIECE.id };
    expect(blockKind(new Map([[PASSING_PIECE.id, bad]]))).toMatchObject({
      kind: "custom",
      messageKey: STILL_GROWING_KEY,
    });
  });

  it("resolves a missing Piece to the still-growing placeholder", () => {
    expect(blockKind(new Map())).toMatchObject({ kind: "custom", messageKey: STILL_GROWING_KEY });
    expect(blockKind(new Map())).toMatchObject({ kind: "custom" });
  });
});

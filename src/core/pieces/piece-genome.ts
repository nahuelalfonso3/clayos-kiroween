import type { AppGenome } from "../genome/schema";
import type { Piece } from "./schema";

/**
 * The genome of an app that is one `custom` block rendering a Piece
 * (Requirement 11.2). `version` is the Version_Number of the species.
 */
export function pieceGenome(args: {
  piece: Piece;
  request: string;
  species: string;
  version: number;
  at: Date;
}): AppGenome {
  const { piece, request, species, version, at } = args;
  return {
    format: 1,
    id: `${species}-v${version}`,
    species,
    gen: 1,
    parents: [],
    born: at.toISOString(),
    request,
    purpose: piece.name,
    environments: ["any"],
    blocks: [
      {
        id: "piece",
        type: "custom",
        piece: piece.id,
        props: {},
        ...(piece.reads !== undefined ? { reads: piece.reads } : {}),
        ...(piece.writes !== undefined ? { writes: piece.writes } : {}),
      },
    ],
    locked: [],
    hypothesis: null,
  };
}

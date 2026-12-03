import { useEffect, useState } from "react";
import { PieceSchema, type Piece } from "../../core/pieces";
import type { DataStore } from "../../core/store/types";

export const PIECES_COLLECTION = "pieces";

const EMPTY: ReadonlyMap<string, Piece> = new Map();

/** Reads the `pieces` Collection into a map by id; records that are not Pieces are skipped. */
async function readPieces(store: DataStore, profileId: string): Promise<ReadonlyMap<string, Piece>> {
  const records = await store.read(profileId, PIECES_COLLECTION);
  const map = new Map<string, Piece>();
  for (const record of records) {
    const parsed = PieceSchema.safeParse({ format: 1, ...record });
    if (parsed.success) map.set(parsed.data.id, parsed.data);
  }
  return map;
}

/** The Piece_Store of a Profile, kept current by a subscription to the `pieces` Collection. */
export function usePieceStore(store: DataStore, profileId: string, enabled = true): ReadonlyMap<string, Piece> {
  const [pieces, setPieces] = useState<ReadonlyMap<string, Piece>>(EMPTY);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = (): void => {
      readPieces(store, profileId).then(
        (next) => {
          if (alive) setPieces(next);
        },
        () => {
          if (alive) setPieces(EMPTY);
        },
      );
    };
    const unsubscribe = store.subscribe(profileId, PIECES_COLLECTION, load);
    load();
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [store, profileId, enabled]);
  return pieces;
}

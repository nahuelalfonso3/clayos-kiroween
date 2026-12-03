import { PieceCacheEntrySchema, type PieceCache } from "../../../core/pieces";

const files = import.meta.glob("/src/demo/cache/pieces/*.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;

/** The real Piece_Cache: every file under `src/demo/cache/pieces/`, parsed with `PieceCacheEntrySchema`. */
export const PIECE_CACHE_ENTRIES: PieceCache = Object.keys(files)
  .sort()
  .map((path) => PieceCacheEntrySchema.parse(files[path]));

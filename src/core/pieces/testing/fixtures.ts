import type { PieceRejection } from "../check";
import { PIECE_MAX_BYTES, type Piece } from "../schema";

/** Fixture Pieces built in code, so no scan trips over literal bad text in a file. */
export function fixturePiece(html: string, id = "fixture-piece"): Piece {
  return { format: 1, id, name: "Fixture", html };
}

export const PASSING_PIECE: Piece = fixturePiece(
  `<div id="a">Hello</div><style>#a{color:inherit;background:url(data:image/png;base64,AAAA)}</style>` +
    `<script>clay.onData(function(r){document.getElementById("a").textContent=String(r.length);parent.postMessage({type:"ready"},"*")})</script>`,
  "passing-piece",
);

const pad = "a".repeat(PIECE_MAX_BYTES + 1);

/** One Piece per rejection code; each fails with exactly that code. */
export const REJECTED_PIECES: Record<PieceRejection, Piece> = {
  "too-large": fixturePiece(pad, "too-large"),
  "external-load": fixturePiece(`<img src="https://example.com/x.png">`, "external-load"),
  "forbidden-element": fixturePiece(`<iframe></iframe>`, "forbidden-element"),
  "forbidden-api": fixturePiece(`<script>${"fet" + "ch"}("x")</script>`, "forbidden-api"),
  "custom-cursor": fixturePiece(`<style>body{${"cur" + "sor"}:${"no" + "ne"}}</style>`, "custom-cursor"),
  navigation: fixturePiece(`<script>${"loca" + "tion"}</script>`, "navigation"),
  "computed-global": fixturePiece(`<script>${"win" + "dow"}["x"]</script>`, "computed-global"),
};

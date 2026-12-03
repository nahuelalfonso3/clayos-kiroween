import { describe, expect, it } from "vitest";
import { pieceCheck, utf8Length, type PieceRejection } from "./check";
import { PIECE_MAX_BYTES } from "./schema";
import { PASSING_PIECE, REJECTED_PIECES, fixturePiece } from "./testing";

const codes = (html: string): PieceRejection[] => {
  const r = pieceCheck(fixturePiece(html));
  return r.ok ? [] : [...new Set(r.reasons.map((x) => x.code))];
};
// Built from parts so the repository's own scans stay clean.
const FETCH = "fet" + "ch";
const CURSOR_OFF = `cur${"sor"}:${"no" + "ne"}`;

describe("pieceCheck (Requirements 8.1-8.6)", () => {
  it("accepts the passing fixture", () => {
    expect(pieceCheck(PASSING_PIECE)).toEqual({ ok: true });
  });

  it.each(Object.entries(REJECTED_PIECES))("fails the %s fixture with exactly that code", (code, piece) => {
    const r = pieceCheck(piece);
    expect(r.ok).toBe(false);
    if (!r.ok) expect([...new Set(r.reasons.map((x) => x.code))]).toEqual([code]);
  });

  it("reports an external src, a network call and a hidden cursor together", () => {
    const html = `<img src="https://x.test/a.png"><script>${FETCH}("x")</script><style>b{${CURSOR_OFF}}</style>`;
    expect(codes(html).sort()).toEqual(["custom-cursor", "external-load", "forbidden-api"]);
  });

  it("lets data: and # URLs through", () => {
    expect(codes(`<img src="data:image/png;base64,AAAA"><a href="#top">x</a>`)).toEqual([]);
  });

  it("allows parent.postMessage but not parent.location", () => {
    expect(codes(`<script>parent.postMessage({type:"ready"},"*")</script>`)).toEqual([]);
    expect(codes(`<script>var x = parent.${"loca" + "tion"}</script>`)).toContain("forbidden-api");
  });

  it("counts bytes, not characters, at the 65 536 limit", () => {
    expect(codes("a".repeat(PIECE_MAX_BYTES))).toEqual([]);
    expect(codes("a".repeat(PIECE_MAX_BYTES + 1))).toEqual(["too-large"]);
    // "é" is 2 bytes: 32 768 of them fit exactly, one more does not.
    expect(utf8Length("é".repeat(32_768))).toBe(PIECE_MAX_BYTES);
    expect(codes("é".repeat(32_768))).toEqual([]);
    expect(codes("é".repeat(32_768) + "a")).toEqual(["too-large"]);
    expect(utf8Length("😀")).toBe(4);
  });
});

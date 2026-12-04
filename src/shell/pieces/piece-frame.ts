import { pieceCheck } from "../../core/pieces/check";
import type { Piece } from "../../core/pieces/schema";
import { cssVariablesToRootRule } from "../../core/visual/css-variables";
import type { UiLanguage } from "../../i18n";
import { PIECE_BOOTSTRAP_SCRIPT } from "./piece-bootstrap";

export const PIECE_SANDBOX = "allow-scripts allow-popups";
export const PIECE_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-src https:";

export interface PieceFrameSpec {
  sandbox: typeof PIECE_SANDBOX;
  srcdoc: string;
  title: string;
  referrerPolicy: "no-referrer";
}

/** The spec as React iframe props (React spells the attribute `srcDoc`). */
export function pieceFrameProps(spec: PieceFrameSpec) {
  return { sandbox: spec.sandbox, srcDoc: spec.srcdoc, title: spec.title, referrerPolicy: spec.referrerPolicy };
}

/**
 * The only builder of a Piece_Frame's `srcdoc` (Requirements 9.1, 9.2).
 * Throws when the Piece fails `pieceCheck`, so a failing Piece never becomes a frame.
 */
export function buildPieceFrame(
  piece: Piece,
  theme: Readonly<Record<string, string>>,
  lang: UiLanguage,
): PieceFrameSpec {
  const check = pieceCheck(piece);
  if (!check.ok) {
    throw new Error(`Piece "${piece.id}" failed the piece check: ${check.reasons.map((r) => r.code).join(", ")}`);
  }
  const srcdoc =
    `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${PIECE_CSP}">` +
    `<style>${cssVariablesToRootRule({ ...theme })}</style>` +
    `<script>${PIECE_BOOTSTRAP_SCRIPT}</script>` +
    `</head><body>${piece.html}`;
  return { sandbox: PIECE_SANDBOX, srcdoc, title: piece.name, referrerPolicy: "no-referrer" };
}

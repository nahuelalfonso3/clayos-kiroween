import { describe, expect, it } from "vitest";
import { fixturePiece, PASSING_PIECE, REJECTED_PIECES } from "../../core/pieces/testing";
import { PIECE_BOOTSTRAP_SCRIPT } from "./piece-bootstrap";
import { buildPieceFrame, PIECE_CSP, PIECE_SANDBOX } from "./piece-frame";

describe("piece policy (Requirement 4.3)", () => {
  it("allows only https frames from the network, and popups", () => {
    expect(PIECE_CSP).toBe("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-src https:");
    expect(PIECE_SANDBOX).not.toContain("allow-same-origin");
  });
});

describe("buildPieceFrame (Requirements 9.1, 9.2)", () => {
  const frame = buildPieceFrame(PASSING_PIECE, { "--clay-color-ink": "#111111" }, "en");

  it("carries only sandbox, srcdoc, title and referrerPolicy, with an allow-scripts allow-popups sandbox", () => {
    expect(Object.keys(frame).sort()).toEqual(["referrerPolicy", "sandbox", "srcdoc", "title"]);
    expect(frame.sandbox).toBe(PIECE_SANDBOX);
    expect(frame.sandbox).toBe("allow-scripts allow-popups");
    expect(frame.referrerPolicy).toBe("no-referrer");
    expect(frame.title).toBe(PASSING_PIECE.name);
  });

  it("orders the srcdoc: charset, CSP, theme rule, bootstrap, then the piece html", () => {
    const { srcdoc } = frame;
    const csp = srcdoc.indexOf(`<meta http-equiv="Content-Security-Policy" content="${PIECE_CSP}">`);
    const theme = srcdoc.indexOf("<style>:root {");
    const boot = srcdoc.indexOf(`<script>${PIECE_BOOTSTRAP_SCRIPT}</script>`);
    const body = srcdoc.indexOf(`<body>${PASSING_PIECE.html}`);
    expect(srcdoc.startsWith(`<!doctype html><html lang="en"><head><meta charset="utf-8">`)).toBe(true);
    expect(csp).toBeGreaterThan(0);
    expect(theme).toBeGreaterThan(csp);
    expect(boot).toBeGreaterThan(theme);
    expect(body).toBeGreaterThan(boot);
  });

  it("writes the theme as a :root rule and sets the language", () => {
    expect(frame.srcdoc).toContain("--clay-color-ink: #111111;");
    expect(buildPieceFrame(PASSING_PIECE, {}, "es").srcdoc).toContain(`<html lang="es">`);
  });

  it("throws on a piece that fails the check, for every rejection code", () => {
    for (const [code, piece] of Object.entries(REJECTED_PIECES)) {
      expect(() => buildPieceFrame(piece, {}, "en"), code).toThrow(code);
    }
    expect(() => buildPieceFrame(fixturePiece(`<iframe></iframe>`), {}, "en")).toThrow(/piece check/);
  });
});

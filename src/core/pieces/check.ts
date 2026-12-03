import { PIECE_MAX_BYTES, type Piece } from "./schema";

export type PieceRejection =
  | "too-large"
  | "external-load"
  | "forbidden-element"
  | "forbidden-api"
  | "custom-cursor"
  | "navigation"
  | "computed-global";

export type PieceCheckResult =
  | { ok: true }
  | { ok: false; reasons: { code: PieceRejection; detail: string }[] };

/** UTF-8 byte length by code-point arithmetic (no TextEncoder, no Buffer). */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return bytes;
}

const LOAD_ATTRS = new Set([
  "src",
  "href",
  "xlink:href",
  "action",
  "formaction",
  "srcset",
  "poster",
  "data",
]);

const TAG = /<[a-zA-Z][^\s>/]*(?:"[^"]*"|'[^']*'|[^'">])*>/g;
const ATTR = /([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi;

const ELEMENTS: [RegExp, string][] = [
  [/<base\b/i, "<base>"],
  [/<link\b/i, "<link>"],
  [/<iframe\b/i, "<iframe>"],
  [/<frame\b/i, "<frame>"],
  [/<object\b/i, "<object>"],
  [/<embed\b/i, "<embed>"],
  [/<meta\b[^>]*\bhttp-equiv\b/i, "<meta http-equiv>"],
];

const NAMED_APIS = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "sendBeacon",
  "importScripts",
  "Worker",
  "SharedWorker",
  "indexedDB",
  "localStorage",
  "sessionStorage",
  "caches",
  "opener",
];

const APIS: [RegExp, string][] = [
  ...NAMED_APIS.map((n): [RegExp, string] => [new RegExp(`\\b${n}\\b`), n]),
  [/\bimport\s*\(/, "import("],
  [/\bdocument\s*\.\s*cookie\b/, "document.cookie"],
  [/\bnavigator\s*\.\s*serviceWorker\b/, "navigator.serviceWorker"],
  [/\bwindow\s*\.\s*open\b/, "window.open"],
  [/(?<![\w$-])top\s*\./, "top."],
  [/(?<![\w$-])parent\s*\.(?!\s*postMessage\b)/, "parent."],
];

const NAVIGATION: [RegExp, string][] = [
  [/\blocation\b/, "location"],
  [/\bhistory\s*\./, "history."],
  [/\bnavigation\s*\./, "navigation."],
  [/\bdocument\s*\.\s*domain\b/, "document.domain"],
];

// Labels avoid the literal text so the repository's own cursor scan stays clean.
const CURSORS: [RegExp, string][] = [
  [/cursor\s*:\s*url\(/i, "cursor set to a url"],
  [/cursor\s*:\s*none/i, "cursor hidden"],
];

const COMPUTED = /\b(window|self|globalThis|document|frames)\s*\[/g;

const isLocal = (value: string): boolean => {
  const v = value.trim().toLowerCase();
  return v.startsWith("data:") || v.startsWith("#");
};

/** Pure textual scan of the whole `html`; collects every reason (Requirement 8.6). */
export function pieceCheck(piece: Piece): PieceCheckResult {
  const html = piece.html;
  const reasons: { code: PieceRejection; detail: string }[] = [];
  const seen = new Set<string>();
  const add = (code: PieceRejection, detail: string) => {
    const key = `${code}\u0000${detail}`;
    if (seen.has(key)) return;
    seen.add(key);
    reasons.push({ code, detail });
  };

  const bytes = utf8Length(html);
  if (bytes > PIECE_MAX_BYTES) {
    add("too-large", `html is ${bytes} bytes; the limit is ${PIECE_MAX_BYTES}`);
  }

  for (const tag of html.match(TAG) ?? []) {
    for (const m of tag.matchAll(ATTR)) {
      const name = (m[1] ?? "").toLowerCase();
      const value = m[2] ?? m[3] ?? m[4] ?? "";
      if (LOAD_ATTRS.has(name) && !isLocal(value)) {
        add("external-load", `attribute ${name}="${value.slice(0, 80)}"`);
      }
    }
  }
  for (const m of html.matchAll(CSS_URL)) {
    const arg = m[1] ?? m[2] ?? m[3] ?? "";
    if (!isLocal(arg)) add("external-load", `css url(${arg.slice(0, 80)})`);
  }
  if (/@import\b/i.test(html)) add("external-load", "@import");

  for (const [re, label] of ELEMENTS) {
    if (re.test(html)) add("forbidden-element", label);
  }
  for (const [re, label] of APIS) {
    if (re.test(html)) add("forbidden-api", label);
  }
  for (const [re, label] of CURSORS) {
    if (re.test(html)) add("custom-cursor", label);
  }
  for (const [re, label] of NAVIGATION) {
    if (re.test(html)) add("navigation", label);
  }
  for (const m of html.matchAll(COMPUTED)) add("computed-global", `${m[1]}[`);

  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}

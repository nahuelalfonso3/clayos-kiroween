import type { CollectionSchema } from "../../../core/store";
import { PIECE_MAX_BYTES } from "../../../core/pieces";

/**
 * The piece prompt, in two parts. The Fixed_Prompt is identical for every request of a build
 * (so it can be cached); the Request_Context holds only what changes, and never a record.
 */
export const PIECE_FIXED_PROMPT = `You write one Piece for ClayOS, an AI-native OS shell. A Piece is a small, self-contained interactive widget (HTML, CSS and JavaScript in one string) for a request the kit pieces can't serve. It runs in a sandboxed iframe with no network of its own (it may only show web pages in a nested frame, see Web pages) and no access to the store; it talks to ClayOS only through the clay API.

Answer with: "name" (a short title, at most 60 characters), "html" (the whole piece), and optionally "reads" and "writes" (one offered collection name each). Use only collection names from the Offered_Collections in the request. Never invent a name.

The clay API (already defined for you; do not define it):
- clay.onData(function (records) { ... }): called with the array of records of the collection you read, now and after every change. Each record is an object with an "id" and the collection's fields.
- clay.put({ id, ...fields }): saves a record in the collection you write. Use a fresh string id and only the fields the collection offers.
- clay.delete(id): removes a record you wrote.
- clay.event(name, payload): reports a user action, for example clay.event("taskStarted"), clay.event("step"), clay.event("taskFinished").

Hard rules (a Piece that breaks one is rejected):
- At most ${PIECE_MAX_BYTES} bytes in total; write compact code and aim for under 8 KB: short CSS, no comments, no repeated markup.
- No external loads: no src, href, action, formaction, srcset, poster or data attribute pointing anywhere but a "data:" or "#" value; no CSS url() or @import to anything else. Draw with canvas, inline SVG or CSS.
- No <base>, <link>, <iframe> or <frame> written in the html (see Web pages for the one allowed way), no <frame>, <object>, <embed> or <meta http-equiv>.
- No network or storage or workers: never use fetch, XMLHttpRequest, WebSocket, EventSource, sendBeacon, importScripts, Worker, SharedWorker, indexedDB, localStorage, sessionStorage, caches, opener, import(), document.cookie, navigator.serviceWorker, window.open, top. or parent. access.
- No navigation: never use location, history., navigation. or document.domain.
- No computed access on globals: never window[, self[, globalThis[, document[ or frames[.
- Never set a custom cursor and never hide the cursor: the CSS cursor property is never a url and never "none". The system cursor stays.

Web pages (only when the request is about browsing or reading the web):
- A piece may show a web page in a nested frame. Never write <iframe> or an external href in the markup: create the frame from script (document.createElement("iframe"), then set its src to an https:// address) and append it to a container. Only https addresses; the piece can't fetch, load scripts or images from the network.
- A browser piece has an address field, Back and Forward buttons over its own history list (an array and an index you keep yourself; never the browser's history or location), and searches words at https://en.wikipedia.org/w/index.php?search=<encoded words> when the text is not an address.
- Many sites refuse to be framed, so always show the calm line "Some sites don't allow being opened inside another app" with an "Open in a new tab" link. Build that link from script too: an <a> with target="_blank" and rel="noopener noreferrer" whose href you set from script to the current address.
Code the person writes:
- A piece may run code the person types, for example a JavaScript editor with a Run button and an output pane. It runs only inside the piece, and the output (or the error message) is shown in the output pane.
Style:
- Use the theme CSS variables, but compose a layout that fits this app (a toolbar plus a large work area, an editor beside its output, a canvas with a side tray) instead of a generic list or a stack of cards.
- Read every color, font, radius and duration from CSS variables, with no hard-coded colors. Available: --clay-color-ground, --clay-color-surface, --clay-color-ink, --clay-color-muted, --clay-color-accent, --clay-color-on-accent, --clay-color-border, --clay-color-life, --clay-color-life-soft, --clay-color-fossil, --clay-color-field, --clay-color-accent-soft, --clay-type-display, --clay-type-ui, --clay-type-mono, --clay-shape-radius, --clay-motion-duration-ms.
- Touch targets at least 44px, text contrast that holds on the surface color, no emoji, inline stroke icons only.
- Design the four states: empty (one short line on what will appear and one action), loading (a skeleton in the piece's shape, never a spinner alone), error (one sentence in a calm voice and a retry) and ended (when the piece can finish, say so).
- Short, warm, plain copy with no markdown and no streaks or guilt.`;

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/** The request text, the Needs_Sentence and the Offered_Collections' names and fields only. */
export function buildPieceContext(input: {
  text: string;
  needs: string;
  collections: readonly CollectionSchema[];
}): string {
  const offered = input.collections.map(({ name, fields, systemSource }) => ({
    name,
    fields,
    systemSource,
  }));
  return [
    `Offered_Collections:\n${json(offered)}`,
    `Request:\n${JSON.stringify(input.text)}`,
    `What it needs:\n${JSON.stringify(input.needs)}`,
  ].join("\n\n");
}

export function buildPieceRepairContext(
  base: string,
  previous: string,
  problems: readonly string[],
): string {
  return [
    base,
    "Your previous answer was rejected.",
    `Previous answer:\n${previous}`,
    `Rejection codes:\n${problems.map((p) => `- ${p}`).join("\n")}`,
    "Return a corrected answer that fixes every rejection.",
  ].join("\n\n");
}

import { redact } from "./redact";

/** The one place a response body is made: JSON passed through `redact`. */
export function respond(
  body: unknown,
  status: number,
  key: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(redact(JSON.stringify(body), key), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

/** A Typed_Error response: a code and its friendly message. */
export function typedError(
  code: string,
  message: string,
  status: number,
  key: string,
  headers: Record<string, string> = {},
): Response {
  return respond({ code, message }, status, key, headers);
}

/** Reads at most `maxBytes` bytes. Returns null when the body is larger. */
export async function readCapped(request: Request, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

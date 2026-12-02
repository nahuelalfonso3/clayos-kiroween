import { encode } from "uqr";

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Inline SVG QR code. Pure and offline: runs at build time, colors come from CSS variables. */
export function qrSvg(
  text: string,
  opts: { quietZone?: number; label?: string } = {},
): string {
  const quietZone = Math.max(4, Math.floor(opts.quietZone ?? 4));
  const label = opts.label ?? "";
  const { data, size } = encode(text, { ecc: "M" });
  const total = size + quietZone * 2;
  let d = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[y][x]) d += `M${x + quietZone} ${y + quietZone}h1v1h-1z`;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" role="img" ` +
    `aria-label="${escapeAttr(label)}" shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="var(--clay-color-surface)"/>` +
    `<path d="${d}" fill="var(--clay-color-ink)"/></svg>`
  );
}

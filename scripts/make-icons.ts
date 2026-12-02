// Run by hand: `npm run make-icons`. Renders the PNG icons in public/ from public/icon.svg.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

export const ICONS = [
  { file: "icon-192.png", size: 192 },
  { file: "icon-512.png", size: 512 },
  { file: "icon-maskable-512.png", size: 512 },
  { file: "apple-touch-icon-180.png", size: 180 },
] as const;

const publicDir = fileURLToPath(new URL("../public/", import.meta.url));

async function main(): Promise<void> {
  const svg = await readFile(`${publicDir}icon.svg`);
  for (const { file, size } of ICONS) {
    // The SVG has an opaque full-bleed ground, so every size (maskable and Apple) is square and opaque.
    const png = await sharp(svg, { density: 384 }).resize(size, size).png().toBuffer();
    await writeFile(`${publicDir}${file}`, png);
    console.log(`wrote public/${file} (${size}x${size})`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();

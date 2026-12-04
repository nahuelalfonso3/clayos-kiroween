import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./global.css', import.meta.url), 'utf8');

/** Returns the body of the first block that starts at `open` (index of "{"). */
function blockBody(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(open + 1, i);
  }
  return source.slice(open + 1);
}

describe('global.css focus ring', () => {
  it('keeps the :focus-visible rule inside @layer base, so utilities can override it', () => {
    const layerAt = css.indexOf('@layer base');
    expect(layerAt).toBeGreaterThanOrEqual(0);
    const body = blockBody(css, css.indexOf('{', layerAt));
    expect(body).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid/);
    // No unlayered copy outside the layer.
    const outside = css.replace(`{${body}}`, '');
    expect(outside).not.toMatch(/(^|\n):focus-visible\s*\{/);
  });
});

/**
 * Small readers for the boot page's HTML, shared by the two boot page test files
 * (`_index.test.ts` and `_index.build.test.ts`). The `_` prefix keeps Astro from
 * treating this file as a route.
 *
 * The page's markup is fixed and tiny, so plain regular expressions are enough
 * and no DOM library is needed. Every reader throws when the part it looks for is
 * missing, so a test never passes by comparing two `undefined` values.
 */

/** Name to value for each custom property declared in the page's inline `:root` rule. */
export type Declarations = Record<string, string>;

/** The inner text of every `<style>` element, in document order. */
export function styleBlocks(html: string): string[] {
  return [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1] ?? "");
}

/**
 * Parses a `:root { ... }` rule made of `--name: value;` lines into a record.
 * Throws when the rule has any other shape, a duplicate name, or anything but
 * custom properties inside it.
 */
export function parseRootRule(rule: string): Declarations {
  const match = /^:root\s*\{([\s\S]*)\}\s*$/.exec(rule.trim());
  if (!match) throw new Error("Not a single :root rule");
  const declarations: Declarations = {};
  for (const line of (match[1] ?? "").split("\n").filter((entry) => entry.trim() !== "")) {
    const declaration = /^\s*(--[a-z0-9-]+):\s*(.+);\s*$/.exec(line);
    if (!declaration) throw new Error(`Not a custom property declaration: ${JSON.stringify(line)}`);
    const name = declaration[1] ?? "";
    const value = declaration[2] ?? "";
    if (name in declarations) throw new Error(`Duplicate declaration of ${name}`);
    declarations[name] = value;
  }
  return declarations;
}

/**
 * The declarations of the page's own inline rule: the one `<style>` element whose
 * text starts with `:root {`. A production build may inline small stylesheets as
 * extra `<style>` elements, so other elements are ignored here.
 */
export function inlineRootDeclarations(html: string): Declarations {
  const rules = styleBlocks(html).filter((block) => block.startsWith(":root {"));
  if (rules.length !== 1) throw new Error(`Expected exactly one inline :root rule, found ${rules.length}`);
  return parseRootRule(rules[0] ?? "");
}

/** The attributes and the full inner markup of `<body>`. */
export function bodyOf(html: string): { attributes: string; inner: string } {
  const match = /<body\b([^>]*)>([\s\S]*)<\/body>/.exec(html);
  if (!match) throw new Error("No <body> element");
  return { attributes: match[1] ?? "", inner: match[2] ?? "" };
}

/** The text of the `<title>` element. */
export function titleOf(html: string): string {
  const match = /<title>([\s\S]*?)<\/title>/.exec(html);
  if (!match) throw new Error("No <title> element");
  return match[1] ?? "";
}

/** The `content` attribute of `<meta name="...">`. */
export function metaContent(html: string, name: string): string {
  for (const tag of html.matchAll(/<meta\b[^>]*>/g)) {
    if (new RegExp(`\\bname="${name}"`).test(tag[0])) {
      const content = /\bcontent="([^"]*)"/.exec(tag[0]);
      if (content) return content[1] ?? "";
    }
  }
  throw new Error(`No <meta name="${name}"> with a content attribute`);
}

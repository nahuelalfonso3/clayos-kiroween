/**
 * Source scans for `npm run validate` (Requirements 2.1, 2.3, 12.4, 14.3, 14.7).
 *
 * Pure functions over `{ path, content }[]`. Each one filters the files it
 * applies to by path, so the caller (`scripts/validate.ts`) can hand over every
 * text file it read. They return findings (file, reason, optional 1-based line),
 * sorted by file, then line, then reason, with duplicates removed. No file I/O,
 * no `process`, no clock, no randomness.
 *
 * Path contract: repo-relative, `/` separators (for example `src/core/store/a.ts`).
 * Paths are normalized defensively (`\` becomes `/`, `./` and `..` are collapsed),
 * and findings report the normalized path.
 *
 *  - `findCustomCursors`: every file under `src/` (any extension). Plain text match
 *    with the SAME pattern as the `no-custom-cursor` hook, so comments and strings
 *    count. One difference by design: the hook greps line by line, this scan matches
 *    the whole text, so `cursor:` and `none` split over two lines (valid CSS) is
 *    caught too.
 *  - `findCoreBoundaryViolations`: `src/core/**` files with extension `.ts`, `.tsx`,
 *    `.js`, `.mjs`, `.cjs`, `.mts` or `.cts`, parsed with the TypeScript compiler API.
 *  - `findDeterminismViolations`: the same files, except `src/core/time/**`.
 *  - `findKitBoundaryViolations`: `src/kit/**` code files (tests included). Flags
 *    module references that resolve into `src/shell`, `src/ai` or `src/core/store`,
 *    using the same module-reference walk as the core boundary scan.
 *
 * Core boundary rules
 *  - Module references flagged: static imports (`import type` and `import { type X }`
 *    included, because a type import still couples the core to the target),
 *    re-exports (`export * from`, `export { x } from`), `import x = require()`,
 *    `import("...")` calls, `import("...")` type nodes and `require("...")` calls.
 *    Only string-literal specifiers can be checked; `import(variable)` cannot be.
 *  - Forbidden targets: `react`, `react-dom` and their subpaths (`react/jsx-runtime`),
 *    and anything that resolves into `src/shell/`, `src/kit/`, `src/ai/` or
 *    `src/pages/`. Relative specifiers resolve against the importing file's directory.
 *    Root-relative forms (`src/shell/x`, `/src/shell/x`) and the conventional `@/`
 *    and `~/` aliases for `src/` are resolved too. Every other bare package
 *    (`zod`, `typescript`) and Node built-ins (`node:fs`) are allowed: the spec
 *    forbids only React and the other layers.
 *  - Globals flagged: `document`, `window`, `navigator`, `localStorage`,
 *    `sessionStorage`, `indexedDB` and `fetch`, when they are free identifiers in
 *    value position (calls, references, `typeof document !== "undefined"` guards,
 *    shorthand `{ document }`). Also `globalThis.<name>`, `self.<name>`,
 *    `globalThis["<name>"]` and `const { fetch } = globalThis`. `window.<name>` is
 *    already covered by the `window` identifier itself.
 *  - Not flagged: property names (`obj.document`, `{ document: 1 }`, class members,
 *    interface members), declarations, import and export specifier names, labels,
 *    type-only positions (`typeof fetch` inside a type annotation, type references),
 *    and everything inside comments, strings and JSDoc, because the scan reads the
 *    AST and not the text.
 *
 * Shadowing trade-off (pragmatic, on purpose)
 *  A name counts as "declared" when the file declares it anywhere: variable,
 *  parameter of a function that has a body, function, class, enum, namespace, import
 *  binding, or destructured binding. References to a declared name are never
 *  flagged, wherever they appear in the file. This avoids false positives on a local
 *  called `window` or a parameter called `document` without building a scope
 *  analysis. The cost is a false negative: a file that declares `fetch` in one
 *  function and calls the global `fetch` in another is not flagged. Parameters of
 *  signature-only declarations (function types, interface methods, overloads) are
 *  not declarations, so they do not hide anything. Class and interface MEMBER names
 *  never count as declarations either: a method called `fetch` does not shadow the
 *  global inside the file.
 *
 * Determinism rules (outside `src/core/time/`)
 *  Flags calls: `Date.now()`, `Math.random()` (also `Math["random"]()`) and
 *  `new Date()` with no arguments (also `new Date` without parentheses).
 *  `new Date(0)`, `new Date("2026-01-01")` and `new Date(x)` are fine, and so is
 *  `performance.now()` (not in the spec). Only calls are flagged, as the spec says,
 *  so a bare `Date.now` reference and an alias (`const now = Date.now`) are not.
 *  `Date` and `Math` are ignored when the file declares them itself.
 *
 * Test files under `src/core/` are scanned like any other core file.
 */

import { posix } from "node:path";
import ts from "typescript";

/** A text file handed to a scan. `path` is repo-relative with `/` separators. */
export interface SourceFile {
  readonly path: string;
  readonly content: string;
}

/** One problem found by a scan. `line` is 1-based and present for AST and text findings. */
export interface Finding {
  readonly file: string;
  readonly reason: string;
  readonly line?: number;
}

/** Same pattern as the `no-custom-cursor` hook (`.kiro/hooks/no-custom-cursor.json`). */
const CUSTOM_CURSOR_PATTERN = /cursor:\s*(url\(|none)|cursor-none/g;

const CORE_PREFIX = "src/core/";
const TIME_PREFIX = "src/core/time/";
const CORE_EXTENSION = /\.(?:ts|tsx|js|mjs|cjs|mts|cts)$/;

/** Layers the core must never depend on, as directories under `src/`. */
const FORBIDDEN_LAYERS = ["shell", "kit", "ai", "pages"] as const;

/** DOM and network globals the core must not use. */
const FORBIDDEN_GLOBALS: ReadonlySet<string> = new Set([
  "document",
  "window",
  "navigator",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "fetch",
]);

/** Objects that expose the globals as members (`globalThis.fetch`). `window` is handled as an identifier. */
const GLOBAL_OBJECTS: ReadonlySet<string> = new Set(["globalThis", "self"]);

function normalizePath(path: string): string {
  return posix.normalize(path.replaceAll("\\", "/"));
}

function isCoreSource(path: string): boolean {
  return path.startsWith(CORE_PREFIX) && CORE_EXTENSION.test(path);
}

/** Findings sorted by file, then line (none first), then reason, without duplicates. */
function sortAndDedupe(findings: readonly Finding[]): Finding[] {
  const unique = new Map<string, Finding>();
  for (const finding of findings) {
    unique.set(`${finding.file}\u0000${finding.line ?? ""}\u0000${finding.reason}`, finding);
  }
  const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...unique.values()].sort(
    (a, b) =>
      compare(a.file, b.file) || (a.line ?? 0) - (b.line ?? 0) || compare(a.reason, b.reason),
  );
}

// ---------------------------------------------------------------------------
// Custom cursor scan (text)
// ---------------------------------------------------------------------------

/** Files under `src/` or `public/` (Requirement 15.8) that set a custom cursor: `cursor: url(`, `cursor: none` or `cursor-none`. */
export function findCustomCursors(files: readonly SourceFile[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const path = normalizePath(file.path);
    if (!path.startsWith("src/") && !path.startsWith("public/")) continue;
    for (const match of file.content.matchAll(CUSTOM_CURSOR_PATTERN)) {
      const line = file.content.slice(0, match.index).split("\n").length;
      const text = match[0].replace(/\s+/g, " ");
      findings.push({
        file: path,
        line,
        reason: `sets a custom cursor ("${text}"); ClayOS keeps the system cursor`,
      });
    }
  }
  return sortAndDedupe(findings);
}

// ---------------------------------------------------------------------------
// AST helpers shared by the core scans
// ---------------------------------------------------------------------------

interface ParsedCoreFile {
  readonly path: string;
  readonly sourceFile: ts.SourceFile;
  /** Names the file declares somewhere. See "Shadowing trade-off" above. */
  readonly declared: ReadonlySet<string>;
}

function parseCoreFile(path: string, content: string): ParsedCoreFile {
  const sourceFile = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
  return { path, sourceFile, declared: collectDeclaredNames(sourceFile) };
}

/** Visits every node except JSDoc, which is comment text and never code. */
function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

function lineOf(sourceFile: ts.SourceFile, node: ts.Node): number {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

/** `obj.name` or `obj["name"]`: the accessed name when it is statically known. */
function accessedName(
  node: ts.PropertyAccessExpression | ts.ElementAccessExpression,
): string | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return ts.isIdentifier(node.name) ? node.name.text : undefined;
  }
  return ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : undefined;
}

function addBindingNames(name: ts.BindingName, names: Set<string>): void {
  if (ts.isIdentifier(name)) {
    names.add(name.text);
    return;
  }
  for (const element of name.elements) {
    if (!ts.isOmittedExpression(element)) addBindingNames(element.name, names);
  }
}

function hasBody(node: ts.Node): boolean {
  return "body" in node && node.body !== undefined;
}

/** Collects the names the file declares anywhere (variables, parameters, functions, classes, imports, ...). */
function collectDeclaredNames(sourceFile: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  walk(sourceFile, (node) => {
    if (ts.isVariableDeclaration(node)) {
      addBindingNames(node.name, names);
    } else if (ts.isParameter(node)) {
      // A parameter of a function type, interface method or overload declares nothing.
      if (hasBody(node.parent)) addBindingNames(node.name, names);
    } else if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isClassDeclaration(node) ||
      ts.isClassExpression(node) ||
      ts.isEnumDeclaration(node)
    ) {
      if (node.name) names.add(node.name.text);
    } else if (ts.isModuleDeclaration(node)) {
      if (ts.isIdentifier(node.name)) names.add(node.name.text);
    } else if (ts.isImportClause(node)) {
      if (node.name) names.add(node.name.text);
    } else if (
      ts.isNamespaceImport(node) ||
      ts.isImportSpecifier(node) ||
      ts.isImportEqualsDeclaration(node)
    ) {
      names.add(node.name.text);
    }
  });
  return names;
}

// ---------------------------------------------------------------------------
// Core boundary scan (AST)
// ---------------------------------------------------------------------------

function isReactSpecifier(specifier: string): boolean {
  return (
    specifier === "react" ||
    specifier === "react-dom" ||
    specifier.startsWith("react/") ||
    specifier.startsWith("react-dom/")
  );
}

/** The repo-relative path a specifier points to, or `null` when it is a plain package or built-in. */
function resolveRepoPath(importer: string, specifier: string): string | null {
  if (specifier === "." || specifier === ".." || specifier.startsWith("./") || specifier.startsWith("../")) {
    return posix.join(posix.dirname(importer), specifier);
  }
  if (specifier.startsWith("/")) return posix.normalize(specifier.slice(1));
  if (specifier.startsWith("@/") || specifier.startsWith("~/")) {
    return posix.normalize(`src/${specifier.slice(2)}`);
  }
  return posix.normalize(specifier);
}

/** Why a specifier is forbidden in the core, or `null` when it is allowed. */
function forbiddenSpecifierReason(importer: string, specifier: string): string | null {
  if (isReactSpecifier(specifier)) return "the core must not depend on React";
  const resolved = resolveRepoPath(importer, specifier);
  if (resolved === null) return null;
  const layer = FORBIDDEN_LAYERS.find(
    (name) => resolved === `src/${name}` || resolved.startsWith(`src/${name}/`),
  );
  return layer === undefined ? null : `it resolves into src/${layer}/, which the core must not depend on`;
}

/** Whether `id` is a value reference to a global-looking name, as opposed to a name, key or type. */
function isValueReference(id: ts.Identifier): boolean {
  const parent = id.parent;
  // `obj.document`: only the left side is a reference.
  if (ts.isPropertyAccessExpression(parent)) return parent.expression === id;
  // Keys and member names: `{ document: 1 }`, class and interface members, enum members, JSX attributes.
  if (
    ts.isPropertyAssignment(parent) ||
    ts.isPropertyDeclaration(parent) ||
    ts.isPropertySignature(parent) ||
    ts.isMethodDeclaration(parent) ||
    ts.isMethodSignature(parent) ||
    ts.isGetAccessorDeclaration(parent) ||
    ts.isSetAccessorDeclaration(parent) ||
    ts.isEnumMember(parent) ||
    ts.isJsxAttribute(parent)
  ) {
    return parent.name !== id;
  }
  // Declarations: only an initializer (a default value) is a reference.
  if (ts.isBindingElement(parent) || ts.isParameter(parent) || ts.isVariableDeclaration(parent)) {
    return parent.initializer === id;
  }
  if (ts.isFunctionLike(parent) || ts.isClassLike(parent)) return parent.name !== id;
  if (ts.isTypePredicateNode(parent)) return parent.parameterName !== id;
  // Never a runtime reference: import and export names, qualified type names, labels,
  // type names, type queries, tuple member names, JSX tag names.
  return !(
    ts.isImportClause(parent) ||
    ts.isImportSpecifier(parent) ||
    ts.isNamespaceImport(parent) ||
    ts.isImportEqualsDeclaration(parent) ||
    ts.isExportSpecifier(parent) ||
    ts.isNamespaceExport(parent) ||
    ts.isQualifiedName(parent) ||
    ts.isLabeledStatement(parent) ||
    ts.isBreakOrContinueStatement(parent) ||
    ts.isTypeReferenceNode(parent) ||
    ts.isTypeQueryNode(parent) ||
    ts.isTypeParameterDeclaration(parent) ||
    ts.isInterfaceDeclaration(parent) ||
    ts.isTypeAliasDeclaration(parent) ||
    ts.isEnumDeclaration(parent) ||
    ts.isModuleDeclaration(parent) ||
    ts.isNamedTupleMember(parent) ||
    ts.isJsxOpeningElement(parent) ||
    ts.isJsxSelfClosingElement(parent) ||
    ts.isJsxClosingElement(parent)
  );
}

function globalReason(name: string): string {
  return name === "fetch"
    ? 'uses the global "fetch"; the core never does network I/O'
    : `uses the global "${name}"; the core never touches the DOM or browser storage`;
}

/** One module reference in a file: the node to locate it by, how it is written, and its string specifier. */
interface ModuleReference {
  readonly node: ts.Node;
  readonly verb: string;
  readonly specifier: string;
}

/**
 * Every module reference with a string-literal specifier: static imports (type imports
 * included), re-exports, `import x = require()`, `import()` calls and type nodes, and
 * `require()` calls. Shared by the core and kit boundary scans.
 */
function listModuleReferences(sourceFile: ts.SourceFile): ModuleReference[] {
  const references: ModuleReference[] = [];
  const add = (node: ts.Node, verb: string, specifier: string): void => {
    references.push({ node, verb, specifier });
  };

  walk(sourceFile, (node) => {
    if (ts.isImportDeclaration(node)) {
      if (ts.isStringLiteralLike(node.moduleSpecifier)) {
        add(node.moduleSpecifier, "imports", node.moduleSpecifier.text);
      }
    } else if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
        add(node.moduleSpecifier, "re-exports from", node.moduleSpecifier.text);
      }
    } else if (ts.isImportEqualsDeclaration(node)) {
      const reference = node.moduleReference;
      if (ts.isExternalModuleReference(reference) && ts.isStringLiteralLike(reference.expression)) {
        add(reference.expression, "requires", reference.expression.text);
      }
    } else if (ts.isImportTypeNode(node)) {
      if (ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal)) {
        add(node.argument.literal, "imports a type from", node.argument.literal.text);
      }
    } else if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      const callee = node.expression;
      if (first && ts.isStringLiteralLike(first)) {
        if (callee.kind === ts.SyntaxKind.ImportKeyword) {
          add(first, "dynamically imports", first.text);
        } else if (ts.isIdentifier(callee) && callee.text === "require") {
          // Not subject to the shadowing rule: `const require = createRequire(...)` is still a require.
          add(first, "requires", first.text);
        }
      }
    }
  });

  return references;
}

function scanBoundary(file: ParsedCoreFile): Finding[] {
  const { path, sourceFile, declared } = file;
  const findings: Finding[] = [];

  for (const { node, verb, specifier } of listModuleReferences(sourceFile)) {
    const why = forbiddenSpecifierReason(path, specifier);
    if (why !== null) {
      findings.push({ file: path, line: lineOf(sourceFile, node), reason: `${verb} "${specifier}": ${why}` });
    }
  }

  const reportGlobal = (node: ts.Node, name: string): void => {
    findings.push({ file: path, line: lineOf(sourceFile, node), reason: globalReason(name) });
  };

  walk(sourceFile, (node) => {
    // Global use.
    if (ts.isIdentifier(node)) {
      if (FORBIDDEN_GLOBALS.has(node.text) && !declared.has(node.text) && isValueReference(node)) {
        reportGlobal(node, node.text);
      }
    } else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const target = node.expression;
      const name = accessedName(node);
      if (
        name !== undefined &&
        FORBIDDEN_GLOBALS.has(name) &&
        ts.isIdentifier(target) &&
        GLOBAL_OBJECTS.has(target.text) &&
        !declared.has(target.text)
      ) {
        reportGlobal(node, name);
      }
    } else if (ts.isObjectBindingPattern(node)) {
      // `const { fetch } = globalThis`
      const declaration = node.parent;
      const source = ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined;
      if (source && ts.isIdentifier(source) && GLOBAL_OBJECTS.has(source.text) && !declared.has(source.text)) {
        for (const element of node.elements) {
          const key = element.propertyName ?? element.name;
          const name = ts.isIdentifier(key) ? key.text : ts.isStringLiteralLike(key) ? key.text : undefined;
          if (name !== undefined && FORBIDDEN_GLOBALS.has(name)) reportGlobal(element, name);
        }
      }
    }
  });

  return findings;
}

/**
 * Core modules that break the import boundary: React, `src/shell/`, `src/kit/`, `src/ai/` or
 * `src/pages/` imports, and direct DOM, browser storage or `fetch` use (Requirements 2.1, 2.3).
 */
export function findCoreBoundaryViolations(files: readonly SourceFile[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const path = normalizePath(file.path);
    if (!isCoreSource(path)) continue;
    findings.push(...scanBoundary(parseCoreFile(path, file.content)));
  }
  return sortAndDedupe(findings);
}

// ---------------------------------------------------------------------------
// Kit boundary scan (AST)
// ---------------------------------------------------------------------------

const KIT_PREFIX = "src/kit/";

/** Directories under `src/` that kit pieces must never depend on. */
const KIT_FORBIDDEN_TARGETS = ["src/shell", "src/ai", "src/core/store"] as const;

/**
 * Kit files that depend on `src/shell/`, `src/ai/` or `src/core/store/` (Requirement 10.3).
 * Kit pieces render a block and emit events; they never reach the shell, the AI clients or
 * the store. Applies to `src/kit/**` files with a code extension, test files included.
 * Type imports count, and so do relative, rooted and `@/` or `~/` specifiers.
 */
export function findKitBoundaryViolations(files: readonly SourceFile[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const path = normalizePath(file.path);
    if (!path.startsWith(KIT_PREFIX) || !CORE_EXTENSION.test(path)) continue;
    const sourceFile = ts.createSourceFile(path, file.content, ts.ScriptTarget.Latest, true);
    for (const { node, verb, specifier } of listModuleReferences(sourceFile)) {
      const resolved = resolveRepoPath(path, specifier);
      if (resolved === null) continue;
      const target = KIT_FORBIDDEN_TARGETS.find((dir) => resolved === dir || resolved.startsWith(`${dir}/`));
      if (target === undefined) continue;
      findings.push({
        file: path,
        line: lineOf(sourceFile, node),
        reason: `${verb} "${specifier}": it resolves into ${target}/, which kit pieces must not depend on (they emit events and write requests instead)`,
      });
    }
  }
  return sortAndDedupe(findings);
}

// ---------------------------------------------------------------------------
// Core determinism scan (AST)
// ---------------------------------------------------------------------------

function scanDeterminism(file: ParsedCoreFile): Finding[] {
  const { path, sourceFile, declared } = file;
  const findings: Finding[] = [];
  const report = (node: ts.Node, reason: string): void => {
    findings.push({ file: path, line: lineOf(sourceFile, node), reason });
  };

  walk(sourceFile, (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) {
        const target = callee.expression;
        const name = accessedName(callee);
        if (ts.isIdentifier(target) && !declared.has(target.text)) {
          if (target.text === "Date" && name === "now") {
            report(node, "calls Date.now(); read time through an injected Clock (only src/core/time/ reads the wall clock)");
          } else if (target.text === "Math" && name === "random") {
            report(node, "calls Math.random(); use an injected seeded Random (only src/core/time/ may generate entropy)");
          }
        }
      }
    } else if (ts.isNewExpression(node)) {
      if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === "Date" &&
        !declared.has("Date") &&
        (node.arguments?.length ?? 0) === 0
      ) {
        report(node, "calls new Date() with no arguments; read time through an injected Clock (only src/core/time/ reads the wall clock)");
      }
    }
  });

  return findings;
}

/**
 * Core files outside `src/core/time/` that read the wall clock or entropy directly:
 * `Date.now()`, `new Date()` with no arguments and `Math.random()` (Requirements 12.4, 14.7).
 */
export function findDeterminismViolations(files: readonly SourceFile[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const path = normalizePath(file.path);
    if (!isCoreSource(path) || path.startsWith(TIME_PREFIX)) continue;
    findings.push(...scanDeterminism(parseCoreFile(path, file.content)));
  }
  return sortAndDedupe(findings);
}

// ---------------------------------------------------------------------------
// API key name scan (text)
// ---------------------------------------------------------------------------

const API_KEY_NAME = "ANTHROPIC_API_KEY";
const API_PREFIX = "src/pages/api/";

/**
 * Lines of files under `src/` but outside `src/pages/api/` that contain `ANTHROPIC_API_KEY`
 * (Requirements 14.5, 20.4). Only server endpoints may name the key; the browser never
 * talks to the provider. Plain text match, so comments and strings count.
 */
export function findApiKeyNameOutsideApi(files: readonly SourceFile[]): Finding[] {
  const findings: Finding[] = [];
  for (const file of files) {
    const path = normalizePath(file.path);
    if (!path.startsWith("src/") || path.startsWith(API_PREFIX)) continue;
    file.content.split("\n").forEach((text, index) => {
      if (text.includes(API_KEY_NAME)) {
        findings.push({
          file: path,
          line: index + 1,
          reason: `names ${API_KEY_NAME}; only src/pages/api/ may read the provider key`,
        });
      }
    });
  }
  return sortAndDedupe(findings);
}

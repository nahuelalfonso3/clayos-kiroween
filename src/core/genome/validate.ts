import type { z } from "zod";
import { AppGenomeSchema, type AppGenome } from "./schema";

/**
 * Readable validation results for the app genome (Requirements 3.3, 3.5, 3.9, 3.11).
 *
 * `toFieldErrors` is deliberately generic over any Zod error: the visual genome
 * module and `scripts/validate.ts` reuse it so every schema in ClayOS reports
 * failures in the same shape.
 */

/** One failing field and the reason it failed. */
export type FieldError = {
  /**
   * Dotted path to the failing field, with array indices as numbers:
   * `blocks.0.type`, `end.message`, `blocks.0.piece`. A failure on the value
   * itself (not on one of its fields) has the path {@link ROOT_PATH}.
   */
  path: string;
  /** A short, human-readable reason. Never a JSON dump. */
  message: string;
};

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: FieldError[] };

/**
 * The `path` of an error about the whole value, such as "expected an object,
 * received a string". An empty string would be invisible in a list of errors,
 * so the root is spelled out.
 */
export const ROOT_PATH = "(root)";

/** Renders a Zod path as a dotted string; the empty path is {@link ROOT_PATH}. */
function formatPath(path: readonly PropertyKey[]): string {
  return path.length === 0 ? ROOT_PATH : path.map(String).join(".");
}

function quote(value: unknown): string {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

/** A readable reason for one issue that is not an `unrecognized_keys` issue. */
function describeIssue(issue: z.core.$ZodIssue): string {
  // A block `type` (or any discriminator) that is missing or not one of the
  // allowed values. Zod reports this at the discriminator's own path.
  if (issue.code === "invalid_union" && "options" in issue && issue.options !== undefined) {
    return `Missing or invalid value; expected one of: ${issue.options.map(quote).join(", ")}`;
  }
  return issue.message;
}

/**
 * Flattens a Zod error into one {@link FieldError} per failing path.
 *
 * - Paths are dotted (`blocks.0.type`); the root is {@link ROOT_PATH}.
 * - An `unrecognized_keys` issue becomes one error per unknown key, at the
 *   issue's parent path plus the key (`blocks.0` + `piece` = `blocks.0.piece`).
 * - Several issues on the same path are merged into one error, their reasons
 *   joined with `; `, so a field is named once. Order follows the first time
 *   each path is seen, which is the schema's own order, so output is stable.
 *
 * It never throws and does not mutate the error.
 */
export function toFieldErrors(error: z.core.$ZodError): FieldError[] {
  const reasonsByPath = new Map<string, string[]>();

  const add = (path: readonly PropertyKey[], message: string): void => {
    const key = formatPath(path);
    const reasons = reasonsByPath.get(key);
    if (reasons === undefined) {
      reasonsByPath.set(key, [message]);
    } else if (!reasons.includes(message)) {
      reasons.push(message);
    }
  };

  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        add([...issue.path, key], `Unknown field ${quote(key)} is not allowed here`);
      }
    } else {
      add(issue.path, describeIssue(issue));
    }
  }

  return [...reasonsByPath].map(([path, reasons]) => ({ path, message: reasons.join("; ") }));
}

/**
 * Parses and validates an app genome (format 1).
 *
 * Never throws. On failure it returns every failing field with its reason, not
 * just the first (Requirement 3.9). A block `type` outside the nine allowed
 * values reports at `blocks.<i>.type` (3.3); a field outside the format reports
 * at its own path, such as `blocks.0.piece` for a `piece` on a non-custom block
 * (3.5, 3.11).
 */
export function parseAppGenome(input: unknown): ValidationResult<AppGenome> {
  try {
    const result = AppGenomeSchema.safeParse(input);
    if (result.success) return { ok: true, value: result.data };
    return { ok: false, errors: toFieldErrors(result.error) };
  } catch (cause) {
    // Hostile input (a throwing getter, a self-referencing object) can make
    // Zod itself throw. Callers still get a result, never an exception.
    const reason = cause instanceof Error ? cause.message : "unknown error";
    return { ok: false, errors: [{ path: ROOT_PATH, message: `The genome could not be checked: ${reason}` }] };
  }
}

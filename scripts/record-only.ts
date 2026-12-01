// Pure parser for the record-cache `--only=<group>` flag. No imports.

export const RECORD_GROUPS = ["births", "mutations", "visual"] as const; // also the recording order
export type RecordGroup = (typeof RECORD_GROUPS)[number];

export type RecordOnlyResult =
  | { ok: true; groups: RecordGroup[] }
  | { ok: false; error: { code: "invalid_only"; message: string } };

const ACCEPTED = "Accepted values: births, mutations, visual. Nothing was requested or written.";

function invalid(problem: string): RecordOnlyResult {
  return { ok: false, error: { code: "invalid_only", message: `${problem} ${ACCEPTED}` } };
}

export function parseRecordOnly(argv: readonly string[]): RecordOnlyResult {
  if (argv.length === 0) return { ok: true, groups: [...RECORD_GROUPS] };

  const onlyCount = argv.filter((a) => a === "--only" || a.startsWith("--only=")).length;
  if (onlyCount > 1) return invalid("The --only flag was given more than once.");

  const arg = argv[0] as string;
  if (argv.length > 1) {
    const other = argv.find((a) => a !== "--only" && !a.startsWith("--only="));
    if (other !== undefined) return invalid(`Unknown argument "${other}".`);
  }

  if (!arg.startsWith("--only=")) {
    if (arg === "--only") return invalid("The --only flag needs a value.");
    return invalid(`Unknown argument "${arg}".`);
  }

  const value = arg.slice("--only=".length);
  if (value === "") return invalid("The --only flag needs a value.");
  const group = RECORD_GROUPS.find((g) => g === value);
  if (group === undefined) return invalid(`Unknown --only value "${value}".`);
  return { ok: true, groups: [group] };
}

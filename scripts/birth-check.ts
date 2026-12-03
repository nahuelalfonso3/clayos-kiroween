/**
 * `npm run birth-check`: sends the 30 requests of `src/demo/requests.json` through
 * `handleBirth` in-process and scores the answers (clayos-birth Requirement 21).
 *
 * It uses the real Anthropic_Adapter, an empty Response_Cache and a fresh usage store per
 * request, so the cache, the rate limit, the daily caps and the demo ceiling never apply.
 * `main(env, deps)` takes the environment as a parameter, so tests pass an empty env and
 * never read `.env`. This file never imports `import.meta.glob` modules.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseAppGenome } from "../src/core/genome/validate";
import { DEMO_PROFILE_ID } from "../src/core/store";
import { systemClock, type Clock } from "../src/core/time/clock";
import { createRandom, type Random } from "../src/core/time/random";
import { DEMO_STORE_SCHEMA } from "../src/demo/store-schema";
import type { AiProvider } from "../src/pages/api/_ai/ai-provider";
import { createAnthropicAdapter } from "../src/pages/api/_ai/anthropic-adapter";
import { readServerEnv } from "../src/pages/api/_ai/server-env";
import { InMemoryUsageStore } from "../src/pages/api/_guard/usage-store";
import { BirthAnswerSchema, type Classification } from "../src/pages/api/_birth/birth-answer";
import { handleBirth } from "../src/pages/api/_birth/handle-birth";
import { RequestsFileSchema, type RequestsFile } from "../src/pages/api/_birth/requests-file";

/** Fraction of answers that must both validate and match the expected Classification. */
export const PASS_RATIO = 0.9;

/** Largest share of answers allowed to repeat the single most common block-type sequence. */
export const MAX_REPEAT_SHARE = 0.3;
/** The look props of task 22.1; a block using one of them counts as using a new prop. */
const NEW_PROPS = ["title", "kind", "goal", "style", "layout", "accentField", "submitLabel"] as const;
/** The part of a genome the variety score reads. */
export interface VarietyInput {
  blocks: ReadonlyArray<{ type: string; props: Record<string, unknown> }>;
  accent?: string | undefined;
}
export interface VarietyEntry {
  /** Block types in order, for example `form > list`. */
  sequence: string;
  /** New props used, as `type.prop`, plus `accent` for the app accent. */
  props: string[];
}
export interface VarietyReport {
  total: number;
  entries: VarietyEntry[];
  /** The most common sequence ("" when there are no answers) and how many answers have it. */
  topSequence: string;
  topCount: number;
  /** `topCount / total`, 0 when there are no answers. */
  share: number;
  passed: boolean;
}
/** Pure: scores how varied the block-type sequences of the born genomes are. */
export function scoreVariety(genomes: ReadonlyArray<VarietyInput>): VarietyReport {
  const entries: VarietyEntry[] = genomes.map((genome) => {
    const props: string[] = [];
    for (const block of genome.blocks) {
      for (const key of NEW_PROPS) if (key in block.props) props.push(`${block.type}.${key}`);
    }
    if (genome.accent !== undefined) props.push("accent");
    return { sequence: genome.blocks.map((b) => b.type).join(" > "), props };
  });
  const tally = new Map<string, number>();
  for (const entry of entries) tally.set(entry.sequence, (tally.get(entry.sequence) ?? 0) + 1);
  let topSequence = "";
  let topCount = 0;
  for (const [sequence, count] of tally) {
    if (count > topCount) {
      topSequence = sequence;
      topCount = count;
    }
  }
  const share = entries.length === 0 ? 0 : topCount / entries.length;
  return { total: entries.length, entries, topSequence, topCount, share, passed: share <= MAX_REPEAT_SHARE };
}
export function formatVariety(report: VarietyReport): string[] {
  const lines = ["Variety report:"];
  report.entries.forEach((entry, i) => {
    lines.push(`  ${i + 1}. ${entry.sequence}${entry.props.length > 0 ? ` | props: ${entry.props.join(", ")}` : ""}`);
  });
  const percent = Math.round(report.share * 100);
  lines.push(
    `  most common sequence: ${report.topSequence === "" ? "-" : report.topSequence} (${report.topCount} of ${report.total}, ${percent}%, allowed up to ${Math.round(MAX_REPEAT_SHARE * 100)}%)`,
    report.passed ? "Variety: pass" : "Variety: fail",
  );
  return lines;
}
export interface BirthCheckDeps {
  /** Defaults to the Anthropic_Adapter built from the env. */
  ai?: AiProvider;
  /** Defaults to `src/demo/requests.json`. */
  requests?: RequestsFile;
  clock?: Clock;
  random?: Random;
  print?: (line: string) => void;
}

export interface RequestOutcome {
  text: string;
  expected: Classification;
  /** Null when the handler did not return a valid answer. */
  classification: Classification | null;
  origin: string | null;
  /** A Born_Answer's genome passed `parseAppGenome`; true for a not-yet answer; false when unanswered. */
  valid: boolean;
  matched: boolean;
}

export interface BirthCheckReport {
  total: number;
  counts: Record<Classification, number>;
  fallbackTemplates: number;
  unanswered: number;
  allGenomesValid: boolean;
  matches: number;
  good: number;
  outcomes: RequestOutcome[];
  variety: VarietyReport;
  passed: boolean;
}

function loadRequests(): RequestsFile {
  const path = resolve(process.cwd(), "src/demo/requests.json");
  return RequestsFileSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

export function formatBirthCheck(report: BirthCheckReport): string[] {
  const percent = report.total === 0 ? 0 : Math.round((report.good / report.total) * 100);
  return [
    `Birth check: ${report.total} requests`,
    `  buildable: ${report.counts["buildable"]}`,
    `  partly buildable: ${report.counts["partly buildable"]}`,
    `  not yet: ${report.counts["not yet"]}`,
    `  unanswered: ${report.unanswered}`,
    `  fallback-template answers: ${report.fallbackTemplates}`,
    `  every genome passed parseAppGenome: ${report.allGenomesValid ? "yes" : "no"}`,
    `  matched the expected classification: ${report.matches} of ${report.total}`,
    `  validated and matched: ${report.good} of ${report.total} (${percent}%, needs ${Math.round(PASS_RATIO * 100)}%)`,
    report.passed ? "Result: pass" : "Result: fail",
  ];
}

/** Runs the check. Returns the process exit code. */
export async function main(
  env: Record<string, string | undefined>,
  deps: BirthCheckDeps = {},
): Promise<number> {
  const print = deps.print ?? ((line: string) => console.log(line));
  const serverEnv = readServerEnv(env);
  if (serverEnv.apiKey === "") {
    print("ANTHROPIC_API_KEY is empty or unset. Set it in .env or the environment, then run again.");
    return 1;
  }

  const requests = deps.requests ?? loadRequests();
  const clock = deps.clock ?? systemClock;
  const random = deps.random ?? createRandom(clock.now().getTime());
  const ai = deps.ai ?? createAnthropicAdapter({ env: serverEnv });

  const counts: Record<Classification, number> = {
    buildable: 0,
    "partly buildable": 0,
    "not yet": 0,
  };
  const outcomes: RequestOutcome[] = [];
  let fallbackTemplates = 0;
  const bornGenomes: VarietyInput[] = [];

  for (const item of requests) {
    const response = await handleBirth(
      new Request("http://birth-check.local/api/birth", {
        method: "POST",
        body: JSON.stringify({
          text: item.text,
          profileId: DEMO_PROFILE_ID,
          collections: DEMO_STORE_SCHEMA,
        }),
      }),
      {
        env: serverEnv,
        clock,
        random,
        // A fresh store per request: the guards always allow.
        usage: new InMemoryUsageStore(),
        ai,
        cache: [],
        log: () => undefined,
        ip: "birth-check",
      },
    );

    let outcome: RequestOutcome = {
      text: item.text,
      expected: item.expect,
      classification: null,
      origin: null,
      valid: false,
      matched: false,
    };
    try {
      const parsed = BirthAnswerSchema.safeParse(await response.json());
      if (response.status === 200 && parsed.success) {
        const answer = parsed.data;
        const valid = answer.classification === "not yet" ? true : parseAppGenome(answer.genome).ok;
        counts[answer.classification] += 1;
        if (answer.classification !== "not yet") bornGenomes.push(answer.genome);
        if (answer.origin === "fallback-template") fallbackTemplates += 1;
        outcome = {
          ...outcome,
          classification: answer.classification,
          origin: answer.origin,
          valid,
          matched: answer.classification === item.expect,
        };
      }
    } catch {
      // An unreadable body counts as unanswered.
    }
    outcomes.push(outcome);
    print(
      `  ${outcome.matched ? "ok  " : "diff"} ${outcome.classification ?? "unanswered"} (expected ${item.expect}) ${outcome.origin ?? "-"}: ${item.text}`,
    );
  }

  const unanswered = outcomes.filter((o) => o.classification === null).length;
  const good = outcomes.filter((o) => o.valid && o.matched).length;
  const variety = scoreVariety(bornGenomes);
  const report: BirthCheckReport = {
    total: outcomes.length,
    counts,
    fallbackTemplates,
    unanswered,
    allGenomesValid: unanswered === 0 && outcomes.every((o) => o.valid),
    matches: outcomes.filter((o) => o.matched).length,
    good,
    outcomes,
    variety,
    passed: outcomes.length > 0 && good / outcomes.length >= PASS_RATIO && variety.passed,
  };
  for (const line of formatVariety(variety)) print(line);
  for (const line of formatBirthCheck(report)) print(line);
  return report.passed ? 0 : 1;
}

const invoked = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) {
  main(process.env).then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      console.error("birth-check stopped on an unexpected error.");
      process.exitCode = 1;
    },
  );
}

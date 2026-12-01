import { EnvironmentRecordSchema, loadEnvironmentState, toEnvironmentRecord } from "../environments/records";
import type { EnvironmentState } from "../environments/types";
import type { StoreRecord } from "../store";
import type { VisualGeneration, VisualLineage } from "../visual/lineage";
import { DEFAULT_VISUAL_ID, diffVisualRecords, loadLineage, toVisualRecords } from "../visual/visual-records";
import { generationChain } from "./facts";
import { applyPlan, mergePlans } from "./plan";
import type { MemoryOptions, ProfileRecords, RecordPlan, RecordRef } from "./types";

const EMPTY: RecordPlan = { removes: [], puts: [] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** Rewrite the Environment_State, or return an empty plan when none is stored. */
function rewriteState(
  records: ProfileRecords,
  opts: MemoryOptions,
  change: (state: EnvironmentState) => EnvironmentState | null,
): RecordPlan {
  const stored = records.environment.find((r) => EnvironmentRecordSchema.safeParse(r).success);
  if (stored === undefined) return EMPTY;
  const next = change(loadEnvironmentState([stored], opts.now));
  if (next === null) return EMPTY;
  return { removes: [], puts: [{ collection: "environment", record: toEnvironmentRecord(next) }] };
}

function planAppHabit(records: ProfileRecords, species: string, environment: string): RecordPlan {
  const removes: RecordRef[] = records["environment-use"]
    .filter((r) => r["species"] === species && r["environment"] === environment)
    .map((r) => ({ collection: "environment-use", id: r.id }));
  return { removes, puts: [] };
}

function planAppRule(records: ProfileRecords, species: string, opts: MemoryOptions): RecordPlan {
  return rewriteState(records, opts, (state) => {
    if (!Object.hasOwn(state.appRules, species)) return null;
    const appRules = Object.fromEntries(Object.entries(state.appRules).filter(([key]) => key !== species));
    return { ...state, appRules };
  });
}

function planLookHabit(records: ProfileRecords, slot: string, opts: MemoryOptions): RecordPlan {
  return rewriteState(records, opts, (state) => {
    if (slot === "home") return { ...state, homeLook: null };
    if (slot !== "study" && slot !== "night") return null;
    const { [slot]: _removed, ...lookHabits } = state.lookHabits;
    return { ...state, lookHabits };
  });
}

function planLookProposal(records: ProfileRecords, proposalRecordId: string, opts: MemoryOptions): RecordPlan {
  const proposal = records.visuals.find((r) => r.id === proposalRecordId && r["kind"] === "proposal");
  if (proposal === undefined) return EMPTY;

  const before = loadLineage(opts.shipped, records.visuals);
  const doomed = new Set(
    typeof proposal["generationId"] === "string"
      ? generationChain(before.generations, proposal["generationId"]).map((g) => g.genome.id)
      : [],
  );

  const byId = new Map(before.generations.map((g) => [g.genome.id, g]));
  let currentId = before.currentId;
  if (doomed.has(currentId)) {
    // Nearest remaining ancestor of the current generation by first-parent chain.
    const seen = new Set<string>();
    let id: string | undefined = byId.get(currentId)?.genome.parents[0];
    currentId = DEFAULT_VISUAL_ID;
    while (id !== undefined && !seen.has(id)) {
      seen.add(id);
      const ancestor: VisualGeneration | undefined = byId.get(id);
      if (ancestor === undefined) break;
      if (!doomed.has(id)) {
        currentId = id;
        break;
      }
      id = ancestor.genome.parents[0];
    }
  }

  const generations = before.generations
    .filter((g) => !doomed.has(g.genome.id))
    .map((g): VisualGeneration => {
      if (g.genome.id !== currentId || g.status === "current") return g;
      const { replacedAt: _r, cause: _c, ...rest } = g;
      return { ...rest, status: "current" };
    });
  const after: VisualLineage = {
    generations,
    currentId,
    history: before.history,
    proposals: before.proposals.filter(
      (p) => !(p.at === proposal["at"] && p.pattern === proposal["pattern"]),
    ),
  };

  const diff = diffVisualRecords(
    toVisualRecords(before, opts.shipped),
    toVisualRecords(after, opts.shipped),
  );
  const removes = new Set(diff.removes);
  removes.add(proposalRecordId);
  return {
    removes: [...removes].map((id): RecordRef => ({ collection: "visuals", id })),
    puts: diff.puts.map((record) => ({ collection: "visuals", record })),
  };
}

function planLookSignal(records: ProfileRecords, signalId: string, opts: MemoryOptions): RecordPlan {
  if (!records["look-signals"].some((r) => r.id === signalId)) return EMPTY;
  const own: RecordPlan = { removes: [{ collection: "look-signals", id: signalId }], puts: [] };
  const proposals = records.visuals.filter(
    (r) =>
      r["kind"] === "proposal" && Array.isArray(r["signalIds"]) && (r["signalIds"] as unknown[]).includes(signalId),
  );
  // Plan the proposals one after another, each against the records the earlier plans leave behind,
  // so a later plan never re-puts a generation an earlier plan removed.
  const plans: RecordPlan[] = [own];
  let current = applyPlan(records, own);
  for (const p of proposals) {
    if (!current.visuals.some((r) => r.id === p.id)) continue;
    const plan = planLookProposal(current, p.id, opts);
    plans.push(plan);
    current = applyPlan(current, plan);
  }
  const merged = mergePlans(...plans);
  const removed = new Set(merged.removes.map((ref) => `${ref.collection}\u0000${ref.id}`));
  return {
    removes: merged.removes,
    puts: merged.puts.filter((put) => !removed.has(`${put.collection}\u0000${put.record.id}`)),
  };
}

function planFitnessPattern(records: ProfileRecords, species: string, opts: MemoryOptions): RecordPlan {
  const removes: RecordRef[] = records.tasks
    .filter((r) => r["species"] === species)
    .map((r) => ({ collection: "tasks", id: r.id }));
  const puts: { collection: "selections" | "specimens"; record: StoreRecord }[] = [];

  const decided = records.selections.filter(
    (r) => r["species"] === species && r["forgotten"] !== true && isObject(r["incumbentSummary"]),
  );
  for (const sel of decided) {
    const reason = isObject(sel["reason"]) ? sel["reason"] : {};
    puts.push({
      collection: "selections",
      record: {
        id: sel.id,
        species: sel["species"],
        mode: sel["mode"],
        at: sel["at"],
        incumbentId: sel["incumbentId"],
        candidateId: sel["candidateId"],
        survivorId: sel["survivorId"],
        fossilId: sel["fossilId"],
        fitnessMode: sel["fitnessMode"],
        forgotten: true,
        reason: { metric: reason["metric"] },
        sentence: opts.t("memory.forgotten.selection"),
      } as StoreRecord,
    });
  }

  const specimens = records.specimens.filter((r) => r["kind"] === "specimen");
  const allSelections = records.selections.filter((r) => r["species"] === species);
  for (const sp of specimens) {
    const cause = sp["cause"];
    if (sp["species"] !== species || !isObject(cause) || cause["kind"] !== "lost") continue;
    const sel = allSelections.filter((s) => s["fossilId"] === sp.id).sort((a, b) => String(b["at"]).localeCompare(String(a["at"])))[0];
    const survivor = sel === undefined ? undefined : specimens.find((s) => s.id === sel["survivorId"]);
    const fromSentence = /\d+/.exec(typeof cause["sentence"] === "string" ? cause["sentence"] : "")?.[0];
    const version = survivor?.["version"];
    const other = typeof version === "number" ? version : (fromSentence ?? "");
    puts.push({
      collection: "specimens",
      record: {
        ...sp,
        cause: {
          kind: "lost",
          sentence: opts.t("evolution.cause.lost", { other, sentence: opts.t("memory.forgotten.cause") }),
        },
      },
    });
  }
  return { removes, puts };
}

/** The exact records to remove and rewrite so nothing of the fact's Evidence or Derived_Items survives. */
export function planDeletion(records: ProfileRecords, factId: string, opts: MemoryOptions): RecordPlan {
  const split = factId.indexOf(":");
  if (split < 0) return EMPTY;
  const kind = factId.slice(0, split);
  const rest = factId.slice(split + 1);
  if (rest === "") return EMPTY;
  switch (kind) {
    case "app-habit": {
      const cut = rest.lastIndexOf(":");
      if (cut <= 0) return EMPTY;
      return planAppHabit(records, rest.slice(0, cut), rest.slice(cut + 1));
    }
    case "app-rule":
      return planAppRule(records, rest, opts);
    case "look-habit":
      return planLookHabit(records, rest, opts);
    case "look-signal":
      return planLookSignal(records, rest, opts);
    case "look-proposal":
      return planLookProposal(records, rest, opts);
    case "fitness-pattern":
      return planFitnessPattern(records, rest, opts);
    default:
      return EMPTY;
  }
}

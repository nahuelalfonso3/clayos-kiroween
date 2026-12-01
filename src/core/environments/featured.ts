import { addLocalDays, localDateKey } from "../time/local-time";
import { ENVIRONMENT_CONFIG, type EnvironmentConfig } from "./config";
import type { AppRule, EnvironmentId } from "./types";

export interface EnvironmentUse {
  species: string;
  environment: EnvironmentId;
  day: string;
  count: number;
  lastAt: string;
}

/** Counted Tasks per species and Environment inside the window of the last `withinDays` local days. */
function countedUses(
  uses: readonly EnvironmentUse[],
  now: Date,
  timeZone: string,
  config: EnvironmentConfig,
): Map<string, Map<EnvironmentId, number>> {
  const today = localDateKey(now, timeZone);
  const first = addLocalDays(today, -(config.appHabit.withinDays - 1));
  const counts = new Map<string, Map<EnvironmentId, number>>();
  for (const use of uses) {
    if (use.day < first || use.day > today) continue;
    let byEnv = counts.get(use.species);
    if (!byEnv) {
      byEnv = new Map();
      counts.set(use.species, byEnv);
    }
    byEnv.set(use.environment, (byEnv.get(use.environment) ?? 0) + use.count);
  }
  return counts;
}

/** A habit is a species and a non-Everyday Environment with enough counted Tasks. */
export function appHabits(
  uses: readonly EnvironmentUse[],
  now: Date,
  timeZone: string,
  config: EnvironmentConfig = ENVIRONMENT_CONFIG,
): Map<string, Set<EnvironmentId>> {
  const habits = new Map<string, Set<EnvironmentId>>();
  for (const [species, byEnv] of countedUses(uses, now, timeZone, config)) {
    for (const [environment, count] of byEnv) {
      if (environment === "everyday" || count < config.appHabit.tasks) continue;
      const set = habits.get(species) ?? new Set<EnvironmentId>();
      set.add(environment);
      habits.set(species, set);
    }
  }
  return habits;
}

export function featuredApps(input: {
  environment: EnvironmentId;
  uses: readonly EnvironmentUse[];
  rules: Readonly<Record<string, AppRule>>;
  installed: readonly { species: string; environments: readonly string[] }[];
  now: Date;
  timeZone: string;
  config?: EnvironmentConfig;
}): string[] {
  const { environment, uses, rules, installed, now, timeZone } = input;
  const config = input.config ?? ENVIRONMENT_CONFIG;
  if (environment === "everyday") return [];

  const counts = countedUses(uses, now, timeZone, config);
  const habits = appHabits(uses, now, timeZone, config);
  const order = new Map(installed.map((app, index) => [app.species, index]));
  const countOf = (species: string): number => counts.get(species)?.get(environment) ?? 0;
  const sorted = (species: string[]): string[] =>
    [...species].sort(
      (a, b) => countOf(b) - countOf(a) || (order.get(a) ?? 0) - (order.get(b) ?? 0),
    );
  const ruleOf = (species: string): AppRule | undefined =>
    Object.hasOwn(rules, species) ? rules[species] : undefined;

  const species = installed.map((app) => app.species);
  const excluded = (s: string): boolean => {
    const rule = ruleOf(s);
    return rule !== undefined && rule.environment !== environment;
  };

  const groups = [
    species.filter((s) => ruleOf(s)?.environment === environment),
    species.filter((s) => !excluded(s) && habits.get(s)?.has(environment) === true),
    installed
      .filter((app) => !excluded(app.species) && app.environments.includes(environment))
      .map((app) => app.species),
  ];

  const placed = new Set<string>();
  const result: string[] = [];
  for (const group of groups) {
    for (const s of sorted(group)) {
      if (placed.has(s)) continue;
      placed.add(s);
      result.push(s);
    }
  }
  return result;
}

import { genomeContentKey } from "../../evolution/content-key";
import type { MutationCache, MutationCacheEntry } from "../../evolution/mutation-cache";
import type { AppGenome } from "../../genome/schema";

/**
 * Test fixtures for the simulation: the three Demo_Genomes built in code (same blocks as
 * `src/demo/genomes/`, so the Genome_Content_Keys match) and one Mutation_Cache_Entry for each.
 * `src/core` never imports `src/demo`, so the content is repeated here on purpose.
 */

const BORN = "2026-11-23T08:00:00Z";

const WORKOUT_STEPS = [
  "Jumping jacks",
  "Wall sit",
  "Push-ups",
  "Abdominal crunches",
  "Step-ups onto a chair",
  "Squats",
  "Triceps dips on a chair",
  "Plank",
  "High knees",
  "Lunges",
  "Push-ups with rotation",
  "Side plank",
];

const workoutSteps = WORKOUT_STEPS.flatMap((label, index) => {
  const work = { label, seconds: 30, hint: "Go at a pace you can hold." };
  const next = WORKOUT_STEPS[index + 1];
  return next === undefined ? [work] : [work, { label: "Rest", seconds: 10, hint: `Next: ${next}` }];
});

export const FIXTURE_GENOMES: readonly AppGenome[] = [
  {
    format: 1,
    id: "7-minute-workout-v1",
    species: "7-minute-workout",
    gen: 1,
    parents: [],
    born: BORN,
    request: "A 7-minute workout that moves on by itself",
    purpose: "Finish a full workout without watching the clock",
    environments: ["any"],
    blocks: [{ id: "workout", type: "timer", props: { autoAdvance: true, steps: workoutSteps } }],
    end: { when: "timerDone", message: "Workout done. Nice work." },
    locked: [],
    hypothesis: null,
  },
  {
    format: 1,
    id: "spending-v1",
    species: "spending",
    gen: 1,
    parents: [],
    born: BORN,
    request: "Track what I spend",
    purpose: "Log an expense and see the week's total",
    environments: ["any"],
    blocks: [
      {
        id: "log",
        type: "form",
        props: { fields: [{ name: "entry", kind: "free-text", placeholder: "Coffee 180" }] },
        writes: "expenses",
      },
      { id: "total", type: "text", props: { template: "This week: {{sum expenses.amount week}}" }, reads: "expenses" },
      { id: "week", type: "chart", props: { days: 7, field: "amount" }, reads: "expenses" },
      { id: "list", type: "list", props: { groupBy: "day" }, reads: "expenses" },
    ],
    locked: [],
    hypothesis: null,
  },
  {
    format: 1,
    id: "dev-news-v1",
    species: "dev-news",
    gen: 1,
    parents: [],
    born: BORN,
    request: "Tech news without the feed",
    purpose: "Know what matters in tech today in under two minutes",
    environments: ["any"],
    blocks: [
      { id: "intro", type: "text", props: { template: "{{count news today}} stories worth your time" }, reads: "news" },
      {
        id: "digest",
        type: "cards",
        props: { limit: 7, fields: ["title", "summary", "source"], markAsRead: true },
        reads: "news",
      },
    ],
    end: { when: "allRead", message: "You're up to date." },
    locked: [],
    hypothesis: null,
  },
];

const RECORDED_AT = "2026-11-30T20:00:00.000Z";

function entry(genome: AppGenome, proposal: MutationCacheEntry["proposal"]): MutationCacheEntry {
  return {
    contentKey: genomeContentKey(genome),
    genomeId: genome.id,
    proposal,
    recordedWith: "fixture",
    recordedAt: RECORDED_AT,
  };
}

const byId = (id: string): AppGenome => FIXTURE_GENOMES.find((g) => g.id === id) as AppGenome;

/** One proposal per Demo_Genome; each passes `applyMutation` on its genome. */
export const FIXTURE_CACHE: MutationCache = [
  entry(byId("7-minute-workout-v1"), {
    operator: {
      op: "addBlock",
      at: 0,
      block: {
        id: "setup-note",
        type: "text",
        props: { template: "Grab a chair and find a bit of wall space first.", locale: "en" },
      },
    },
    hypothesis: "A short note about the chair and wall up front should stop pauses when the person has to fetch gear.",
    nickname: "Chair and wall heads-up",
  }),
  entry(byId("spending-v1"), {
    operator: { op: "moveBlock", blockId: "list", to: 2 },
    hypothesis: "Putting the day-by-day list right under the total should cut scrolling and reopens.",
    nickname: "Entries first",
  }),
  entry(byId("dev-news-v1"), {
    operator: { op: "changeProp", blockId: "digest", key: "limit", value: 5 },
    hypothesis: "Showing 5 stories instead of 7 should shorten the scroll and let the digest finish sooner.",
    nickname: "Top five",
  }),
];

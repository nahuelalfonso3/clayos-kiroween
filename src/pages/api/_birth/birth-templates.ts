import { AppGenomeSchema, type AppGenome } from "../../../core/genome";
import { APP_TYPES, type AppType } from "./model-output-schema";

/**
 * One Birth_Template per App_Type: a valid genome the model adapts instead of
 * inventing a layout. Pure data, built with `AppGenomeSchema.parse` at module
 * load so an invalid template fails at import time. Only the kit pieces.
 * This module imports nothing from src/shell, src/kit or src/ai.
 */

const BORN = "2026-01-01T00:00:00.000Z";

function template(
  type: AppType,
  purpose: string,
  blocks: unknown[],
  extra: Record<string, unknown> = {},
): AppGenome {
  return AppGenomeSchema.parse({
    format: 1,
    id: `${type}-v1`,
    species: type,
    gen: 1,
    parents: [],
    born: BORN,
    request: "",
    purpose,
    environments: ["any"],
    blocks,
    ...extra,
    locked: [],
    hypothesis: null,
  });
}

export const BIRTH_TEMPLATES: Record<AppType, AppGenome> = {
  tracker: template("tracker", "Log an entry and see how it adds up over the week", [
    {
      id: "log",
      type: "form",
      props: { fields: [{ name: "entry", kind: "free-text", placeholder: "Coffee 180" }] },
      writes: "entries",
    },
    { id: "week", type: "chart", props: { days: 7, field: "amount" }, reads: "entries" },
    { id: "list", type: "list", props: { groupBy: "day" }, reads: "entries" },
  ]),
  log: template("log", "Write something down and find it again", [
    {
      id: "log",
      type: "form",
      props: { fields: [{ name: "entry", kind: "free-text", placeholder: "What happened?" }] },
      writes: "notes",
    },
    { id: "list", type: "list", props: { groupBy: "day" }, reads: "notes" },
  ]),
  timer: template("timer", "Run a timer that moves on by itself", [
    {
      id: "timer",
      type: "timer",
      props: { steps: [{ label: "Focus", seconds: 1500 }, { label: "Rest", seconds: 300 }], autoAdvance: true },
    },
  ]),
  clock: template("clock", "See the time in the places that matter to you", [
    {
      id: "clock",
      type: "clock",
      props: {
        title: "World clock",
        zones: ["America/Montevideo", "America/New_York"],
        labels: ["Montevideo", "New York"],
        hour12: false,
        showSeconds: false,
      },
    },
  ]),
  checklist: template("checklist", "Tick things off until the list is done", [
    {
      id: "add",
      type: "form",
      props: { fields: [{ name: "item", kind: "free-text", placeholder: "Add an item" }] },
      writes: "items",
    },
    { id: "list", type: "list", props: { doneField: "done" }, reads: "items" },
  ], { end: { when: "allDone", message: "All done." } }),
  planner: template("planner", "Add what's coming and see it by day", [
    {
      id: "add",
      type: "form",
      props: {
        fields: [
          { name: "title", kind: "free-text", placeholder: "What's planned?" },
          { name: "date", kind: "date" },
        ],
      },
      writes: "events",
    },
    { id: "calendar", type: "calendar", props: { view: "week" }, reads: "events" },
  ]),
  digest: template("digest", "Know what matters today in under two minutes", [
    { id: "intro", type: "text", props: { template: "{{count news today}} stories worth your time" }, reads: "news" },
    {
      id: "digest",
      type: "cards",
      props: { limit: 7, fields: ["title", "summary", "source"], markAsRead: true },
      reads: "news",
    },
  ], { end: { when: "allRead", message: "You're up to date." } }),
};

// Keeps the record complete if APP_TYPES grows.
for (const type of APP_TYPES) {
  if (!BIRTH_TEMPLATES[type]) throw new Error(`Missing Birth_Template for ${type}`);
}

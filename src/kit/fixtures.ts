import type { Block } from "../core/genome";
import type { KitType } from "../core/genome/kit-types";
import type { KitRecord } from "./types";

/**
 * Gallery fixtures: one sample block and one record set per kit piece.
 * Every instant is a fixed ISO string; nothing here reads the clock.
 */

/** The instant the gallery's fixed Clock returns. */
export const GALLERY_NOW_ISO = "2026-01-14T12:00:00.000Z";

/** The seed of the gallery's Random. */
export const GALLERY_SEED = 42;

function block(type: KitType, props: Record<string, unknown>, reads?: string, writes?: string): Block {
  return {
    id: `sample-${type}`,
    type,
    props,
    ...(reads === undefined ? {} : { reads }),
    ...(writes === undefined ? {} : { writes }),
  } as unknown as Block;
}

export const GALLERY_BLOCKS: Readonly<Record<KitType, Block>> = {
  list: block("list", { fields: ["label", "amount"], groupBy: "day" }, "expenses", "expenses"),
  cards: block("cards", { fields: ["title", "summary", "source"], limit: 5, markAsRead: true }, "news"),
  table: block("table", { columns: ["label", "amount", "at"] }, "expenses"),
  chart: block("chart", { days: 7, field: "amount" }, "expenses"),
  calendar: block("calendar", { view: "week" }, "events"),
  timer: block("timer", {
    steps: [
      { label: "Jumping jacks", seconds: 30, hint: "Keep a steady pace" },
      { label: "Wall sit", seconds: 30, hint: "Back flat against the wall" },
      { label: "Push-ups", seconds: 30, hint: "Elbows close to the body" },
    ],
  }),
  form: block("form", { fields: [{ name: "entry", kind: "free-text", placeholder: "Coffee 180" }] }, undefined, "expenses"),
  text: block("text", { template: "This week: {{sum expenses.amount week}}" }, "expenses"),
  clock: block("clock", {
    zones: ["America/Montevideo", "America/New_York", "Asia/Tokyo"],
    hour12: false,
    showSeconds: false,
  }),
};

const EXPENSES: readonly KitRecord[] = [
  { id: "e1", label: "Coffee", amount: 180, at: "2026-01-14T08:30:00.000Z" },
  { id: "e2", label: "Lunch", amount: 950, at: "2026-01-14T11:15:00.000Z" },
  { id: "e3", label: "Metro", amount: 120, at: "2026-01-13T09:00:00.000Z" },
  { id: "e4", label: "Books", amount: 2400, at: "2026-01-12T17:45:00.000Z" },
  { id: "e5", label: "Groceries", amount: 1300, at: "2026-01-11T18:20:00.000Z" },
  { id: "e6", label: "Coffee", amount: 160, at: "2026-01-10T08:10:00.000Z" },
];

const NEWS: readonly KitRecord[] = [
  { id: "n1", title: "A small database that fits in a page", summary: "A walkthrough of an embedded store.", source: "example.org" },
  { id: "n2", title: "Why property tests find what examples miss", summary: "Generators explore the odd corners.", source: "example.net" },
  { id: "n3", title: "Design tokens as the single source of style", summary: "One file, every theme.", source: "example.com" },
];

const EVENTS: readonly KitRecord[] = [
  { id: "c1", title: "Team sync", at: "2026-01-14T14:00:00.000Z" },
  { id: "c2", label: "Gym", title: "Workout", at: "2026-01-15T07:30:00.000Z" },
  { id: "c3", title: "Dentist", at: "2026-01-16T10:00:00.000Z" },
];

export const GALLERY_RECORDS: Readonly<Record<KitType, readonly KitRecord[]>> = {
  list: EXPENSES,
  cards: NEWS,
  table: EXPENSES,
  chart: EXPENSES,
  calendar: EVENTS,
  timer: [],
  form: [],
  text: EXPENSES,
  clock: [],
};

/** The end message shown by the ended state. */
export const GALLERY_END_MESSAGE = "You're up to date.";

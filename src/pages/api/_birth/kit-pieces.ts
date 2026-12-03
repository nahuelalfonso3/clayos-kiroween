/**
 * The kit pieces and the props each one reads, written once and shared by the birth
 * prompt and the mutation prompt. Changing a byte here changes both Fixed_Prompts.
 */
export const KIT_PIECES = `The kit has nine pieces. Props each piece reads (anything else is ignored):
- list: reads records. props: "fields" (array of field names to show), "groupBy" ("day" groups by day), "doneField" (a boolean field shown as a checkbox), "style" ("checklist" | "compact" | "timeline"; leave it out for the plain list). It removes records when "reads" equals "writes".
- cards: reads records. props: "limit" (number, default 7), "fields" (array; the first is the title), "markAsRead" (boolean), "layout" ("grid" | "stack", default "stack"), "accentField" (a record field shown as a tag on each card).
- table: reads records. props: "columns" (array of field names), "empty" (text shown when there are no rows).
- chart: reads records. props: "days" (number of days, default 7), "field" (numeric field to total per day, default "amount"), "kind" ("bars" default | "line" | "progress"), "goal" (positive number: a dashed target line on bars and line; with "progress" a ring of today's total against the goal).
- calendar: reads records. props: "view" ("week" or "month", default "week").
- timer: needs no collection. props: "steps" (array of { "label": string, "seconds": whole number > 0 }), "autoAdvance" (boolean, default true).
- form: writes records. props: "fields" (array of { "name": string, "kind": "free-text" | "text" | "number" | "date", "placeholder": string }). Use kind "free-text" for a one-line entry such as "Coffee 180".
- text: props: "template" (text; may contain {{count <collection> [today|week]}} and {{sum <collection>.<field> [today|week]}}), "locale" ("en"), "style" ("plain" default | "stat": shows the rendered text as a big number, and the part before the last ": " becomes the label, so "This week: {{sum expenses.amount week}}" reads as label "This week"). Put the collection in the block's "reads".
- clock: needs no collection. props: "zones" (1 to 4 IANA time zone names such as "America/Montevideo"; leave it out for the device's zone), "labels" (one short label per zone), "hour12" (boolean, default false), "showSeconds" (boolean, default false). Use it whenever the person asks for a clock or the time somewhere; a timer counts down, a clock tells the time.
Look props, all optional: every piece accepts "title" (1 to 80 characters, drawn as a heading above the block; use the person's own words). The form also accepts "submitLabel" (1 to 80 characters, replaces "Save").
Records may carry an "at" ISO date, which "today", "week" and the chart use.`;

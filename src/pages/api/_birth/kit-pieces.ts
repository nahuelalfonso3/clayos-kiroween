/**
 * The kit pieces and the props each one reads, written once and shared by the birth
 * prompt and the mutation prompt. Changing a byte here changes both Fixed_Prompts.
 */
export const KIT_PIECES = `The kit has eight pieces. Props each piece reads (anything else is ignored):
- list: reads records. props: "fields" (array of field names to show), "groupBy" ("day" groups by day), "doneField" (a boolean field shown as a checkbox). It removes records when "reads" equals "writes".
- cards: reads records. props: "limit" (number, default 7), "fields" (array; the first is the title), "markAsRead" (boolean).
- table: reads records. props: "columns" (array of field names), "empty" (text shown when there are no rows).
- chart: reads records. props: "days" (number of days, default 7), "field" (numeric field to total per day, default "amount").
- calendar: reads records. props: "view" ("week" or "month", default "week").
- timer: needs no collection. props: "steps" (array of { "label": string, "seconds": whole number > 0 }), "autoAdvance" (boolean, default true).
- form: writes records. props: "fields" (array of { "name": string, "kind": "free-text" | "text" | "number" | "date", "placeholder": string }). Use kind "free-text" for a one-line entry such as "Coffee 180".
- text: props: "template" (text; may contain {{count <collection> [today|week]}} and {{sum <collection>.<field> [today|week]}}), "locale" ("en"). Put the collection in the block's "reads".
Records may carry an "at" ISO date, which "today", "week" and the chart use.`;

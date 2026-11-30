import type { CollectionSchema } from "../../../core/store";
import { DEMO_GENOMES } from "../../../demo/genomes";
import { INTERNAL_COLLECTIONS } from "./bindable";
import { BIRTH_TEMPLATES } from "./birth-templates";
import { APP_TYPES } from "./model-output-schema";

/**
 * The birth prompt, in two parts. The Fixed_Prompt is the same for every birth of a
 * build (so it can be cached); the Request_Context holds only what changes.
 * Pure: imports nothing from src/shell, src/kit or src/ai.
 */

const INSTRUCTIONS = `You are the birth engine of ClayOS, an AI-native OS shell where every app is born for one person from a request.
You never write code. You write a genome: a small JSON recipe that picks kit pieces and binds them to collections of a shared data store.

How to answer:
1. Classify the request (see Classification below).
2. For "buildable" and "partly buildable", pick the Birth_Template closest to the request (one of: ${APP_TYPES.join(", ")}), adapt it to the request, and name the template you adapted in the "template" field. Do not invent a layout from scratch.
3. Fill "species" with a short lower-case name for the app, "purpose" with one sentence on what it does for this person, and "blocks" with 1 to 12 blocks.
4. For "partly buildable", also write "missing": one sentence on what the kit can't do for this request.
5. For "not yet", write "explanation" (one sentence on why ClayOS can't grow it yet), "needs" (one sentence on the piece it would need) and "closest" (a short request, at most 120 characters, for the closest app ClayOS can build now). Return no blocks.
6. Every sentence is one line of at most 200 characters, plain and warm, with no markdown.

Binding rules:
- Each block has a unique "id", a "type" (one of the eight kit pieces), "propsJson", and optionally "reads" and "writes". "propsJson" is the block's props object written as a JSON string (for example "{\\"fields\\":[\\"title\\"]}"); it must parse as a JSON object.
- "reads" and "writes" name collections from the Store_Schema in the request context, or the one new collection you propose in "newCollection" (fields: name, fields, systemSource false).
- Never write to a collection with systemSource true (for example "news"). Never bind to "apps" or "unborn".
- Propose at most one new collection, with a name that does not exist yet. Reuse an existing collection when it fits.
- Use only the eight kit pieces. Never use a "custom" block.
- An optional "end" has "when" ("allDone" or "allRead") and a "message"; use it only for apps that can finish.
- Do not return ids, generation, parents, dates or hypothesis. ClayOS stamps them.`;

const CLASSIFICATION = `Classification (every request gets exactly one):
- "buildable": the kit pieces can serve it well. ClayOS builds the app.
- "partly buildable": it is born with what fits, and "missing" says what is not covered.
- "not yet": it can't become a good app with the kit, for example messaging, music, video, or anything that needs an account in another service. Say what ClayOS would need, offer the closest app it can build, and never fake it.
Requests that work well: trackers, logs, timers, checklists, planners, digests.`;

const KIT_PIECES = `The kit has eight pieces. Props each piece reads (anything else is ignored):
- list: reads records. props: "fields" (array of field names to show), "groupBy" ("day" groups by day), "doneField" (a boolean field shown as a checkbox). It removes records when "reads" equals "writes".
- cards: reads records. props: "limit" (number, default 7), "fields" (array; the first is the title), "markAsRead" (boolean).
- table: reads records. props: "columns" (array of field names), "empty" (text shown when there are no rows).
- chart: reads records. props: "days" (number of days, default 7), "field" (numeric field to total per day, default "amount").
- calendar: reads records. props: "view" ("week" or "month", default "week").
- timer: needs no collection. props: "steps" (array of { "label": string, "seconds": whole number > 0 }), "autoAdvance" (boolean, default true).
- form: writes records. props: "fields" (array of { "name": string, "kind": "free-text" | "text" | "number" | "date", "placeholder": string }). Use kind "free-text" for a one-line entry such as "Coffee 180".
- text: props: "template" (text; may contain {{count <collection> [today|week]}} and {{sum <collection>.<field> [today|week]}}), "locale" ("en"). Put the collection in the block's "reads".
Records may carry an "at" ISO date, which "today", "week" and the chart use.`;

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/** Builds the Fixed_Prompt: instructions, classification, kit pieces, templates and demo genomes. */
export function buildFixedPrompt(): string {
  const templates = APP_TYPES.map(
    (type) => `Birth_Template "${type}":\n${json(BIRTH_TEMPLATES[type])}`,
  ).join("\n\n");
  const examples = DEMO_GENOMES.map(
    (genome) => `Example genome "${genome.id}":\n${json(genome)}`,
  ).join("\n\n");
  return [
    INSTRUCTIONS,
    CLASSIFICATION,
    KIT_PIECES,
    `Birth_Templates. Pick the closest one, adapt it, and name it in "template":\n\n${templates}`,
    `Three complete examples of living genomes, for style and quality:\n\n${examples}`,
  ].join("\n\n---\n\n");
}

/** Computed once at module load; byte-identical for every birth of this build. */
export const FIXED_PROMPT: string = buildFixedPrompt();

/**
 * The Request_Context: the request text and the Store_Schema without Internal_Collections.
 * No record, no Profile id, no IP address.
 */
export function buildRequestContext(input: {
  text: string;
  schema: readonly CollectionSchema[];
}): string {
  const schema = input.schema
    .filter((collection) => !INTERNAL_COLLECTIONS.includes(collection.name))
    .map(({ name, fields, systemSource }) => ({ name, fields, systemSource }));
  return `Store_Schema:\n${json(schema)}\n\nRequest:\n${JSON.stringify(input.text)}`;
}

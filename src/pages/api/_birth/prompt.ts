import type { CollectionSchema } from "../../../core/store";
import { DEMO_GENOMES } from "../../../demo/genomes";
import { INTERNAL_COLLECTIONS } from "./bindable";
import { BIRTH_TEMPLATES } from "./birth-templates";
import { KIT_PIECES } from "./kit-pieces";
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
2. For "buildable" and "partly buildable", find the main action of the request (the thing the person will do most often) and compose the app around it. The Birth_Templates below (${APP_TYPES.join(", ")}) and the example genomes are examples of good apps, not a mold: choose the blocks, their order and their props yourself. Composition guide:
   - A timer-first app (a workout, a pomodoro) starts with the timer.
   - A clock or a world clock uses the clock piece with the cities' zones.
   - A collection (recipes, books, places, movies) uses cards, with "layout" and an "accentField" such as a category.
   - A goal such as "20 pages a day" uses a chart with "kind" "progress" and that "goal", fed by a form that logs the number.
   - A budget uses a "stat" text for the total and a "line" or "bars" chart, with a "goal" when the person names a limit.
   - A to-do or routine uses a list with "style" "checklist"; a log of events can use "timeline".
   - Use the person's own words for "title" props, field names, units and the form's "submitLabel" (for example "Log pages"). Do not default to generic names.
   - Fall back to the form + text + chart + list shape only when the request truly fits it. Do not add blocks the person did not need.
   - Optionally set the top-level "accent" ("accent", "life" or "muted") to match the mood of the app.
   - If you drew mainly from one Birth_Template, you may name it in "template"; leave "template" out when you composed something of your own.
3. Fill "species" with a short lower-case name for the app, "purpose" with one sentence on what it does for this person, and "blocks" with 1 to 12 blocks.
4. For "partly buildable", also write "missing": one sentence on what the kit can't do for this request.
5. For "not yet", write "explanation" (one sentence on why ClayOS can't grow it yet), "needs" (one sentence on the piece it would need) and "closest" (a short request, at most 120 characters, for the closest app ClayOS can build now). Return no blocks.
6. Every sentence is one line of at most 200 characters, plain and warm, with no markdown.

Binding rules:
- Each block has a unique "id", a "type" (one of the kit pieces), "propsJson", and optionally "reads" and "writes". "propsJson" is the block's props object written as a JSON string (for example "{\\"fields\\":[\\"title\\"]}"); it must parse as a JSON object.
- "reads" and "writes" name collections from the Store_Schema in the request context, or the one new collection you propose in "newCollection" (fields: name, fields, systemSource false).
- Never write to a collection with systemSource true (for example "news"). Never bind to "apps" or "unborn".
- Propose at most one new collection, with a name that does not exist yet. Reuse an existing collection when it fits.
- Use only the kit pieces. Never use a "custom" block.
- An optional "end" has "when" ("allDone" or "allRead") and a "message"; use it only for apps that can finish.
- Do not return ids, generation, parents, dates or hypothesis. ClayOS stamps them.`;

const CLASSIFICATION = `Classification (every request gets exactly one):
- "buildable": the kit pieces can serve it well. ClayOS builds the app.
- "partly buildable": it is born with what fits, and "missing" says what is not covered.
- "not yet": it can't become a good app with the kit, for example messaging, music, video, or anything that needs an account in another service. Say what ClayOS would need, offer the closest app it can build, and never fake it.
Requests that work well: trackers, logs, timers, clocks, checklists, planners, digests.`;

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
    `Birth_Templates. Examples of good apps to learn from, not a mold. Compose from the request instead of copying one:\n\n${templates}`,
    `Three complete examples of living genomes, for style and quality, not to be copied:\n\n${examples}`,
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

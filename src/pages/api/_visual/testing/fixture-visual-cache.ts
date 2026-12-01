import { DEFAULT_VISUAL_GENOME } from "../../../../core/visual/default";
import { FIXTURE_RECORDED_AT } from "../../_birth/testing/fixture-cache";
import {
  VISUAL_DEMO_REQUEST,
  VisualCacheEntrySchema,
  type VisualCache,
} from "../visual-cache";

/** One hand-built, schema-valid entry for the Visual_Demo_Request: a dark, warm palette, colors only. */
export const FIXTURE_VISUAL_CACHE: VisualCache = [
  VisualCacheEntrySchema.parse({
    requests: [VISUAL_DEMO_REQUEST],
    changes: [
      { path: "colors.ground", value: "#1F1B17" },
      { path: "colors.surface", value: "#2A2520" },
      { path: "colors.ink", value: "#F3ECE0" },
      { path: "colors.muted", value: "#B5AA9A" },
      { path: "colors.accent", value: "#D9A441" },
      { path: "colors.onAccent", value: "#1C1A17" },
      { path: "colors.border", value: "#433B32" },
      { path: "colors.field", value: "#332D27" },
    ],
    name: "Library at night",
    reason: "Warm lamplight on dark wood: a dim ground with soft cream text.",
    recordedOn: DEFAULT_VISUAL_GENOME.id,
    recordedWith: "fixture-primary-model",
    recordedAt: FIXTURE_RECORDED_AT,
  }),
];

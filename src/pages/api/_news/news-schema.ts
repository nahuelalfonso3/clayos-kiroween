import { z } from "zod";

/** A story record for the `news` collection (the fields of `NEWS_COLLECTION`). */
export const NewsStorySchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  source: z.string(),
  url: z.string().min(1),
});
export type NewsStory = z.infer<typeof NewsStorySchema>;

/** `src/demo/cache/news-snapshot.json`. */
export const NewsSnapshotSchema = z.strictObject({
  fetchedAt: z.iso.datetime(),
  stories: z.array(NewsStorySchema),
});
export type NewsSnapshot = z.infer<typeof NewsSnapshotSchema>;

export const NEWS_SOURCES = ["live", "stored", "snapshot"] as const;

/** The body of `GET /api/news`. */
export const NewsAnswerSchema = z.strictObject({
  stories: z.array(NewsStorySchema),
  fetchedAt: z.iso.datetime(),
  source: z.enum(NEWS_SOURCES),
});
export type NewsAnswer = z.infer<typeof NewsAnswerSchema>;

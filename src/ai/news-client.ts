import { NewsAnswerSchema, type NewsAnswer } from "../pages/api/_news/news-schema";

/** Fetches `/api/news` and validates the answer. Returns null when the call fails or the body is not valid. */
export async function fetchNews(fetchImpl: typeof fetch = fetch): Promise<NewsAnswer | null> {
  try {
    const response = await fetchImpl("/api/news");
    if (response.status !== 200) return null;
    const parsed = NewsAnswerSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

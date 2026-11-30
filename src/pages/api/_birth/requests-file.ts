import { z } from "zod";
import { CLASSIFICATIONS } from "./birth-answer";
import { cacheKey } from "./cache-key";

export const REQUESTS_FILE_SIZE = 30;

const RequestItem = z.strictObject({
  text: z.string().trim().min(1).max(500),
  expect: z.enum(CLASSIFICATIONS),
});

/** `src/demo/requests.json`: exactly 30 requests with distinct Cache_Keys. */
export const RequestsFileSchema = z
  .array(RequestItem)
  .length(REQUESTS_FILE_SIZE)
  .superRefine((items, ctx) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      const key = cacheKey(item.text);
      if (seen.has(key)) {
        ctx.addIssue({ code: "custom", path: [index, "text"], message: "duplicate Cache_Key" });
      }
      seen.add(key);
    });
  });
export type RequestsFile = z.infer<typeof RequestsFileSchema>;

import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchTopStories, STORY_COUNT } from "../src/pages/api/_news/hacker-news";
import { NewsSnapshotSchema } from "../src/pages/api/_news/news-schema";

const FETCH_TIMEOUT_MS = 20_000;

export const DEFAULT_OUT_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src/demo/cache/news-snapshot.json",
);

export interface CaptureDeps {
  fetch: typeof fetch;
  now: () => Date;
  outFile: string;
  writeText: (file: string, text: string) => Promise<void>;
  log: (line: string) => void;
}

async function writeAtomic(file: string, text: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, text, "utf8");
  await rename(temp, file);
}

const defaultDeps = (): CaptureDeps => ({
  fetch: globalThis.fetch.bind(globalThis),
  now: () => new Date(),
  outFile: DEFAULT_OUT_FILE,
  writeText: writeAtomic,
  log: (line) => console.info(line),
});

/**
 * Captures the live top stories into the News_Snapshot file.
 * Returns the process exit code: 0 on success, 1 when the file was left untouched.
 */
export async function main(overrides: Partial<CaptureDeps> = {}): Promise<number> {
  const deps = { ...defaultDeps(), ...overrides };

  let stories;
  try {
    stories = await fetchTopStories(deps.fetch, AbortSignal.timeout(FETCH_TIMEOUT_MS));
  } catch {
    deps.log("Could not read Hacker News. The existing snapshot was left untouched.");
    return 1;
  }
  if (stories.length < STORY_COUNT) {
    deps.log(`Only ${stories.length} stories came back, ${STORY_COUNT} are needed. The existing snapshot was left untouched.`);
    return 1;
  }

  const checked = NewsSnapshotSchema.safeParse({ fetchedAt: deps.now().toISOString(), stories });
  if (!checked.success) {
    deps.log("The captured snapshot did not pass NewsSnapshotSchema. The existing snapshot was left untouched.");
    return 1;
  }

  try {
    await deps.writeText(deps.outFile, `${JSON.stringify(checked.data, null, 2)}\n`);
  } catch {
    deps.log("Could not write the snapshot file. The existing snapshot was left untouched.");
    return 1;
  }
  deps.log(`Wrote ${checked.data.stories.length} stories to ${path.relative(process.cwd(), deps.outFile)}.`);
  return 0;
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}

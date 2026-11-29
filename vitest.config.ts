/// <reference types="vitest/config" />
import { getViteConfig } from "astro/config";

// Unit tests (`*.test.ts`) and property tests (`*.prop.test.ts`) live next to the code.
// The glob `*.test.ts` also matches `*.prop.test.ts`.
export default getViteConfig({
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    // `npm test` must pass before the first test file exists.
    passWithNoTests: true,
  },
});

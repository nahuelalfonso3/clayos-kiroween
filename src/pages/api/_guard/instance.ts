import { InMemoryUsageStore } from "./usage-store";

/** The one Usage_Store of this server instance. Counts are per instance, by design. */
export const instanceUsage = new InMemoryUsageStore();

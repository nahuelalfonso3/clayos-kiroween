import { ENVIRONMENT_CONFIG, parseIcs } from "../../core/environments";
import type { Clock } from "../../core/time/clock";
import type { Translator } from "../../i18n/translate";
import type { ShellNotification } from "../notifications/notifications";
import type { EnvironmentHost } from "./environment-host";

export interface CalendarImportDeps {
  host: Pick<EnvironmentHost, "setStudyBlocks">;
  clock: Clock;
  timeZone: string;
  t: Translator;
  notify: (n: ShellNotification) => void;
}

let sequence = 0;
const noteId = (kind: string): string => `calendar-${kind}-${++sequence}`;

/**
 * Reads an `.ics` file on this device (Requirements 2.2, 2.3, 2.8 to 2.11). Nothing is
 * uploaded: the file is read with `file.text()` and parsed in the core.
 */
export async function importCalendarFile(file: File, deps: CalendarImportDeps): Promise<void> {
  const { t } = deps;
  if (file.size > ENVIRONMENT_CONFIG.import.maxBytes) {
    deps.notify({
      id: noteId("too-large"),
      title: t("calendar.too-large.title"),
      reason: t("calendar.too-large.reason"),
    });
    return;
  }
  const unreadable = (): void =>
    deps.notify({
      id: noteId("unreadable"),
      title: t("calendar.unreadable.title"),
      reason: t("calendar.unreadable.reason"),
    });
  let text: string;
  try {
    text = await file.text();
  } catch {
    unreadable();
    return;
  }
  const now = deps.clock.now();
  const result = parseIcs(text, { now, timeZone: deps.timeZone });
  if (!result.ok) {
    unreadable();
    return;
  }
  await deps.host.setStudyBlocks(result.blocks, now.toISOString(), result.report);
  if (result.report.studyBlocks > 0) {
    deps.notify({
      id: noteId("imported"),
      title: t("calendar.imported.title"),
      reason: t("calendar.imported.reason", {
        found: result.report.studyBlocks,
        skipped: result.report.skipped,
      }),
    });
    return;
  }
  const [w1 = "", w2 = "", w3 = ""] = ENVIRONMENT_CONFIG.studyWords;
  deps.notify({
    id: noteId("imported-none"),
    title: t("calendar.imported.title"),
    reason: t("calendar.imported-none.reason", { w1, w2, w3 }),
  });
}

/** Requirement 2.13: deletes every block record and the import record. */
export async function removeCalendar(deps: { host: Pick<EnvironmentHost, "clearStudyBlocks"> }): Promise<void> {
  await deps.host.clearStudyBlocks();
}

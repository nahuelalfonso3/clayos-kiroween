import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import en from "../../../i18n/en.json";
import { createTranslator } from "../../../i18n/translate";

const t = createTranslator(en);

export interface OpenLauncherOptions {
  /** The Request_Bar field label; English by default. */
  label?: string;
  /** The "+" Dock tile name; English by default. */
  newAppLabel?: string;
  /** Queries scoped to one rendered container, when several Desktops share the document. */
  scope?: ReturnType<typeof within>;
}

/**
 * Returns the request field. When it is not in the document (the Launcher has replaced the
 * Request_Bar), presses the "+" Dock tile and waits for the field to appear.
 * Works both before and after the Launcher replaces the Request_Bar.
 */
export async function openLauncher(options: OpenLauncherOptions = {}): Promise<HTMLElement> {
  const label = options.label ?? t("request-bar.label");
  const newApp = options.newAppLabel ?? t("dock.new-app");
  const q = options.scope ?? screen;
  if (q.queryByLabelText(label) === null) {
    fireEvent.click(await q.findByRole("button", { name: newApp }));
  }
  return waitFor(() => q.getByLabelText(label));
}

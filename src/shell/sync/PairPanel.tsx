import { useEffect, useState, useSyncExternalStore } from "react";
import { DEMO_PROFILE_ID } from "../../core/store";
import type { Translator } from "../../i18n/translate";
import { qrSvg } from "../../pages/_landing/qr";
import type { PairingHost } from "./pairing-host";
import type { SyncStatus } from "./sync-engine";

export interface PairPanelProps {
  t: Translator;
  /** The UI_Language locale, for the time in the Sync_Status line. */
  locale: string;
  host: PairingHost;
  profileId: string;
  onStartOwn: () => void;
}

const buttonClass =
  "flex min-h-(--clay-target) min-w-11 cursor-pointer items-center justify-center rounded-[4px] border border-border bg-surface px-4 font-ui text-[0.875rem] text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** The one line that says how syncing is going, in the UI_Language. */
export function syncStatusLine(t: Translator, locale: string, status: SyncStatus): string {
  switch (status.kind) {
    case "synced":
      return t("sync.status.synced", {
        time: new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(status.at),
      });
    case "failing":
      return t(`sync.status.failing.${status.reason}`);
    default:
      return t(`sync.status.${status.kind}`);
  }
}

/**
 * The Live_Phone section of the Settings_Window. The key reaches the screen only as
 * the Pair_QR; it is never drawn as text, copied or logged.
 */
export function PairPanel({ t, locale, host, profileId, onStartOwn }: PairPanelProps) {
  const view = useSyncExternalStore(host.subscribe, host.getState, host.getState);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void host.configured().then((ok) => {
      if (!cancelled) setConfigured(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [host]);

  // A Pairing that is gone takes its code off the screen.
  useEffect(() => {
    if (!view.paired) setQr(null);
  }, [view.paired]);

  const pair = async (replace: boolean): Promise<void> => {
    setFailed(false);
    const result = await host.pair(profileId, replace ? { replace: true } : undefined);
    if ("qrText" in result) {
      setConfirmReplace(false);
      setQr(qrSvg(result.qrText, { label: t("sync.qr.alt") }));
    } else if (result.error === "replace-needed") {
      setConfirmReplace(true);
    } else {
      setFailed(true);
    }
  };

  const unpair = async (): Promise<void> => {
    setQr(null);
    setConfirmReplace(false);
    await host.unpair();
  };

  let body;
  if (configured === null) {
    body = null;
  } else if (!configured) {
    body = <p className="font-ui text-[0.875rem] text-muted">{t("sync.not-configured")}</p>;
  } else if (profileId === DEMO_PROFILE_ID) {
    body = (
      <>
        <p className="font-ui text-[0.875rem] text-muted">{t("sync.needs-own")}</p>
        <button type="button" className={buttonClass} onClick={onStartOwn}>
          {t("profile.start")}
        </button>
      </>
    );
  } else {
    body = (
      <>
        {confirmReplace ? (
          <div role="group" aria-label={t("sync.pair")} className="flex flex-col gap-3">
            <p className="font-ui text-[0.875rem]">{t("sync.replace.confirm")}</p>
            <div className="flex flex-row flex-wrap gap-3">
              <button type="button" className={buttonClass} onClick={() => void pair(true)}>
                {t("sync.pair")}
              </button>
              <button type="button" className={buttonClass} onClick={() => setConfirmReplace(false)}>
                {t("sync.join.dismiss")}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className={buttonClass} onClick={() => void pair(false)}>
            {t("sync.pair")}
          </button>
        )}
        {qr ? (
          <figure className="m-0 flex flex-col gap-2">
            <div
              className="w-full max-w-[240px] rounded-[4px] border border-border bg-surface p-2"
              // The SVG comes from qrSvg: paths and CSS variable colors, with an escaped label.
              dangerouslySetInnerHTML={{ __html: qr }}
            />
            <figcaption className="font-ui text-[0.8125rem] text-muted">{t("sync.qr.warning")}</figcaption>
          </figure>
        ) : null}
        {failed ? <p className="font-ui text-[0.8125rem] text-muted">{t("sync.status.failing.server")}</p> : null}
        {view.paired ? (
          <div className="flex flex-col gap-2">
            <button type="button" className={buttonClass} onClick={() => void unpair()}>
              {t("sync.unpair")}
            </button>
            <p className="font-ui text-[0.8125rem] text-muted">{t("sync.unpair.note")}</p>
          </div>
        ) : null}
        <p role="status" className="font-mono text-[0.8125rem] text-muted">
          {syncStatusLine(t, locale, view.status)}
        </p>
      </>
    );
  }

  return (
    <section aria-label={t("sync.title")} className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="font-display text-[1.0625rem]">{t("sync.title")}</h3>
      {body}
    </section>
  );
}

export interface JoinConfirmationProps {
  t: Translator;
  onConfirm: () => void;
  onDismiss: () => void;
}

/** The question a scanned code raises: pair this device, or not now (Requirement 13.3). */
export function JoinConfirmation({ t, onConfirm, onDismiss }: JoinConfirmationProps) {
  return (
    <div
      className="pointer-events-none absolute inset-0 flex items-center justify-center p-4"
      style={{ zIndex: 100_001 }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="join-title"
        className="pointer-events-auto flex w-full max-w-md flex-col gap-3 rounded-window border border-border bg-surface p-5 shadow-(--clay-shadow-window)"
      >
        <h2 id="join-title" className="font-display text-[20px] text-ink">
          {t("sync.join.title")}
        </h2>
        <p className="font-ui text-[0.875rem] text-muted">{t("sync.join.reason")}</p>
        <div className="flex flex-row flex-wrap gap-3">
          <button type="button" className={buttonClass} onClick={onConfirm}>
            {t("sync.join.confirm")}
          </button>
          <button type="button" className={buttonClass} onClick={onDismiss}>
            {t("sync.join.dismiss")}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { DEMO_PROFILE_ID, createInMemoryStore, createIndexedDbStore, isOwnProfileId } from "../../core/store";
import type { DataStore, SystemSourceFeed } from "../../core/store";
import { systemClock, type Clock } from "../../core/time/clock";
import { createRandom, type Random } from "../../core/time/random";
import {
  createDeviceRecordStore,
  resolveActiveProfile,
  type DeviceRecord,
} from "../profile/device-record";
import { startOwnProfile } from "../profile/profile-switch";
import { createTourRecordStore, type TourRecordStore } from "../judge-tour/tour-record";
import { initialTourState, tourReducer, type TourAction, type TourRecord } from "../judge-tour/tour-state";
import { createIdbKeyvalBackend } from "../store/idb-keyval-backend";
import {
  ProfileDesktop,
  type InstalledApp,
  type KitEventSink,
  type RequestHandler,
} from "./ProfileDesktop";

import type { ParsedSimulatedWeek } from "../../core/simulation/week-schema";

export type { InstalledApp, KitEventSink, RequestHandler };

export interface DesktopProps {
  readonly clock?: Clock;
  readonly random?: Random;
  readonly onRequest?: RequestHandler;
  readonly sink?: KitEventSink;
  /** Replaces the starting app list; the Active_Profile decides it otherwise. */
  readonly installedApps?: readonly InstalledApp[];
  /** The Simulated_Week for the demo Profile; `null` skips it. Defaults to the bundled week. */
  readonly week?: ParsedSimulatedWeek | null;
  /** Where the Judge_Tour record lives; tests inject one (for example pre-dismissed). */
  readonly tourRecordStore?: TourRecordStore;
}

const DB_NAME = "clayos";
const STORE_NAME = "records";

interface Boot {
  store: DataStore;
  feed: SystemSourceFeed;
}

/** Draws a seed at the shell edge, the one place entropy enters. */
function drawSeed(): number {
  const buffer = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buffer);
  return buffer[0] ?? 0;
}

/**
 * The Desktop root: opens the Profile store and the Device_Record, resolves the
 * Active_Profile, and renders that Profile's desktop under `key={profileId}`, so a
 * switch closes every window and rebuilds every host from the new Profile's records.
 */
export function Desktop({
  clock = systemClock,
  random: randomProp,
  onRequest,
  sink,
  installedApps,
  week,
  tourRecordStore,
}: DesktopProps): ReactNode {
  const random = useMemo<Random>(() => randomProp ?? createRandom(drawSeed()), [randomProp]);
  const device = useMemo(() => createDeviceRecordStore(), []);
  const [boot, setBoot] = useState<Boot | null>(null);
  const [memoryOnly, setMemoryOnly] = useState(false);
  const [record, setRecord] = useState<DeviceRecord | null>(null);
  const [profileId, setProfileId] = useState<string>(DEMO_PROFILE_ID);
  const [unsaved, setUnsaved] = useState(false);
  const [welcomeId, setWelcomeId] = useState<string | null>(null);
  const tourStore = useMemo(() => tourRecordStore ?? createTourRecordStore(), [tourRecordStore]);
  const tourRecord = useRef<TourRecord>({ dismissed: false });
  // Null until the record is read, so a dismissed card never flashes.
  const [tourVisible, setTourVisible] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let saved: TourRecord | null = null;
      try {
        saved = await tourStore.read();
      } catch {
        saved = null;
      }
      if (cancelled) return;
      tourRecord.current = { dismissed: initialTourState(saved).dismissed };
      setTourVisible(tourReducer(tourRecord.current, "osOpened").cardVisible);
    })();
    return () => {
      cancelled = true;
    };
  }, [tourStore]);

  // A Profile switch re-applies the stored record: a dismissed tour stays hidden.
  const firstProfile = useRef(true);
  useEffect(() => {
    if (firstProfile.current) {
      firstProfile.current = false;
      return;
    }
    setTourVisible((current) =>
      current === null ? null : tourReducer(tourRecord.current, "profileSwitched").cardVisible,
    );
  }, [profileId]);

  const tourDispatch = useCallback(
    (action: TourAction): void => {
      const next = tourReducer(tourRecord.current, action);
      setTourVisible(next.cardVisible);
      if (action === "dismissed") {
        tourRecord.current = { dismissed: true };
        // A failed write keeps the card hidden for this session.
        void tourStore.write({ dismissed: true }).catch(() => {});
      }
    },
    [tourStore],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const opened = await createIndexedDbStore(createIdbKeyvalBackend(DB_NAME, STORE_NAME)).then(
        (value) => ({ value, fallback: false }),
        () => ({ value: createInMemoryStore(), fallback: true }),
      );
      const saved = await device.read();
      if (cancelled) return;
      // One batch: the Profile and its store arrive together, so the first mount is the right one.
      setRecord(saved);
      setProfileId(resolveActiveProfile(saved));
      setMemoryOnly(opened.fallback);
      setBoot(opened.value);
    })();
    return () => {
      cancelled = true;
    };
  }, [device]);

  /** Writes the Device_Record, then sets the id. A failed write keeps the Profile for this session. */
  const switchProfile = useCallback(
    async (id: string): Promise<void> => {
      const next: DeviceRecord = {
        format: 1,
        activeProfileId: id,
        ownProfileId: record?.ownProfileId ?? (isOwnProfileId(id) ? id : null),
      };
      let saved = true;
      try {
        await device.write(next);
      } catch {
        saved = false;
      }
      setRecord(next);
      setUnsaved(!saved);
      setProfileId(id);
    },
    [device, record],
  );

  const startOwn = useCallback(async (): Promise<void> => {
    if (!boot) return;
    try {
      const id = await startOwnProfile({ store: boot.store, device, random });
      setRecord({ format: 1, activeProfileId: id, ownProfileId: id });
      setUnsaved(false);
      setWelcomeId(id);
      setProfileId(id);
    } catch {
      setUnsaved(true);
    }
  }, [boot, device, random]);

  const ownId = record?.ownProfileId ?? null;
  const onWelcomed = useCallback(() => setWelcomeId(null), []);

  return (
    <ProfileDesktop
      key={profileId}
      profileId={profileId}
      boot={boot}
      memoryOnly={memoryOnly}
      hasOwnProfile={ownId !== null && isOwnProfileId(ownId)}
      unsaved={unsaved}
      welcome={welcomeId === profileId}
      onWelcomed={onWelcomed}
      onStartOwn={() => void startOwn()}
      onBackToDemo={() => void switchProfile(DEMO_PROFILE_ID)}
      onOpenOwn={() => {
        if (ownId !== null) void switchProfile(ownId);
      }}
      clock={clock}
      random={random}
      tour={{ visible: tourVisible === true, dispatch: tourDispatch }}
      {...(onRequest ? { onRequest } : {})}
      {...(sink ? { sink } : {})}
      {...(installedApps ? { installedApps } : {})}
      {...(week !== undefined ? { week } : {})}
    />
  );
}

/**
 * Desktop icon layout state (Spec 9, Requirement 2). Reads the saved record once, shows one cell
 * per Dock user app, and writes only on real changes: a new species gets a cell, a species that
 * left the list is pruned, a drop moves an icon. Nothing is written before `ready`, and a Work_Area
 * resize never writes (relocations are display-only).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DataStore } from "../../core/store";
import {
  cellAt,
  dropIcon,
  iconGrid,
  pruneIcons,
  resolveIcons,
  withNewIcons,
  type IconCell,
  type IconGrid,
  type IconLayout,
} from "./icon-layout";
import { readIconLayout, writeIconLayout } from "./icon-layout-store";
import type { WorkArea } from "./window-manager";

export interface UseIconLayoutInput {
  /** Null while the root is still opening the store: nothing is read or written. */
  store: DataStore | null;
  profileId: string;
  /** Dock_Order user-app species (no system tiles). */
  species: readonly string[];
  work: Pick<WorkArea, "width" | "height">;
  /** True once the Profile's apps are fully loaded; nothing is written before. */
  ready: boolean;
}

export interface UseIconLayout {
  displayed: ReadonlyMap<string, IconCell>;
  grid: IconGrid;
  selected: string | null;
  select(species: string | null): void;
  /** `point` is in icon-layer coordinates. */
  drop(species: string, point: { x: number; y: number }): void;
}

const EMPTY: IconLayout = {};

function sameKeys(a: IconLayout, b: IconLayout): boolean {
  const ak = Object.keys(a);
  return ak.length === Object.keys(b).length && ak.every((k) => Object.hasOwn(b, k));
}

export function useIconLayout({
  store,
  profileId,
  species,
  work,
  ready,
}: UseIconLayoutInput): UseIconLayout {
  const [saved, setSaved] = useState<IconLayout>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const savedRef = useRef<IconLayout>(EMPTY);

  const commit = useCallback(
    (next: IconLayout) => {
      savedRef.current = next;
      setSaved(next);
      // A failed write keeps the layout in memory; the next change writes the whole record again.
      if (store) writeIconLayout(store, profileId, next).catch(() => {});
    },
    [store, profileId],
  );

  // Read the record once per store and Profile.
  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    savedRef.current = EMPTY;
    setSaved(EMPTY);
    if (!store) return;
    void readIconLayout(store, profileId).then((layout) => {
      if (cancelled) return;
      savedRef.current = layout;
      setSaved(layout);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [store, profileId]);

  const speciesKey = species.join("\u0000");
  const list = useMemo(() => [...new Set(species)], [speciesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const grid = useMemo(() => iconGrid(work, list.length), [work.width, work.height, list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const displayed = useMemo(() => resolveIcons(saved, list, grid), [saved, list, grid]);

  // New species get a cell; species that left the list are pruned. Resize changes neither.
  useEffect(() => {
    if (!loaded || !ready) return;
    const current = savedRef.current;
    const next = pruneIcons(withNewIcons(current, displayed), list);
    if (!sameKeys(current, next)) commit(next);
  }, [loaded, ready, displayed, list, commit]);

  useEffect(() => {
    if (selected !== null && !list.includes(selected)) setSelected(null);
  }, [selected, list]);

  const select = useCallback((id: string | null) => setSelected(id), []);

  const drop = useCallback(
    (id: string, point: { x: number; y: number }) => {
      if (!loaded || !displayed.has(id)) return;
      commit(dropIcon(savedRef.current, displayed, id, cellAt(point, grid)));
    },
    [loaded, displayed, grid, commit],
  );

  return { displayed, grid, selected, select, drop };
}

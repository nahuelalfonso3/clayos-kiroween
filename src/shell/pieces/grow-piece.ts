import type { PieceClient } from "../../ai/piece-client";
import { latinName } from "../../core/evolution/latin-name";
import { nextVersion } from "../../core/evolution/lineage";
import type { EvolutionInput, Specimen } from "../../core/evolution/types";
import { INTERNAL_COLLECTIONS } from "../../core/genome/bindable";
import { pieceCheck, pieceGenome, type Piece } from "../../core/pieces";
import type { CollectionSchema, DataStore, StoreRecord } from "../../core/store";
import type { Clock } from "../../core/time/clock";
import { kebabName } from "../../core/visual/stamping";
import type { Translator } from "../../i18n/translate";
import { APPS_COLLECTION, UNBORN_COLLECTION, type InstalledBirth } from "../birth/birth-handler";
import type { ShellNotification } from "../notifications/notifications";
import { PIECES_COLLECTION } from "./use-piece-store";

export interface GrowPieceDeps {
  store: DataStore;
  profileId: string;
  clock: Clock;
  client: PieceClient;
  /** Every Specimen now, for the Version_Number of the new species. */
  specimens: () => readonly Pick<Specimen, "species" | "version">[];
  /** The Spec 4 loop input. */
  evolve: (input: EvolutionInput) => void;
  addApp: (app: InstalledBirth) => void;
  removeApp: (id: string) => void;
  openWindow: (id: string) => void;
  closeWindow: (id: string) => void;
  notify: (n: ShellNotification) => void;
  t: Translator;
}

export type GrowResult = { ok: true; undo: () => Promise<void> } | { ok: false; reasonKey: string };

const MAX_SPECIES_CHARS = 24;
const FAILED_OFFLINE = "piece.grow.failed.offline";
const FAILED_REJECTED = "piece.grow.failed.rejected";

/** A short species name from the request: its first three words as a kebab slug. */
function speciesOf(request: string): string {
  const words = request.trim().split(/\s+/).slice(0, 3).join(" ");
  const slug = kebabName(words).slice(0, MAX_SPECIES_CHARS).replace(/-+$/, "");
  const base = slug.length > 0 ? slug : "piece";
  return INTERNAL_COLLECTIONS.includes(base) ? `${base}-piece` : base;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Grows an Unborn_Species into an app with one written Piece (Requirements 11.2 to 11.4).
 * Any failure returns a reason key and leaves every record as it was.
 */
export async function growUnborn(record: StoreRecord, deps: GrowPieceDeps): Promise<GrowResult> {
  const { store, profileId, t } = deps;
  const request = str(record["request"]);
  const needs = str(record["needs"]);
  if (request.length === 0 || needs.length === 0) return { ok: false, reasonKey: "piece.grow.failed.invalid-input" };

  const species = speciesOf(request);
  const existing = store.listCollections(profileId).filter((c) => !INTERNAL_COLLECTIONS.includes(c.name));
  const speciesCollection: CollectionSchema = { name: species, fields: ["value", "at"], systemSource: false };
  const speciesIsNew = !existing.some((c) => c.name === species);
  const offered: CollectionSchema[] = speciesIsNew ? [...existing, speciesCollection] : existing;

  let answer;
  try {
    answer = await deps.client.requestPiece({ text: request, needs, profileId, collections: offered });
  } catch {
    return { ok: false, reasonKey: FAILED_OFFLINE };
  }
  if ("kind" in answer) return { ok: false, reasonKey: FAILED_OFFLINE };
  if ("code" in answer) return { ok: false, reasonKey: `piece.grow.failed.${answer.code.replaceAll("_", "-")}` };

  // Device-side checks: the piece itself, and its bindings against what was offered.
  const incoming = answer.piece;
  if (!pieceCheck(incoming).ok) return { ok: false, reasonKey: FAILED_REJECTED };
  const offeredByName = new Map(offered.map((c) => [c.name, c]));
  if (incoming.reads !== undefined && !offeredByName.has(incoming.reads)) {
    return { ok: false, reasonKey: FAILED_REJECTED };
  }
  if (incoming.writes !== undefined) {
    const target = offeredByName.get(incoming.writes);
    if (!target || target.systemSource) return { ok: false, reasonKey: FAILED_REJECTED };
  }

  let taken: Set<string>;
  try {
    taken = new Set((await store.read(profileId, PIECES_COLLECTION)).map((r) => r.id));
  } catch {
    return { ok: false, reasonKey: FAILED_OFFLINE };
  }
  let id = incoming.id;
  for (let n = 2; taken.has(id); n += 1) id = `${incoming.id.slice(0, 60)}-${n}`;
  const piece: Piece = { ...incoming, id };

  const at = deps.clock.now();
  const version = nextVersion(deps.specimens(), species);
  const genome = pieceGenome({ piece, request, species, version, at });
  const bound = [piece.reads, piece.writes].includes(species) && speciesIsNew;

  const piecesRecord: StoreRecord = {
    id,
    format: 1,
    name: piece.name,
    html: piece.html,
    ...(piece.reads !== undefined ? { reads: piece.reads } : {}),
    ...(piece.writes !== undefined ? { writes: piece.writes } : {}),
    recordedWith: piece.recordedWith ?? answer.origin,
    recordedAt: piece.recordedAt ?? at.toISOString(),
  };

  const rollback = async (): Promise<void> => {
    await store.remove(profileId, APPS_COLLECTION, genome.id).catch(() => {});
    await store.remove(profileId, PIECES_COLLECTION, id).catch(() => {});
    await store.put(profileId, UNBORN_COLLECTION, record).catch(() => {});
  };

  try {
    await store.put(profileId, PIECES_COLLECTION, piecesRecord);
    if (bound) store.defineCollection(profileId, speciesCollection);
    await store.put(profileId, APPS_COLLECTION, genome as unknown as StoreRecord);
    await store.remove(profileId, UNBORN_COLLECTION, record.id);
  } catch {
    await rollback();
    return { ok: false, reasonKey: FAILED_OFFLINE };
  }

  deps.evolve({ kind: "addNewborn", genome, nickname: latinName(species, 1), at });
  deps.addApp({ id: genome.id, species, gen: genome.gen, born: at, genome });
  deps.openWindow(genome.id);

  let undone = false;
  const undo = async (): Promise<void> => {
    if (undone) return;
    undone = true;
    deps.evolve({ kind: "removeNewborn", genomeId: genome.id });
    deps.closeWindow(genome.id);
    deps.removeApp(genome.id);
    await rollback();
  };
  deps.notify({
    id: `piece-grown-${genome.id}`,
    title: t("piece.grown.title"),
    reason: t("piece.grown.reason"),
    undo: () => void undo(),
  });
  return { ok: true, undo };
}

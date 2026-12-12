import {
  LEGACY_DRAWING_PREFIX,
  LEGACY_SLOT_PATH,
  LEGACY_VERSIONS_PREFIX,
  LS_RECENT,
} from "./commands";
import type { RecoveryRecord, RecoveryRecords } from "./indexedDbRecovery";

/**
 * ## The retired localStorage slot, moved into recovery ONCE (WEB_SCOPE W2)
 *
 * ⛔⛔ **A drawing already in the slot must not be lost.** Before W2 the web
 * build's SAVE put the drawing's JSON in localStorage under
 * `amalgative-draft-drawing:dev-preview.amdr`, and a drafter who used it has a
 * drawing there and nowhere else. W2 stops reading that key — so on the first
 * load of a W2 build it is moved into the recovery store, and the ordinary
 * Restore / Discard / Later offer shows it, worded as what it is.
 *
 * ▶ **Offered, not opened; then the slot is CLEARED.**
 * 1. The copy is written to the recovery store and that write COMPLETES.
 * 2. Only then are the slot's keys removed — if step 1 fails, nothing is removed
 *    and the next load tries again.
 * 3. Restore opens it as an unsaved tab (SAVE downloads it as a real `.amdr`);
 *    Discard deletes it; Later keeps it for the next visit.
 *
 * ⚠ **Every key with the slot's prefix is moved, not only `dev-preview.amdr`.**
 * That is the only name the pickers ever answered, but a build before that one
 * keyed by other paths, and a key nobody reads again is a drawing lost quietly.
 *
 * ⚠ The slot's name is also removed from the browser's recent list, where it
 * would now open "No such drawing".
 */
export async function migrateLegacySlot(
  store: RecoveryRecords,
  now: number,
  storage: Storage | null | undefined = typeof localStorage !== "undefined" ? localStorage : null,
): Promise<number> {
  if (!storage) return 0;
  const paths: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(LEGACY_DRAWING_PREFIX)) paths.push(key.slice(LEGACY_DRAWING_PREFIX.length));
  }
  let moved = 0;
  for (const path of paths) {
    const doc = storage.getItem(`${LEGACY_DRAWING_PREFIX}${path}`);
    if (doc === null) continue;
    let name = path.replace(/\.[^.]*$/, "");
    try {
      const parsed = JSON.parse(doc) as { name?: unknown };
      if (typeof parsed.name === "string" && parsed.name) name = parsed.name;
    } catch {
      // ⚠ Moved even if it does not parse: the Restore reports what is wrong
      // with it, and deleting a drafter's only copy is not this function's call.
    }
    const record: RecoveryRecord = {
      id: `legacy-slot:${path}`,
      session: "legacy-slot",
      origin: "legacySlot",
      name,
      filePath: null,
      autosavedAt: now,
      lastSavedAt: null,
      doc,
      versions: storage.getItem(`${LEGACY_VERSIONS_PREFIX}${path}`),
    };
    await store.write(record);
    storage.removeItem(`${LEGACY_DRAWING_PREFIX}${path}`);
    storage.removeItem(`${LEGACY_VERSIONS_PREFIX}${path}`);
    moved++;
  }
  // Orphaned logs (a log with no drawing) are history of nothing; left alone.
  if (moved) dropFromRecent(storage, [...paths, LEGACY_SLOT_PATH]);
  return moved;
}

function dropFromRecent(storage: Storage, paths: readonly string[]): void {
  const raw = storage.getItem(LS_RECENT);
  if (!raw) return;
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return;
    storage.setItem(LS_RECENT, JSON.stringify(list.filter((p) => !paths.includes(p as string))));
  } catch {
    // A recent list that will not parse costs a convenience, never the move.
  }
}

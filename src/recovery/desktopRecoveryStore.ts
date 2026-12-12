import { invoke } from "@tauri-apps/api/core";
import { amdrRead, amdrReadVersions, hasTauri } from "../ipc/commands";
import { desktopOnly } from "../ipc/desktopOnly";
import type { RecoveryEntry, RecoveryMeta, RecoveryStore } from "./recoveryStore";

/**
 * The desktop's `RecoveryStore`: a real `.amdr` per drawing under the app's
 * DATA folder, kept by `src-tauri/src/recovery.rs`, which says how a crash is
 * told from a clean exit and why two instances cannot touch each other's.
 *
 * ⚠ **Recovery opens through the NORMAL reader.** `read` is `amdrRead` and
 * `amdrReadVersions` on the copy's path — the same two calls OPEN makes — so a
 * copy is a drawing file in every sense, and nothing about restoring it can
 * drift from opening one.
 *
 * ⚠ `platform.ts` builds this only where `hasTauri()` is true; the guard in
 * every method is still there, because a browser build that reached one would
 * otherwise throw from inside `invoke` with a sentence nobody could act on
 * (`tools/tauriDesktopOnly.test.ts`). The browser's own store is IndexedDB.
 */

/** What `recovery_list` returns — `Orphan` in Rust. */
interface OrphanRow {
  readonly id: string;
  readonly file: string;
  readonly meta: Partial<RecoveryMeta> | null;
  readonly fileSavedAt: number | null;
}

/**
 * A meta file the frontend wrote, read back defensively: a copy is offered even
 * when its description is damaged, because the geometry is what matters.
 */
function metaOf(raw: Partial<RecoveryMeta> | null, id: string): RecoveryMeta {
  return {
    label: typeof raw?.label === "string" && raw.label ? raw.label : id.split("/").pop() ?? id,
    originalPath: typeof raw?.originalPath === "string" ? raw.originalPath : null,
    autosavedAt: typeof raw?.autosavedAt === "number" ? raw.autosavedAt : 0,
    lastSavedAt: typeof raw?.lastSavedAt === "number" ? raw.lastSavedAt : null,
    origin: raw?.origin === "legacySlot" ? "legacySlot" : "autosave",
  };
}

export function desktopRecoveryStore(): RecoveryStore {
  /**
   * ⚠⚠ **ONE session per page load, begun before anything else is asked.**
   * `list` excludes the CURRENT session — so if this page had not begun its
   * own, the current one would still be the page before a reload, and the
   * drawings that reload lost would be the one thing not offered.
   */
  let begun: Promise<unknown> | null = null;
  const begin = (): Promise<unknown> => {
    if (!hasTauri()) return Promise.reject(desktopOnly("desktop.what.recoveryFolder"));
    return (begun ??= invoke<string>("recovery_begin"));
  };
  /** Where each listed copy lives, so `read` can hand it to the normal reader. */
  const files = new Map<string, string>();

  return {
    pathsAreFiles: true,
    async write(key, copy) {
      if (!hasTauri()) throw desktopOnly("desktop.what.recoveryFolder");
      await begin();
      await invoke("recovery_write", {
        key,
        docJson: copy.doc,
        versionsJson: copy.versions,
        metaJson: JSON.stringify(copy.meta),
      });
    },
    async delete(key) {
      if (!hasTauri()) throw desktopOnly("desktop.what.recoveryFolder");
      await begin();
      await invoke("recovery_delete", { key });
    },
    async list(): Promise<RecoveryEntry[]> {
      if (!hasTauri()) throw desktopOnly("desktop.what.recoveryFolder");
      await begin();
      const rows = await invoke<OrphanRow[]>("recovery_list");
      return rows.map((r) => {
        files.set(r.id, r.file);
        return { id: r.id, meta: metaOf(r.meta, r.id), fileSavedAt: r.fileSavedAt ?? null };
      });
    },
    async read(id) {
      const file = files.get(id);
      if (!file) throw new Error(`not a listed recovery copy: ${id}`);
      const doc = await amdrRead(file);
      if (doc === null) throw new Error(`the recovery copy is gone: ${file}`);
      return { doc, versions: await amdrReadVersions(file) };
    },
    async discard(id) {
      if (!hasTauri()) throw desktopOnly("desktop.what.recoveryFolder");
      await invoke("recovery_discard", { id });
      files.delete(id);
    },
  };
}

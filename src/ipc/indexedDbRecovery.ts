import { t } from "../i18n/t";
import { idbTable, type IdbFactoryLike } from "./idbTable";

/**
 * One row of the browser's recovery TABLE — W2's record, unchanged.
 *
 * ⚠ The app does not see this: `recovery/browserRecoveryStore.ts` turns rows
 * into the one `RecoveryStore` both builds share. It is the storage format.
 */
export interface RecoveryRecord {
  /** The table's key — `<session>:<drawing id>`, or `legacy-slot:<path>`. */
  readonly id: string;
  /** The page visit that wrote it — whether it is still open decides if it is offered. */
  readonly session: string;
  readonly origin: "autosave" | "legacySlot";
  readonly name: string;
  /** Where the drawing was saved, if anywhere. Informational — never written to. */
  readonly filePath: string | null;
  readonly autosavedAt: number;
  readonly lastSavedAt: number | null;
  /** `amdrJson(serialize(drawing))` — what a save would have written. */
  readonly doc: string;
  /** The §18 version log as JSON; null when empty. */
  readonly versions: string | null;
}

/**
 * The table's four operations (W2's `RecoveryStore`, renamed when the builds'
 * two interfaces became one — see `recovery/recoveryStore.ts` for why the
 * app-facing interface is the other one).
 *
 * ⛔ A table that cannot keep a row must REJECT, never pretend
 * (`tools/web-build-traps.md` §3 — *never fall back to an in-memory map*).
 */
export interface RecoveryRecords {
  write(record: RecoveryRecord): Promise<void>;
  list(): Promise<RecoveryRecord[]>;
  read(id: string): Promise<RecoveryRecord | null>;
  delete(id: string): Promise<void>;
}

/**
 * ## The browser's recovery store — Draft's FIRST IndexedDB code (WEB_SCOPE W2)
 *
 * ⛔⛔ **`onversionchange` IS HERE AT VERSION 1, and must stay.** Redline shipped
 * without it (`tools/web-build-traps.md` §3): adding an object store means a
 * version bump, and any OTHER tab holding a connection that does not close on
 * `versionchange` blocks the upgrade — the new tab's `open()` never settles and
 * every save hangs with nothing on screen. **The tab that must give way is the
 * OLD build**, so the handler has to ship before the first bump ever happens.
 *
 * ⚠⚠ **Resolved on `tx.oncomplete`, never `request.onsuccess`.** A write is not
 * durable until its transaction completes, and a quota error arrives on the
 * TRANSACTION — a put that "succeeded" can still be rolled back.
 *
 * ⛔ **No in-memory fallback.** A browser with IndexedDB disabled (some private
 * modes) gets a rejected write and an echo saying the copy could not be kept —
 * never a map that reports copies which vanish on reload.
 *
 * ⚠ The plugin sandbox DENIES the `indexedDB` global (`pluginSandbox.ts`), and
 * this does not change that: the store is reached through this module, so a
 * plugin cannot read or forge recovery copies.
 */

export const RECOVERY_DB = "amalgative-draft";
/** ⚠ Bump ONLY with an `onupgradeneeded` branch for the old version. */
export const RECOVERY_DB_VERSION = 1;
export const RECOVERY_STORE = "recovery";

/** The slice of `IDBFactory` this uses — a test hands in its own. */
export type { IdbFactoryLike } from "./idbTable";

/**
 * ⚠ The opening, the version handling and the commit rule live in `idbTable.ts`
 * since W3 added a second table — ONE statement of the traps, not two.
 */
export function indexedDbRecovery(factory: () => IdbFactoryLike = () => indexedDB): RecoveryRecords {
  const inTx = idbTable(factory, {
    database: RECOVERY_DB,
    version: RECOVERY_DB_VERSION,
    store: RECOVERY_STORE,
    keyPath: "id",
    blocked: () => t("recovery.refuse.blocked"),
  });

  return {
    write: (record) => inTx("readwrite", (s) => s.put(record), () => undefined),
    list: () => inTx("readonly", (s) => s.getAll(), (r) => (r?.result ?? []) as RecoveryRecord[]),
    read: (id) => inTx("readonly", (s) => s.get(id), (r) => (r?.result ?? null) as RecoveryRecord | null),
    delete: (id) => inTx("readwrite", (s) => s.delete(id), () => undefined),
  };
}

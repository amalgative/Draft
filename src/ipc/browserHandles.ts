import { t } from "../i18n/t";
import { idbTable, type IdbFactoryLike } from "./idbTable";

/**
 * ## The drafter's REAL files, in a browser that can hand them over (WEB_SCOPE W3)
 *
 * ⚠⚠ **Ruled 2026-09-23: save-in-place on Chromium; upload/download
 * elsewhere.** Browsers with `showOpenFilePicker` AND `showSaveFilePicker` hand
 * a page a HANDLE it can read and write again with the drafter's permission —
 * so SAVE writes back to the file that was opened, as on the desktop. Browsers
 * without both keep W1/W2's `mem:` upload and download.
 *
 * ▶ **A handle is a PATH to the rest of the app** — `fsa:<id>/<file name>`,
 * Redline's shape (`tools/web-build-traps.md` §2). Last segment the real name,
 * so every echo, the recent list, `idHoldingPath` and the `.amdr` reader work
 * unchanged. The id is OURS; the handle behind it is kept in memory and in
 * IndexedDB, which is what lets Open Recent reach the real file after a reload.
 *
 * ⛔⛔ **One file, one token — `isSameEntry`.** Picking a file that is already
 * known answers the token it already has, so a drawing chosen twice opens in
 * ONE tab (`openDrawingAt`'s lexical check sees the same string) and the recent
 * list holds it once. Two tokens for one file would be two tabs whose saves
 * overwrite each other — the data-loss door `pathIdentity.ts` exists to close.
 *
 * ⚠⚠ **Permission is per visit and needs a GESTURE.** A handle restored from
 * IndexedDB must ask again, and `requestPermission` refuses without a user
 * gesture. Every read and write here is reached from a click or a key — OPEN,
 * a recent entry, SAVE. **Autosave never writes through a handle**: it writes
 * recovery copies to IndexedDB (`recovery/`), which needs no permission.
 *
 * ⛔ **The API has NO RENAME and no delete.** SAVE AS to a new name leaves the
 * old file where it was, and nothing here can remove it (`renamePath` stays
 * refused). The drafter is told at the moment they would expect otherwise
 * (`file.echo.browserOldFileKept`).
 *
 * ⚠ This module imports nothing from `commands.ts` (which imports it).
 */

export const FSA_PREFIX = "fsa:";

/** Is this a path standing for a handle — a real file on the drafter's disk? */
export function isHandlePath(path: string): boolean {
  return path.startsWith(FSA_PREFIX);
}

/** ⚠ A `/` or `\` in a name would split it — the last segment must stay whole. */
export function handlePath(id: string, name: string): string {
  return `${FSA_PREFIX}${id}/${name.replace(/[\\/]/g, "_")}`;
}

const idOf = (path: string): string | undefined => /^fsa:([^/]+)\//.exec(path)?.[1];
const leaf = (path: string): string => path.split(/[\\/]/).pop() || path;

/* ── the API, feature-detected ─────────────────────────────────────────── */

type Mode = "read" | "readwrite";

/** What Draft asks of a `FileSystemFileHandle` — a test hands in its own. */
export interface FileHandleLike {
  readonly name: string;
  getFile(): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>;
  createWritable(): Promise<{
    write(data: BufferSource): Promise<void>;
    close(): Promise<void>;
    abort?(): Promise<void>;
  }>;
  isSameEntry(other: FileHandleLike): Promise<boolean>;
  /** Chromium's permission methods — not in TypeScript's DOM types. */
  queryPermission?(o: { mode: Mode }): Promise<PermissionState>;
  requestPermission?(o: { mode: Mode }): Promise<PermissionState>;
}

interface PickerType {
  description?: string;
  accept: Record<string, string[]>;
}

interface NativePickers {
  showOpenFilePicker?(o?: { types?: PickerType[]; multiple?: boolean }): Promise<FileHandleLike[]>;
  showSaveFilePicker?(o?: { types?: PickerType[]; suggestedName?: string }): Promise<FileHandleLike>;
}

/** ⚠ `globalThis`, which IS `window` in a page — and what a test can stub. */
const pickers = (): NativePickers => globalThis as unknown as NativePickers;

/**
 * Can this browser open AND save real files?
 *
 * ⚠⚠ **Both, or neither** (Redline's rule): a browser that could open a handle
 * but not pick where to save one would give a drafter half a round trip, which
 * is worse than a download they understand.
 */
export function nativeFilesAvailable(): boolean {
  const w = pickers();
  return typeof w.showOpenFilePicker === "function" && typeof w.showSaveFilePicker === "function";
}

/**
 * The picker's filter for these extensions.
 *
 * ⚠ `application/octet-stream` as the key: the picker demands a MIME type, and
 * `.amdr`, `.dwg` and `.3dm` have no registered one. The EXTENSIONS are what
 * filter; the picker still offers "All files" beside them.
 */
function typesFor(extensions: readonly string[], description?: string): PickerType[] | undefined {
  if (!extensions.length) return undefined;
  const accept = { "application/octet-stream": extensions.map((e) => `.${e.replace(/^\./, "").toLowerCase()}`) };
  return [description ? { description, accept } : { accept }];
}

const isAbort = (e: unknown): boolean => (e as { name?: unknown } | null)?.name === "AbortError";

/* ── where handles are kept ───────────────────────────────────────────── */

/** One kept handle. `usedAt` decides which are dropped when there are too many. */
export interface HandleRecord {
  readonly id: string;
  readonly path: string;
  readonly handle: FileHandleLike;
  readonly usedAt: number;
}

/** ⛔ A table that cannot keep a row must REJECT (`idbTable.ts`). */
export interface HandleRecords {
  put(record: HandleRecord): Promise<void>;
  get(id: string): Promise<HandleRecord | null>;
  list(): Promise<HandleRecord[]>;
  delete(id: string): Promise<void>;
}

/**
 * ⚠⚠ **Its OWN database, not a second store in the recovery one.** A new store
 * means a version bump, and a bump is exactly the moment `web-build-traps.md` §3
 * describes — an older tab that will not let go hangs the newer one. A separate
 * database at version 1 has no upgrade to block, and W2's recovery database is
 * left exactly as it shipped.
 */
export const HANDLE_DB = "amalgative-draft-handles";
export const HANDLE_DB_VERSION = 1;
export const HANDLE_STORE = "handles";

export function indexedDbHandles(factory: () => IdbFactoryLike = () => indexedDB): HandleRecords {
  const inTx = idbTable(factory, {
    database: HANDLE_DB,
    version: HANDLE_DB_VERSION,
    store: HANDLE_STORE,
    keyPath: "id",
    blocked: () => t("recovery.refuse.blocked"),
  });
  return {
    put: (record) => inTx("readwrite", (s) => s.put(record), () => undefined),
    get: (id) => inTx("readonly", (s) => s.get(id), (r) => (r?.result ?? null) as HandleRecord | null),
    list: () => inTx("readonly", (s) => s.getAll(), (r) => (r?.result ?? []) as HandleRecord[]),
    delete: (id) => inTx("readwrite", (s) => s.delete(id), () => undefined),
  };
}

/**
 * How many handles outlive the visit. ⚠ More than the recent list's ten, so
 * every file the list can show still has its handle — the list prunes by its
 * own rule and this one must not prune first.
 */
export const KEEP_HANDLES = 32;

let store: HandleRecords | null = null;
const theStore = (): HandleRecords => (store ??= indexedDbHandles());

/** ⚠ TEST ONLY — use `records` for kept handles; `null` returns to IndexedDB. */
export function useHandleStore(records: HandleRecords | null): void {
  store = records;
}

/** The handles of THIS visit, by id. */
const live = new Map<string, { readonly handle: FileHandleLike; readonly path: string }>();

/** ⚠ TEST ONLY — forget this visit's handles, as a reload does. */
export function resetHandles(): void {
  live.clear();
}

let counter = 0;
function newId(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter.toString(36)}`;
}

/**
 * Keep `record` for later visits, and drop the oldest past `KEEP_HANDLES`.
 *
 * ⚠⚠ **Best effort, and says nothing when it fails.** The file still opens and
 * saves in THIS visit from the live map; what a failure costs is Open Recent
 * after a reload, which then says the file must be chosen again. Failing the
 * OPEN over it would cost the drafter the drawing to protect a convenience.
 */
async function keep(record: HandleRecord): Promise<void> {
  try {
    const s = theStore();
    await s.put(record);
    const all = await s.list();
    if (all.length <= KEEP_HANDLES) return;
    const oldest = [...all].sort((a, b) => a.usedAt - b.usedAt).slice(0, all.length - KEEP_HANDLES);
    for (const r of oldest) await s.delete(r.id);
  } catch {
    // Deliberately silent — see above.
  }
}

async function storedRecords(): Promise<HandleRecord[]> {
  try {
    return await theStore().list();
  } catch {
    return [];
  }
}

/**
 * The token for a handle the browser just gave us.
 *
 * ⛔⛔ **Asked of EVERY known handle first, with `isSameEntry`** — this visit's,
 * then the kept ones — and a match answers its EXISTING token. That is the
 * whole of "a file picked twice opens in one tab": the token is the identity
 * the rest of the app compares.
 *
 * ⚠ The existing token wins even if the file was renamed on disk since: a
 * second token for one file is the defect; a stale name in an echo is not.
 */
export async function rememberHandle(handle: FileHandleLike): Promise<string> {
  for (const [id, known] of live) {
    if (await sameEntry(known.handle, handle)) {
      await keep({ id, path: known.path, handle, usedAt: Date.now() });
      return known.path;
    }
  }
  for (const r of await storedRecords()) {
    if (live.has(r.id)) continue;
    if (await sameEntry(r.handle, handle)) {
      live.set(r.id, { handle, path: r.path });
      await keep({ ...r, handle, usedAt: Date.now() });
      return r.path;
    }
  }
  const id = newId();
  const path = handlePath(id, handle.name);
  live.set(id, { handle, path });
  await keep({ id, path, handle, usedAt: Date.now() });
  return path;
}

/** ⚠ A comparison that fails is "not the same" — the caller then mints a token, never adopts wrongly. */
async function sameEntry(a: FileHandleLike, b: FileHandleLike): Promise<boolean> {
  try {
    return await a.isSameEntry(b);
  } catch {
    return false;
  }
}

/** The handle behind a token — this visit's, else a kept one. */
async function handleOf(path: string): Promise<FileHandleLike | null> {
  const id = idOf(path);
  if (!id) return null;
  const inMemory = live.get(id);
  if (inMemory) return inMemory.handle;
  try {
    const stored = await theStore().get(id);
    if (stored) {
      live.set(id, { handle: stored.handle, path: stored.path });
      return stored.handle;
    }
  } catch {
    /* nothing kept — the caller says so */
  }
  return null;
}

/** Does this visit hold the handle for `path`? Synchronous; this visit only. */
export function isLiveHandle(path: string): boolean {
  const id = idOf(path);
  return id !== undefined && live.has(id);
}

/** Can `path` still be reached — this visit's handle, or a kept one? */
export async function hasHandle(path: string): Promise<boolean> {
  return (await handleOf(path)) !== null;
}

/**
 * Ask for `mode` if it is not already granted.
 *
 * ⚠ A handle without the permission methods is used as-is; the read or write
 * then fails with the browser's own reason. ⚠ `requestPermission` THROWS
 * without a user gesture — that is a refusal too, and said as one.
 */
async function ensurePermission(handle: FileHandleLike, mode: Mode): Promise<void> {
  if (!handle.queryPermission || !handle.requestPermission) return;
  if ((await handle.queryPermission({ mode })) === "granted") return;
  let answer: PermissionState = "denied";
  try {
    answer = await handle.requestPermission({ mode });
  } catch {
    answer = "denied";
  }
  if (answer === "granted") return;
  throw new Error(
    t(mode === "read" ? "browserHandles.refuse.readPermission" : "browserHandles.refuse.writePermission", {
      name: handle.name,
    }),
  );
}

/**
 * Ask for WRITE permission on `path`'s handle now, before a save does its work.
 *
 * ⚠⚠ **At the START of a save, not at its end.** `requestPermission` needs the
 * click or key that began the save to still be recent ("transient activation",
 * seconds). The first SAVE of a visit loads the SQLite engine (half a megabyte)
 * and a large drawing takes time to write — a request made at delivery, after
 * all that, could be refused for lateness alone and read to the drafter as
 * "not allowed". Asked first, it rides the gesture; delivery then finds it
 * granted.
 */
export async function ensureHandleWritable(path: string): Promise<void> {
  const handle = await handleOf(path);
  if (!handle) throw gone(path);
  await ensurePermission(handle, "readwrite");
}

const gone = (path: string): Error => new Error(t("browserHandles.refuse.gone", { name: leaf(path) }));

/**
 * The file's bytes, READ FROM THE DISK.
 *
 * ⛔ **The real file first, always** (`web-build-traps.md` §2): it may have
 * changed since this tab last saw it. A file moved or deleted since it was
 * chosen answers `gone` — in words, naming it.
 */
export async function readHandleBytes(path: string): Promise<Uint8Array> {
  const handle = await handleOf(path);
  if (!handle) throw gone(path);
  await ensurePermission(handle, "read");
  let file: { arrayBuffer(): Promise<ArrayBuffer> };
  try {
    file = await handle.getFile();
  } catch {
    throw gone(path);
  }
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Write the SAME file.
 *
 * ⚠⚠ `createWritable` writes a temporary file and swaps it in on `close()`, so
 * a write that fails part-way leaves the original intact — the desktop's atomic
 * write, given by the browser. Do not hand-roll around it. On failure the
 * stream is ABORTED, so no half-written temporary is left to be swapped in.
 */
export async function writeHandleBytes(path: string, bytes: Uint8Array): Promise<void> {
  const handle = await handleOf(path);
  if (!handle) throw gone(path);
  await ensurePermission(handle, "readwrite");
  const stream = await handle.createWritable();
  try {
    await stream.write(bytes as unknown as BufferSource);
    await stream.close();
  } catch (e) {
    await stream.abort?.().catch(() => undefined);
    throw e;
  }
}

/* ── the pickers ──────────────────────────────────────────────────────── */

/** The browser's open picker, answering tokens. `[]` when cancelled. */
export async function pickOpenHandles(extensions: readonly string[], multiple: boolean): Promise<string[]> {
  let handles: FileHandleLike[];
  try {
    const types = typesFor(extensions);
    handles = (await pickers().showOpenFilePicker!({ ...(types ? { types } : {}), multiple })) ?? [];
  } catch (e) {
    if (isAbort(e)) return [];
    throw e;
  }
  const out: string[] = [];
  for (const h of handles) out.push(await rememberHandle(h));
  return out;
}

/**
 * The browser's save picker for ONE format, answering a token. `null` when
 * cancelled.
 *
 * ⚠ The name the drafter types is the file's name — `handle.name` — which may
 * not end in `extension` if they removed it. The token carries what the disk
 * has, and the format is decided by the caller, not by the name.
 */
export async function pickSaveHandle(
  suggestedName: string,
  label: string,
  extension: string,
): Promise<string | null> {
  let handle: FileHandleLike;
  try {
    const types = typesFor([extension], label);
    handle = await pickers().showSaveFilePicker!({ ...(types ? { types } : {}), suggestedName });
  } catch (e) {
    if (isAbort(e)) return null;
    throw e;
  }
  return handle ? await rememberHandle(handle) : null;
}

/**
 * The browser's save picker offering every format row (Chromium W4/EXPORT parity),
 * answering a `fsa:` token or `null` when cancelled.
 */
export async function pickSaveHandleFormats(
  suggestedName: string,
  formats: readonly { label: string; extensions: readonly string[] }[],
): Promise<string | null> {
  const types: PickerType[] = [];
  for (const f of formats) {
    if (!f.extensions.length) continue;
    const tList = typesFor(f.extensions, f.label);
    if (tList) types.push(...tList);
  }
  let handle: FileHandleLike;
  try {
    handle = await pickers().showSaveFilePicker!({
      ...(types.length ? { types } : {}),
      suggestedName,
    });
  } catch (e) {
    if (isAbort(e)) return null;
    throw e;
  }
  return handle ? await rememberHandle(handle) : null;
}

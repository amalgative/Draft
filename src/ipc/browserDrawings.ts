import { t } from "../i18n/t";
import {
  appendVersions,
  forMemory,
  readDocument,
  readVersions,
  writeDocument,
  type SqlDatabase,
  type SqlEngine,
} from "../io/amdrSqlite";
import { download } from "./browserDownload";
import { mimeFor } from "./downloadMime";
import { forgetWritten, isChosenPath, isMemPath, keepWritten, readMemBytes, writtenBytes } from "./browserFiles";
import { ensureHandleWritable, isHandlePath, readHandleBytes, writeHandleBytes } from "./browserHandles";

/**
 * ## Draft's own drawing files, in a browser (WEB_SCOPE W2)
 *
 * ⛔⛔ **This replaced `DEV_PATH`** — one localStorage slot, JSON rather than
 * the file format, that every `.amdr` picker in the browser answered with. A
 * drawing saved in the web build never left the browser, and an `.amdr` from
 * the desktop could not be opened in it.
 *
 * ▶ **The four `amdr*` calls in `commands.ts` land here when there is no
 * Tauri**, and do what `mod.rs` does, to the same SQLite format
 * (`amdrSqlite.ts`), against a file this tab holds (`browserFiles.ts`):
 *
 * | call | desktop | here |
 * |---|---|---|
 * | `amdrWrite` / `amdrAppendVersions` | rewrite the file on disk | rewrite this tab's copy |
 * | `amdrRead` / `amdrReadVersions` | read the file on disk | read this tab's copy, else the chosen file |
 * | `amdrDeliver` | nothing — the file IS on disk | hand the finished file over |
 *
 * ⚠⚠ **Delivery is its own call, AFTER the version log**, because SAVE is two
 * writes (`fileCommands.ts saveTo`: the drawing, then the log) and a download
 * fired by the first would hand over a file without its history.
 *
 * ✅ **W3:** `destinationFor(path)` decides WHERE a finished file goes. An
 * `fsa:` path (a handle — `browserHandles.ts`) is written IN PLACE; anything
 * else downloads. Nothing above this changed to make that so.
 *
 * | path | read before a write | delivered to |
 * |---|---|---|
 * | `mem:` | this tab's copy, else the uploaded file | a download |
 * | `fsa:` | this save's copy mid-save, else THE FILE ON DISK | the same file |
 */

let engine: SqlEngine | null = null;

/**
 * Install the SQLite engine — the browser's loads lazily; vitest installs
 * Node's (`src/testing/vitestSetup.ts`). `null` returns to lazy loading.
 */
export function useSqlEngine(e: SqlEngine | null): void {
  engine = e;
}

/**
 * ⚠⚠ **A dynamic import, and the only edge to the loader** (`lazyDeps.test.ts`'s
 * rule, once the package is in it): the SQLite build is hundreds of kilobytes a
 * drafter who never opens a drawing file should not download.
 */
const lazyEngine = async (): Promise<SqlEngine> => {
  const { loadSqlEngine } = await import("../io/sqliteLoader");
  return loadSqlEngine();
};
let loadEngine: () => Promise<SqlEngine> = lazyEngine;

/**
 * ⚠ TEST ONLY — replace how the engine is LOADED, so a test can make the load
 * fail the way a dropped connection does (the only way it fails since the
 * engine ships). `null` restores the real lazy import.
 */
export function useSqlEngineLoader(load: (() => Promise<SqlEngine>) | null): void {
  loadEngine = load ?? lazyEngine;
  engine = null;
}

async function theEngine(): Promise<SqlEngine> {
  if (engine) return engine;
  engine = await loadEngine();
  return engine;
}

const leaf = (path: string): string => path.split(/[\\/]/).pop() || path;

/**
 * The file as it stands before a write: what this tab last wrote there, or the
 * file the drafter chose, or nothing (a new file).
 *
 * ⚠ A chosen `.amdr` that is then saved keeps everything the drafter's file
 * held — its version log above all — because the write starts FROM it, as
 * `amdr_write` starts from the file on disk.
 */
async function before(path: string): Promise<Uint8Array | null> {
  const own = writtenBytes(path);
  if (own) return own;
  if (isHandlePath(path)) return await fromDisk(path);
  if (isChosenPath(path)) return await readMemBytes(path);
  return null;
}

/**
 * A handle's file as it is on disk NOW, or `null` for an empty one.
 *
 * ⛔⛔ **The disk, not a copy** (`web-build-traps.md` §2): the file may have
 * changed since this tab saw it, and a save that started from an older copy
 * would overwrite that change. A copy exists only BETWEEN a save's two writes
 * (`before` reads it first); delivery forgets it.
 *
 * ⚠ Zero bytes is a NEW file — the save picker creates the file it names
 * before a byte is written — and is written from scratch, as SQLite treats an
 * empty file on the desktop.
 */
async function fromDisk(path: string): Promise<Uint8Array | null> {
  const bytes = await readHandleBytes(path);
  return bytes.length ? bytes : null;
}

/**
 * The file to READ: as `before`, except that a token naming nothing is refused
 * in words (`notChosen` — chosen before a reload) rather than reading as absent.
 */
async function toRead(path: string): Promise<Uint8Array | null> {
  const bytes = await before(path);
  if (bytes) return bytes;
  if (isMemPath(path)) return await readMemBytes(path);
  return null;
}

async function withDatabase<T>(
  bytes: Uint8Array | null,
  refusal: string,
  body: (db: SqlDatabase) => T,
  keep = false,
): Promise<{ result: T; bytes: Uint8Array | null }> {
  let sql: SqlEngine;
  try {
    sql = await theEngine();
  } catch {
    throw new Error(refusal);
  }
  const db = await sql.open(bytes ? forMemory(bytes) : null);
  try {
    const result = body(db);
    return { result, bytes: keep ? db.bytes() : null };
  } finally {
    db.close();
  }
}

/** `amdr_write`, into this tab's copy of `path`. */
export async function browserAmdrWrite(path: string, docJson: string): Promise<void> {
  // ⚠ A save's FIRST call — so write permission is asked while the drafter's
  // key or click is still recent (`ensureHandleWritable`).
  if (isHandlePath(path)) await ensureHandleWritable(path);
  const { bytes } = await withDatabase(
    await before(path),
    t("browserDrawings.refuse.cannotWrite", { name: leaf(path) }),
    (db) => writeDocument(db, docJson),
    true,
  );
  keepWritten(path, bytes!);
}

/** `amdr_append_versions`, into this tab's copy of `path`. */
export async function browserAmdrAppendVersions(path: string, json: string): Promise<void> {
  const { bytes } = await withDatabase(
    await before(path),
    t("browserDrawings.refuse.cannotWrite", { name: leaf(path) }),
    (db) => appendVersions(db, json),
    true,
  );
  keepWritten(path, bytes!);
}

/**
 * `amdr_read` — null when there is no such file, as the Rust answers.
 *
 * ⚠ READING changes nothing kept: the Rust's `ensure_schema` on read alters
 * the file on disk, but a read here works on a copy and throws it away.
 */
export async function browserAmdrRead(path: string): Promise<string | null> {
  const bytes = await toRead(path);
  if (!bytes) return null;
  const { result } = await withDatabase(
    bytes,
    t("browserFiles.refuse.drawingFile", { name: leaf(path) }),
    readDocument,
  );
  return result;
}

/** `amdr_read_versions` — null when the file holds no log, or there is no file. */
export async function browserAmdrReadVersions(path: string): Promise<string | null> {
  const bytes = await toRead(path);
  if (!bytes) return null;
  const { result } = await withDatabase(
    bytes,
    t("browserFiles.refuse.drawingFile", { name: leaf(path) }),
    readVersions,
  );
  return result;
}

/** A finished file, and where it is going. */
export interface DeliveredFile {
  readonly path: string;
  /** The name the drafter's machine will give it. */
  readonly name: string;
  readonly bytes: Uint8Array;
}

/**
 * How a file was delivered — which decides what the drafter is told:
 * `download` is a NEW file in their downloads, `inPlace` is the file they chose.
 */
export type Delivery = "download" | "inPlace";

/** Somewhere a finished drawing file can be put. */
export type DrawingDestination = (file: DeliveredFile) => Promise<Delivery>;

/**
 * ⚠ The upload/download answer — Firefox's and Safari's, and any path that is
 * not a handle (ruled 2026-09-23).
 */
export const downloadDestination: DrawingDestination = async ({ path, name, bytes }) => {
  download(new Blob([bytes as unknown as BlobPart], { type: mimeFor(path) }), name, "drawing.amdr");
  return "download";
};

/**
 * ⚠⚠ The Chromium answer (W3): the bytes go back into the file the handle
 * names, through `createWritable` — atomic, see `writeHandleBytes`.
 *
 * ⚠ The tab's copy is forgotten only AFTER the write succeeds: a refused
 * permission or a full disk leaves it, and the drawing unsaved, so the next
 * SAVE retries with nothing lost.
 */
export const handleDestination: DrawingDestination = async ({ path, bytes }) => {
  await writeHandleBytes(path, bytes);
  forgetWritten(path);
  return "inPlace";
};

/** Every browser path's destination: its handle's file, else a download. */
export const defaultDestinationFor = (path: string): DrawingDestination =>
  isHandlePath(path) ? handleDestination : downloadDestination;

let destinationFor: (path: string) => DrawingDestination = defaultDestinationFor;

/**
 * Decide where finished drawing files go. The default is `defaultDestinationFor`;
 * vitest installs one that records what would have been DOWNLOADED and hands
 * `fsa:` paths to `handleDestination`, so a test's fake handle is written.
 */
export function routeDrawingDestinations(resolve: (path: string) => DrawingDestination): void {
  destinationFor = resolve;
}

/**
 * The file at `path` is complete: hand it over.
 *
 * ⚠⚠ **Refuses when this tab wrote nothing there**, rather than delivering an
 * empty download: a caller that reached delivery without a write has skipped
 * the save, and a zero-byte `.amdr` in a drafter's Downloads folder would be
 * that bug's only symptom.
 */
export async function browserAmdrDeliver(path: string): Promise<Delivery> {
  const bytes = writtenBytes(path);
  if (!bytes) throw new Error(t("browserDrawings.refuse.nothingWritten", { name: leaf(path) }));
  return await destinationFor(path)({ path, name: leaf(path), bytes });
}
